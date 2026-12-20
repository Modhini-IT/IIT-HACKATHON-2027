(function (root) {
  const DT = 0.1;
  const STOP_SPEED = 0.5;
  const GAP = 2;
  const types = {
    Car: { length: 4.5, a: 1.5, b: 2, headway: 1.25 },
    Truck: { length: 10, a: 0.8, b: 1.8, headway: 1.8 }
  };

  function demo() {
    return {
      version: 1, name: "Four-way junction", seed: 42, duration: 300,
      nodes: [
        { id: "W", x: -190, y: 0 }, { id: "E", x: 190, y: 0 },
        { id: "N", x: 0, y: -145 }, { id: "S", x: 0, y: 145 },
        { id: "J", x: 0, y: 0 }
      ],
      roads: [
        { id: "West in", from: "W", to: "J", lanes: 2, speed: 50 },
        { id: "East out", from: "J", to: "E", lanes: 2, speed: 50 },
        { id: "North in", from: "N", to: "J", lanes: 1, speed: 40 },
        { id: "South out", from: "J", to: "S", lanes: 1, speed: 40 }
      ],
      routes: [
        { id: "West through", roads: ["West in", "East out"], rate: 700, truck: 10 },
        { id: "North through", roads: ["North in", "South out"], rate: 420, truck: 5 }
      ],
      signals: [{ node: "J", first: ["West in"], greenA: 24, greenB: 18, amber: 3, offset: 0 }]
    };
  }

  function validate(s) {
    function require(ok, message) { if (!ok) throw new Error(message); }
    const number = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
    const id = (v) => typeof v === "string" && !!v.trim() && v.length <= 80;
    const unique = (rows) => rows.every((r) => r && id(r.id)) && new Set(rows.map((r) => r.id)).size === rows.length;
    require(s?.version === 1 && id(s.name), "A version 1 scenario name is required (1–80 characters).");
    require(Number.isInteger(s.seed) && number(s.seed, 0, 4294967295), "Seed must be an unsigned 32-bit integer.");
    require(Number.isInteger(s.duration) && number(s.duration, 1, 7200), "Duration must be 1–7200 whole seconds.");
    const { nodes, roads, routes, signals } = s;
    require([nodes, roads, routes, signals].every((rows) => Array.isArray(rows) && rows.length <= 500), "Expected up to 500 objects per scenario collection.");
    require([nodes, roads, routes].every(unique), "Node, road and route names must be unique within each collection.");
    require(nodes.every((n) => number(n.x, -1e5, 1e5) && number(n.y, -1e5, 1e5)), "Invalid node coordinates.");
    const byNode = new Map(nodes.map((n) => [n.id, n]));
    const byRoad = new Map(roads.map((r) => [r.id, r]));
    for (const r of roads) {
      const a = byNode.get(r.from);
      const b = byNode.get(r.to);
      require(a && b && Math.hypot(a.x - b.x, a.y - b.y) >= 15, `Road ${r.id} needs distinct endpoints at least 15 m apart.`);
      require(Number.isInteger(r.lanes) && number(r.lanes, 1, 4) && number(r.speed, 5, 130), `Invalid lanes or speed on ${r.id}.`);
    }
    for (const r of routes) {
      require(Array.isArray(r.roads) && r.roads.length > 0 && r.roads.length <= 100 && r.roads.every((road, i) => {
        const link = byRoad.get(road);
        return link && (!i || byRoad.get(r.roads[i - 1])?.to === link.from);
      }), `Route ${r.id} must contain a connected sequence of roads.`);
      require(number(r.rate, 0, 6000) && number(r.truck, 0, 100), `Invalid demand or truck share on ${r.id}.`);
    }
    const signalNodes = new Set();
    for (const p of signals) {
      const incoming = roads.filter((r) => r.to === p?.node);
      require(byNode.has(p?.node) && !signalNodes.has(p.node) && Array.isArray(p.first) && p.first.length > 0 &&
        new Set(p.first).size === p.first.length && p.first.length < incoming.length &&
        p.first.every((road) => byRoad.get(road)?.to === p.node), "A signal requires two nonempty groups of incoming roads.");
      require(number(p.greenA, 1, 600) && number(p.greenB, 1, 600) && number(p.amber, 1, 15) && number(p.offset, 0, 3600), "Invalid signal times.");
      signalNodes.add(p.node);
    }
    return s;
  }

  function random(seed) {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function acceleration(v, desired, leaderSpeed, gap, type) {
    const targetGap = GAP + Math.max(0, v * type.headway + v * (v - leaderSpeed) / (2 * Math.sqrt(type.a * type.b)));
    return type.a * (1 - (v / desired) ** 4 - (targetGap / Math.max(0.01, gap)) ** 2);
  }

  class Simulation {
    constructor(scenario) {
      this.scenario = validate(structuredClone(scenario));
      this.nodes = new Map(this.scenario.nodes.map((n) => [n.id, n]));
      this.roads = new Map(this.scenario.roads.map((r) => {
        const a = this.nodes.get(r.from);
        const b = this.nodes.get(r.to);
        return [r.id, { ...r, a, b, length: Math.hypot(a.x - b.x, a.y - b.y),
          traffic: Array.from({ length: r.lanes }, () => []), crossings: 0 }];
      }));
      this.signals = new Map(this.scenario.signals.map((s) => [s.node, s]));
      this.streams = this.scenario.routes.map((r, i) => ({
        ...r, count: 0, credit: 0, pending: [], head: 0, rng: random((this.scenario.seed + Math.imul(i + 1, 2654435761)) >>> 0)
      }));
      this.reservations = new Map();
      this.vehicles = new Map();
      this.tick = 0;
      this.generated = 0;
      this.admitted = 0;
      this.completed = 0;
      this.travel = 0;
      this.wait = 0;
      this.delay = 0;
      this.maxQueue = 0;
      this.nextId = 1;
      this.history = [];
    }

    get time() { return this.tick * DT; }
    get finished() { return this.tick >= this.scenario.duration / DT; }

    signal(road) {
      const p = this.signals.get(road.to);
      if (!p) return "";
      const cycle = p.greenA + p.greenB + 2 * p.amber + 2;
      const t = (this.time + p.offset) % cycle;
      const start = p.first.includes(road.id) ? 0 : p.greenA + p.amber + 1;
      const green = start ? p.greenB : p.greenA;
      if (t < start || t >= start + green + p.amber) return "red";
      return t < start + green ? "green" : "amber";
    }

    move(road, lane, v, leader, next) {
      const color = this.signal(road);
      const targetLane = next?.traffic[Math.min(lane, next.lanes - 1)];
      const tail = targetLane?.at(-1);
      const entryFree = !tail || tail.position - tail.type.length >= GAP;
      const open = !next || ((!color || color === "green") && entryFree && !this.reservations.has(road.to));
      const limit = leader ? leader.position - leader.type.length - GAP : open ? Infinity : road.length - 2;
      const headroom = Math.max(0, limit - v.position);
      const desired = road.speed / 3.6 * v.speedFactor;
      const a = acceleration(v.speed, desired, leader?.speed ?? 0,
        leader ? headroom + GAP : headroom, v.type);
      const targetSpeed = Math.max(0, v.speed + Math.max(-8, a) * DT);
      const distance = Math.min(headroom, (v.speed + targetSpeed) * DT / 2);
      v.speed = distance < (v.speed + targetSpeed) * DT / 2 ? distance / DT : targetSpeed;
      v.position += distance;
      v.wait += v.speed < STOP_SPEED ? DT : 0;
      if (v.position < road.length || leader || !open) return false;
      road.crossings++;
      if (v.releaseNode !== undefined) {
        this.reservations.delete(v.releaseNode);
        v.releaseNode = undefined;
      }
      if (!next) {
        this.vehicles.delete(v.id);
        this.completed++;
        const trip = this.time + DT - v.started;
        this.travel += trip;
        this.wait += v.wait;
        this.delay += Math.max(0, trip - v.freeFlow);
        return true;
      }
      this.reservations.set(road.to, v);
      v.index++;
      v.lane = Math.min(lane, next.lanes - 1);
      v.position = 0;
      v.releaseNode = road.to;
      v.speed = Math.min(v.speed, next.speed / 3.6 * v.speedFactor);
      targetLane.push(v);
      return true;
    }

    spawn(stream) {
      const road = this.roads.get(stream.roads[0]);
      stream.credit += stream.rate * DT / 3600;
      if (stream.credit >= 1 - 1e-9) {
        stream.credit -= 1;
        stream.pending.push({ type: stream.rng() * 100 < stream.truck ? types.Truck : types.Car,
          speedFactor: 0.82 + stream.rng() * 0.18 });
        this.generated++;
      }
      if (stream.head === stream.pending.length) return;
      for (let i = 0; i < road.lanes; i++) {
        const lane = (i + stream.count) % road.lanes;
        const traffic = road.traffic[lane];
        const tail = traffic.at(-1);
        const spec = stream.pending[stream.head];
        if (tail && tail.position - tail.type.length < spec.type.length + GAP) continue;
        const v = {
          ...spec, id: this.nextId++, route: stream, index: 0, lane,
          position: spec.type.length, speed: 0, wait: 0, started: this.time + DT,
          freeFlow: stream.roads.reduce((total, id, j) => {
            const link = this.roads.get(id);
            return total + (link.length - (j ? 0 : spec.type.length)) / (link.speed / 3.6 * spec.speedFactor);
          }, 0)
        };
        stream.head++;
        if (stream.head === stream.pending.length) { stream.head = 0; stream.pending = []; }
        stream.count++;
        this.admitted++;
        traffic.push(v);
        this.vehicles.set(v.id, v);
        return;
      }
    }

    step() {
      if (this.finished) return;
      for (const [node, v] of this.reservations) {
        if (v.position >= v.type.length + GAP) {
          this.reservations.delete(node);
          v.releaseNode = undefined;
        }
      }
      for (const road of this.roads.values()) {
        for (let lane = 0; lane < road.lanes; lane++) {
          const vehicles = road.traffic[lane];
          let leader;
          for (const v of [...vehicles]) {
            if (v.updated === this.tick) { leader = v; continue; }
            v.updated = this.tick;
            const next = this.roads.get(v.route.roads[v.index + 1]);
            if (this.move(road, lane, v, leader, next)) {
              vehicles.splice(vehicles.indexOf(v), 1);
            } else {
              leader = v;
            }
          }
        }
      }
      for (const stream of this.streams) this.spawn(stream);
      this.tick++;
      const queue = this.queue();
      this.maxQueue = Math.max(queue, this.maxQueue);
      if (this.tick % 10 === 0) this.history.push(this.metrics(queue));
    }

    queue() {
      let count = 0;
      for (const v of this.vehicles.values()) if (v.speed < STOP_SPEED) count++;
      return count;
    }

    metrics(queue = this.queue()) {
      const active = this.vehicles.size;
      const speed = [...this.vehicles.values()].reduce((total, v) => total + v.speed, 0);
      return {
        time: this.time, demand: this.generated, admitted: this.admitted, active,
        completed: this.completed, pending: this.generated - this.admitted, queue,
        maxQueue: this.maxQueue, speed: active ? speed / active * 3.6 : null,
        travel: this.completed ? this.travel / this.completed : null,
        waiting: this.completed ? this.wait / this.completed : null,
        delay: this.completed ? this.delay / this.completed : null,
        throughput: this.time ? this.completed * 3600 / this.time : null
      };
    }

  }

  const api = { Simulation, demo, validate, DT, GAP, STOP_SPEED };
  if (typeof module !== "undefined") module.exports = api;
  else root.Traffic = api;
})(globalThis);
