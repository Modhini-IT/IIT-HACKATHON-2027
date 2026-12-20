"use strict";
/*
 * Regression and behavioural tests for the continuous-space mixed-traffic engine (mixed.js).
 * Run with:  node --test engine.test.js mixed.test.js
 *
 * The trace() helper steps a model while recording observable evidence per tick:
 * footprints (separating-axis body overlaps against vehicles and obstacles), road
 * boundaries, lane-centre tracking, red/amber stop-line decisions, queue series,
 * side-by-side and overtaking samples, junction occupancy, per-route statistics and
 * arrivals. Example runs are cached because several tests inspect the same ten runs
 * (five scenarios in both lateral modes).
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const Traffic = require("./engine.js");
const Mixed = require("./mixed.js");
const { DT } = Traffic;

function trace(raw, options = {}) {
  const M = raw instanceof Mixed.Model ? raw : new Mixed.Model(raw);
  const checkCollisions = options.collisions !== false;
  const t0 = performance.now();
  const signalRoads = [...M.roads.values()].filter(r => M.signal(r) !== "");
  const mainJ = [...M.junctions.values()].sort((a, b) => b.movements.size - a.movements.size)[0] || null;
  const stats = {
    collisions: 0, signalViolations: 0, boundaryViolations: 0, nonFinite: 0, maxSpeedRatio: 0, guardFlags: 0,
    laneDevMax: 0, laneOffCentreTicks: 0, sideSamples: 0, overtakeSamples: 0, distinctOffsets: new Set(),
    peakQueue: 0, maxActive: 0, maxOccupants: 0, concurrentMovementTicks: 0, maxConcurrentMovements: 0,
    movementsSeen: new Set(), aspectsSeen: new Set(), aspectSeries: [], obstaclePasses: 0, elapsed: 0,
    routeStats: {}, kindsSeen: new Set(), typeByKind: new Map(), desiredByKind: new Map()
  };
  const pre = new Map();
  let tick = 0;
  while (!M.finished) {
    pre.clear();
    for (const v of M.vehicles.values()) {
      const r = v.road, line = r.length - r.trim;
      pre.set(v.id, { v, s: v.s, road: r, front: v.s + v.type.length / 2, line, aspect: M.signal(r),
        next: v.next, committed: !!(v.next && v.s + v.type.length / 2 > line + 1e-7) });
    }
    if (tick % 10 === 0) {
      stats.aspectSeries.push(signalRoads.map(r => M.signal(r)).join(","));
      for (const r of signalRoads) stats.aspectsSeen.add(M.signal(r));
    }
    M.step();
    tick++;
    // Completions, per-route statistics and stop-line compliance.
    for (const [id, p] of pre) {
      const cur = M.vehicles.get(id);
      const v = p.v;
      if (!cur) {
        const rs = stats.routeStats[v.route.id] || (stats.routeStats[v.route.id] = { exits: 0, wait: 0, trip: 0, delay: 0 });
        const trip = M.time - v.started;
        rs.exits++; rs.wait += v.wait; rs.trip += trip; rs.delay += Math.max(0, trip - v.free);
        stats.guardFlags += v.fallbacks || 0;
      } else if (!p.committed && p.next) {
        const crossed = cur.road !== p.road || cur.s + cur.type.length / 2 > p.line + 1e-6;
        if (crossed && p.aspect === "red") stats.signalViolations++;
      }
    }
    // Exact body overlaps against nearby vehicles and obstacles (grid cells are 16 m; radius 13 m covers any pair of footprints that could intersect).
    if (checkCollisions) {
      for (const v of M.vehicles.values()) {
        for (const o of M.grid.near(v, 13)) {
          if (o === v) continue;
          if (o.kind !== "Obstacle" && o.id <= v.id) continue;
          if (Mixed.overlap(v.body, o.body)) stats.collisions++;
        }
      }
    }
    // Per-vehicle invariants and samples.
    for (const v of M.vehicles.values()) {
      const r = v.road, t = v.type, line = r.length - r.trim;
      if (![v.s, v.d, v.speed, v.x, v.y].every(Number.isFinite) || v.speed < 0 || v.s < 0) { stats.nonFinite++; continue; }
      const committed = !!(v.next && v.s + t.length / 2 > line + 1e-7);
      if (!committed) {
        const lim = Mixed.limits(r, v.s, t);
        if (Math.abs(v.d) > lim + 1e-3) stats.boundaryViolations++;
        if (M.scenario.mode === "lane") {
          const target = r.at(v.s).w * ((v.lane + .5) / r.lanes - .5);
          const dev = Math.abs(v.d - target);
          if (dev > stats.laneDevMax) stats.laneDevMax = dev;
          if (dev > 1e-6) stats.laneOffCentreTicks++;
        }
      }
      const cap = Math.min(r.speed, t.desired) / 3.6;
      const ratio = v.speed / cap;
      if (ratio > stats.maxSpeedRatio) stats.maxSpeedRatio = ratio;
      stats.distinctOffsets.add(Math.round(v.d * 20));
      stats.kindsSeen.add(v.kind);
      let tk = stats.typeByKind.get(v.kind);
      if (!tk) stats.typeByKind.set(v.kind, tk = { lengths: new Set(), widths: new Set(), bodyL: new Set(), bodyB: new Set() });
      tk.lengths.add(v.type.length); tk.widths.add(v.type.width);
      tk.bodyL.add(+v.body.l.toFixed(6)); tk.bodyB.add(+v.body.b.toFixed(6));
      let dk = stats.desiredByKind.get(v.kind);
      if (!dk) stats.desiredByKind.set(v.kind, dk = new Set());
      dk.add(Math.round(v.type.desired * 1000) / 1000);
      for (const o of M.obstacles) {
        if (o.road !== r) continue;
        // A vehicle alongside the obstacle footprint: longitudinal extents overlap while lateral clearance is kept.
        if (Math.abs(v.s - o.s) < (t.length + o.length) / 2 && Math.abs(v.d - o.d) >= (t.width + o.width) / 2 - 1e-9) stats.obstaclePasses++;
      }
    }
    // Pair samples per road: side-by-side travel and motorcycle overtaking of heavy vehicles.
    for (const r of M.roads.values()) {
      if (r.items.length < 2) continue;
      const sorted = [...r.items].sort((a, b) => a.s - b.s);
      for (let i = 0; i < sorted.length; i++) {
        const a = sorted[i];
        for (let j = i + 1; j < sorted.length; j++) {
          const b = sorted[j];
          if (b.s - a.s >= 12) break;
          if (b.s - a.s >= (a.type.length + b.type.length) / 2) continue;
          const lat = Math.abs(a.d - b.d);
          if (lat >= (a.type.width + b.type.width) / 2 + 0.05) {
            stats.sideSamples++;
            // Overtaking requires a motorcycle passing a heavy vehicle in the same lane index
            // (lane is null in mixed mode, so any side-by-side pass qualifies; marked-lane
            // vehicles in different lanes have different lane indices and never qualify).
            const m = a.kind === 1 ? a : b.kind === 1 ? b : null, h = m === a ? b : a;
            if (m && h.kind >= 6 && m.lane === h.lane && m.speed > h.speed + 0.5) stats.overtakeSamples++;
          }
        }
      }
    }
    // Junction occupancy and motion concurrency.
    if (mainJ) {
      let n = 0; const keys = new Set();
      for (const o of mainJ.occupants) {
        if (!M.vehicles.has(o.id) || !o.junctionMovement) continue;
        n++; keys.add(o.junctionMovement.key);
      }
      if (n > stats.maxOccupants) stats.maxOccupants = n;
      if (keys.size >= 2) stats.concurrentMovementTicks++;
      if (keys.size > stats.maxConcurrentMovements) stats.maxConcurrentMovements = keys.size;
      for (const k of keys) stats.movementsSeen.add(k);
    }
    stats.peakQueue = Math.max(stats.peakQueue, M.queue());
    if (M.vehicles.size > stats.maxActive) stats.maxActive = M.vehicles.size;
  }
  stats.elapsed = performance.now() - t0;
  return { M, stats, summary: M.metrics() };
}

const exampleRuns = new Map();
function exampleRun(i, mode) {
  const key = i + "|" + mode;
  if (!exampleRuns.has(key)) {
    const scenario = Mixed.example(i);
    scenario.mode = mode;
    exampleRuns.set(key, trace(scenario));
  }
  return exampleRuns.get(key);
}
function spin(scenario, seconds) {
  const M = scenario instanceof Mixed.Model ? scenario : new Mixed.Model(scenario);
  const ticks = Math.round(seconds / DT);
  for (let i = 0; i < ticks && !M.finished; i++) M.step();
  return M;
}
// Peak stopped-queue length in metres, observed on the 1 s history snapshots
// (metrics.queueM is the instantaneous value at the current tick).
function peakQueueM(M) {
  return Math.max(0, ...M.history.map(h => h.queueM || 0));
}
function filteringScenario(mode = "mixed") {
  const s = Mixed.example(0);
  Object.assign(s, { name: "Filtering corridor", seed: 7, duration: 180, mode, obstacles: [], signals: [] });
  s.roads = s.roads.filter(r => r.id === "Eastbound");
  s.routes = [
    { id: "Slow", roads: ["Eastbound"], rate: 300, truck: 2, mix: [2, 0, 0, 0, 0, 0, 14, 42, 42] },
    { id: "Moto", roads: ["Eastbound"], rate: 900, truck: 0, mix: [0, 100, 0, 0, 0, 0, 0, 0, 0] }
  ];
  return s;
}
function mergeTScenario(mainPriority, sidePriority, mode = "mixed") {
  const s = Mixed.example(0);
  Object.assign(s, { name: "Priority T-junction", seed: 7, duration: 180, mode, obstacles: [], signals: [] });
  s.nodes = [{ id: "W", x: -190, y: 0 }, { id: "E", x: 190, y: 0 }, { id: "S", x: 0, y: 145 }, { id: "J", x: 0, y: 0 }];
  const road = (id, from, to, priority = 0) => ({ id, from, to, width: 7, endWidth: 7, lanes: 2, speed: 50, marks: true, bend: 0, median: 1, priority });
  s.roads = [road("Main in", "W", "J", mainPriority), road("Main out", "J", "E"), road("Side in", "S", "J", sidePriority)];
  s.routes = [
    { id: "Main", roads: ["Main in", "Main out"], rate: 900, truck: 2, mix: [...Mixed.mix] },
    { id: "Side", roads: ["Side in", "Main out"], rate: 600, truck: 2, mix: [...Mixed.mix] }
  ];
  return s;
}

test("fleet, legacy normalize and untouched lane-engine exports", () => {
  const expected = [["Bicycle", 1.8, 0.6], ["Motorcycle", 2, 0.8], ["Auto-rickshaw", 2.6, 1.3], ["Hatchback", 3.7, 1.6],
    ["Sedan", 4.5, 1.8], ["SUV", 4.8, 1.9], ["LCV", 5.5, 2], ["Bus", 12, 2.5], ["Truck", 10, 2.5]];
  assert.deepEqual(Mixed.fleet.map(t => [t.name, t.length, t.width]), expected);
  assert.deepEqual(Array.from(Mixed.names), ["Mixed urban road", "Signalised crossing", "Peak hour", "Roadside works", "Mode comparison"]);
  assert.deepEqual(Array.from(Mixed.mix), [3, 45, 18, 12, 8, 4, 4, 4, 2]);
  assert.equal(Mixed.MOVEMENT_CLEARANCE, 3.2);
  assert.deepEqual(Object.keys(Mixed.fields), ["length", "width", "desired", "a", "b", "emergency", "reaction", "gap", "side", "agility", "accept", "aggression", "variation"]);
  for (const t of Mixed.fleet) {
    assert.ok(t.emergency >= t.b);
    for (const [key, [, min, max]] of Object.entries(Mixed.fields)) assert.ok(t[key] >= min && t[key] <= max, t.name + " " + key);
  }
  // Legacy lane engine stays untouched and separate.
  assert.equal(Traffic.DT, 0.1);
  assert.equal(Traffic.GAP, 2);
  assert.equal(Traffic.STOP_SPEED, 0.5);
  assert.equal(Traffic.Model, undefined);
  assert.ok(Mixed.Model.prototype instanceof Traffic.Simulation);
  const legacyRun = new Traffic.Simulation(Traffic.demo());
  for (let i = 0; i < 100; i++) legacyRun.step();
  assert.equal(legacyRun.metrics().admitted, legacyRun.metrics().active + legacyRun.metrics().completed);
  // Legacy scenarios (no mode, fleet, obstacles or continuous road fields) normalize with defaults.
  const legacy = Traffic.demo();
  const frozen = JSON.stringify(legacy);
  const s = Mixed.normalize(legacy);
  assert.equal(JSON.stringify(legacy), frozen, "normalize must not mutate its input");
  assert.equal(s.mode, "mixed");
  assert.deepEqual(s.fleet, Mixed.fleet);
  assert.notEqual(s.fleet, Mixed.fleet);
  assert.deepEqual(s.obstacles, []);
  assert.deepEqual(s.roads[0], { ...s.roads[0], width: 7, endWidth: 7, marks: true, bend: 0, median: 1, priority: 0 });
  assert.equal(s.roads[2].width, 3.5, "one-lane legacy road defaults to 3.5 m width");
  assert.equal(s.roads[2].endWidth, 3.5);
  assert.deepEqual(s.routes[0].mix, [0, 0, 0, 0, 90, 0, 0, 0, 10]);
  assert.deepEqual(s.routes[1].mix, [0, 0, 0, 0, 95, 0, 0, 0, 5]);
  // All five examples normalize cleanly.
  for (let i = 0; i < 5; i++) {
    const ex = Mixed.example(i);
    const n = Mixed.normalize(ex);
    assert.equal(n.mode, "mixed");
    assert.equal(n.name, Mixed.names[i]);
    assert.equal(n.duration, 240);
    assert.equal(n.fleet.length, 9);
    for (const r of n.roads) assert.ok(r.width >= 2 && r.endWidth >= 2 && r.lanes >= 1 && r.priority >= 0);
    for (const r of n.routes) assert.equal(r.mix.reduce((a, b) => a + b, 0), 100);
  }
  // A lane-mode scenario and a mode-less scenario both construct.
  assert.equal(new Mixed.Model({ ...Mixed.example(0), mode: "lane" }).scenario.mode, "lane");
});

test("normalize and Model reject invalid scenarios, obstacles and U-turns", () => {
  const clone = () => Mixed.normalize(Mixed.example(0));
  const bad = (mutate, pattern) => { const s = clone(); mutate(s); assert.throws(() => Mixed.normalize(s), pattern); };
  bad(s => { s.mode = "fast"; }, /Invalid mode or fleet/);
  bad(s => { s.fleet.pop(); }, /Invalid mode or fleet/);
  bad(s => { s.fleet[0].name = "Cycle"; }, /Check class order/);
  bad(s => { s.fleet[4].emergency = 1; }, /Check class order/);
  bad(s => { s.fleet[7].length = 16; }, /Length m out of range/);
  bad(s => { s.fleet[8].width = 3.6; }, /Width m out of range/);
  bad(s => { s.fleet[8].desired = 131; }, /Speed km\/h out of range/);
  bad(s => { s.fleet[8].gap = 0; }, /Stopped gap m out of range/);
  bad(s => { s.fleet[8].variation = 31; }, /Variation % out of range/);
  bad(s => { s.routes[0].mix[0] += 1; }, /Composition must total 100%/);
  bad(s => { s.routes[0].mix.pop(); }, /Composition must total 100%/);
  bad(s => { s.routes[0].mix[1] = -5; s.routes[0].mix[2] += 5; }, /Composition must total 100%/);
  bad(s => { s.routes[0].until = 8000; }, /Invalid demand cutoff/);
  bad(s => { s.roads[0].width = 1.5; }, /Check width, median or bend/);
  bad(s => { s.roads[0].endWidth = 25; }, /Check width, median or bend/);
  bad(s => { s.roads[0].median = 7; }, /Check width, median or bend/);
  bad(s => { s.roads[0].priority = 11; }, /Check width, median or bend/);
  bad(s => { s.roads[0].bend = 100; }, /Check width, median or bend/);
  bad(s => { s.roads[0].marks = "yes"; }, /Markings must be true or false/);
  bad(s => { s.roads.push({ ...s.roads[0], id: "Second eastbound" }); }, /Duplicate direction/);
  bad(s => { s.obstacles = Array.from({ length: 51 }, (_, i) => ({ road: "Eastbound", s: 20 + i * 6, d: 0, length: 4, width: 1 })); }, /At most 50 obstacles/);
  bad(s => { s.obstacles = [{ road: "Eastbound", s: 100, d: 0, length: 21, width: 2.4 }]; }, /Obstacle dimensions out of range/);
  bad(s => { s.obstacles = [{ road: "Eastbound", s: 100, d: 0, length: 0.2, width: 2 }]; }, /Obstacle dimensions out of range/);
  bad(s => { s.obstacles = [{ road: "Eastbound", s: "100", d: 0, length: 4, width: 2 }]; }, /Invalid obstacle/);
  bad(s => { s.version = 2; }, /version 1 scenario name/);
  bad(s => { s.duration = 7201; }, /Duration/);
  // Base geometry validation still applies: a broken route is rejected.
  bad(s => { s.routes[0].roads = ["Eastbound", "Eastbound"]; }, /connected sequence/);
  // Constructor checks: U-turns, obstacle placement, overlap.
  const uturn = Mixed.example(1);
  uturn.routes.push({ id: "U-turn", roads: ["W in", "W out"], rate: 100, truck: 0, mix: [...Mixed.mix] });
  assert.throws(() => new Mixed.Model(uturn), /Use a separate curved link for U-turns/);
  const obstacle = o => { const s = Mixed.example(0); s.obstacles = [o]; return s; };
  assert.throws(() => new Mixed.Model(obstacle({ road: "Eastbound", s: 5, d: 0, length: 16, width: 2.4 })), /Obstacle must fit on its road/);
  assert.throws(() => new Mixed.Model(obstacle({ road: "Eastbound", s: 200, d: 2.5, length: 4, width: 2 })), /Obstacle must fit on its road/);
  assert.throws(() => new Mixed.Model(obstacle({ road: "Nowhere", s: 100, d: 0, length: 4, width: 2 })), /Obstacle must fit on its road/);
  const overlapping = Mixed.example(0);
  overlapping.obstacles = [{ road: "Eastbound", s: 170, d: 0, length: 16, width: 2 }, { road: "Eastbound", s: 175, d: 0, length: 16, width: 2 }];
  assert.throws(() => new Mixed.Model(overlapping), /Obstacles overlap/);
  // A valid obstacle is built with a footprint body.
  const valid = new Mixed.Model(Mixed.example(3));
  assert.equal(valid.obstacles.length, 1);
  assert.equal(valid.obstacles[0].kind, "Obstacle");
  assert.equal(valid.obstacles[0].road.id, "Eastbound");
  assert.equal(valid.obstacles[0].body.l, 8);
  assert.equal(valid.obstacles[0].body.b, 1.2);
});

test("determinism and seed sensitivity", () => {
  const a = spin(Mixed.example(0), 60), b = spin(Mixed.example(0), 60);
  const c = spin({ ...Mixed.example(0), seed: 43 }, 60);
  assert.deepEqual(a.history, b.history);
  assert.deepEqual(a.arrivals, b.arrivals);
  assert.deepEqual(a.events, b.events);
  assert.equal(a.metrics().delay, b.metrics().delay);
  assert.ok(a.arrivals.length > 20 && a.completed > 0);
  assert.notDeepEqual(a.arrivals, c.arrivals);
  assert.notDeepEqual(a.history, c.history);
  // Same seed in a different lateral mode still schedules the same arrivals.
  const lane = spin({ ...Mixed.example(0), mode: "lane" }, 60);
  assert.deepEqual(lane.arrivals, a.arrivals);
  // Integer tick count is exact: 60 s at 0.1 s equals 600 ticks regardless of step batching.
  assert.equal(a.tick, 600);
});

test("heterogeneous generation, configurable composition and class dimensions", () => {
  const s = Mixed.example(0);
  Object.assign(s, { name: "Nine classes", seed: 11, duration: 60, obstacles: [], signals: [] });
  s.roads = [s.roads[0]];
  s.routes = Mixed.fleet.map((t, k) => ({ id: "Class " + k, roads: ["Eastbound"], rate: 300, truck: 0,
    mix: Mixed.fleet.map((_, j) => (j === k ? 100 : 0)) }));
  const { M, stats, summary } = trace(s);
  assert.equal(M.arrivals.length, 45);
  const perRoute = {}; for (const a of M.arrivals) perRoute[a.route] = (perRoute[a.route] || 0) + 1;
  for (let k = 0; k < 9; k++) assert.equal(perRoute["Class " + k], 5);
  for (const a of M.arrivals) {
    assert.equal(a.kind, Number(a.route.split(" ")[1]), "route composition mapped to the requested class");
    // Credit accrues one unit per 12 s at 300 veh/h; the first tick on which credit reaches 1
    // is stamped 11.9 s (the clock is advanced at the start of the tick), then every 12 s.
    const phase = (a.time + DT) / 12;
    assert.ok(Math.abs(phase - Math.round(phase)) < 1e-6, "arrival times follow the seeded periodic credit");
  }
  assert.equal(stats.kindsSeen.size, 9);
  for (let k = 0; k < 9; k++) {
    const tk = stats.typeByKind.get(k), base = Mixed.fleet[k];
    assert.ok(tk, "class " + base.name + " was admitted");
    assert.deepEqual([...tk.lengths], [base.length]);
    assert.deepEqual([...tk.widths], [base.width]);
    assert.deepEqual([...tk.bodyL], [base.length / 2]);
    assert.deepEqual([...tk.bodyB], [base.width / 2]);
    const desired = [...stats.desiredByKind.get(k)];
    for (const value of desired) {
      assert.ok(value >= base.desired * (1 - base.variation / 100) - 1e-3 && value <= base.desired * (1 + base.variation / 100) + 1e-3);
    }
  }
  const wanted = [...stats.desiredByKind.get(4)];
  assert.ok(wanted.length >= 3, "driver variation produces distinct desired speeds within a class");
  assert.equal(stats.collisions, 0);
  assert.equal(stats.boundaryViolations, 0);
  assert.equal(summary.admitted + summary.pending, 45);
  // Composition is configurable: one route carrying only buses.
  const busScenario = () => {
    const b = Mixed.example(0);
    Object.assign(b, { name: "Buses only", seed: 3, duration: 90, obstacles: [], signals: [] });
    b.roads = [b.roads[0]];
    b.routes = [{ id: "Bus flow", roads: ["Eastbound"], rate: 600, truck: 0, mix: [0, 0, 0, 0, 0, 0, 0, 100, 0] }];
    return b;
  };
  const base = trace(busScenario());
  assert.deepEqual([...base.stats.typeByKind.keys()], [7]);
  assert.deepEqual([...base.stats.typeByKind.get(7).lengths], [12]);
  assert.deepEqual([...base.stats.typeByKind.get(7).widths], [2.5]);
  assert.equal(base.summary.classes[7].entered, 15);
  assert.equal(base.summary.classes[7].exits + base.summary.classes[7].active, 15);
  assert.equal(base.summary.classes[4].entered, 0);
  // Editable fleet dimensions flow into footprints and boundary limits.
  const edited = structuredClone(base.M.scenario);
  edited.name = "Long wide buses";
  edited.fleet[7].length = 14; edited.fleet[7].width = 3.0;
  const wide = trace(edited);
  assert.deepEqual([...wide.stats.typeByKind.get(7).lengths], [14]);
  assert.deepEqual([...wide.stats.typeByKind.get(7).widths], [3.0]);
  assert.deepEqual([...wide.stats.typeByKind.get(7).bodyL], [7]);
  assert.deepEqual([...wide.stats.typeByKind.get(7).bodyB], [1.5]);
  assert.equal(wide.stats.collisions, 0);
  assert.equal(wide.stats.boundaryViolations, 0);
  assert.ok(wide.summary.completed + wide.summary.active > 0);
  // A 3 m carriageway cannot hold a 3.0 m wide bus: demand accumulates at the entry.
  const narrow = structuredClone(edited);
  Object.assign(narrow, { name: "Too narrow", duration: 30 });
  narrow.roads[0].width = 3.0; narrow.roads[0].endWidth = 3.0;
  const blocked = spin(narrow, 30).metrics();
  assert.equal(blocked.demand, 5);
  assert.equal(blocked.admitted, 0);
  assert.equal(blocked.pending, 5);
  assert.equal(blocked.completed, 0);
});

test("continuous lateral offsets, side-by-side travel and lane tracking across examples", () => {
  for (let i = 0; i < 5; i++) {
    const mix = exampleRun(i, "mixed"), lane = exampleRun(i, "lane");
    assert.ok(mix.stats.distinctOffsets.size >= 40, `#${i} mixed distinct lateral offsets ${mix.stats.distinctOffsets.size}`);
    assert.ok(mix.stats.sideSamples > 100, `#${i} mixed side-by-side samples`);
    assert.ok(mix.summary.lateralSd > 0.8, `#${i} mixed lateral spread`);
    assert.equal(mix.stats.boundaryViolations, 0);
    assert.equal(lane.stats.boundaryViolations, 0);
    assert.ok(lane.stats.laneDevMax <= 0.2, `#${i} lane centre deviation ${lane.stats.laneDevMax}`);
  }
  // Constant-width roads: lane mode holds vehicles exactly on the two lane centres.
  for (const i of [0, 1, 4]) {
    const lane = exampleRun(i, "lane");
    assert.equal(lane.stats.distinctOffsets.size, 2, `#${i} lane mode uses only two lane centres`);
    assert.equal(lane.stats.laneDevMax, 0, `#${i} no deviation from lane centre`);
    assert.equal(lane.stats.laneOffCentreTicks, 0);
    assert.ok(exampleRun(i, "mixed").stats.distinctOffsets.size > 60, `#${i} mixed mode occupies intermediate offsets`);
  }
  // Tapered roads (examples 2 and 3) move the legal lane centre inward with the width;
  // lane-mode vehicles follow that centre within the clamp and still occupy few distinct offsets.
  assert.ok(exampleRun(2, "lane").stats.laneDevMax <= 0.2 && exampleRun(2, "lane").stats.distinctOffsets.size <= 20);
  assert.ok(exampleRun(3, "lane").stats.laneDevMax <= 0.02 && exampleRun(3, "lane").stats.distinctOffsets.size <= 20);
  // Mixed mode spreads laterally much more than lane mode on the two-way road.
  assert.ok(exampleRun(0, "mixed").summary.lateralSd > exampleRun(0, "lane").summary.lateralSd + 0.25);
  assert.ok(exampleRun(1, "mixed").summary.lateralSd > exampleRun(1, "lane").summary.lateralSd + 0.5);
});

test("gapOptions selects free lateral gaps and rejects unsafe shifts", () => {
  const R = { id: "R" };
  const type = { length: 4.5, width: 1.8, side: 0.12, gap: 1.2, accept: 0.8, agility: 0.8, aggression: 0.5 };
  const ego = (s, d, speed) => ({ type, road: R, s, d, speed });
  const other = (s, d, speed = 4) => ({ type: { length: 4.5, width: 1.8, side: 0.12, gap: 1.2 }, road: R, s, d, speed });
  // Clearance is half widths plus the larger side margin, the slower-speed term and a 0.2 m steering margin.
  assert.ok(Math.abs(Mixed.clearance({ width: 1.8, side: 0.12, speed: 10 }, { width: 2.5, side: 0.3, speed: 5 }) - 2.725) < 1e-12);
  // Sep used by gapOptions for the class data below (neighbour at 4 m/s).
  const sep = Mixed.clearance(type, { width: 1.8, side: 0.12, speed: 4 });
  assert.ok(Math.abs(sep - 2.12) < 1e-12);
  const open = Mixed.gapOptions(ego(100, 0, 10), [], 3.5, false);
  assert.deepEqual(open, { target: 0, front: Infinity, lead: 0 });
  // A vehicle 5 m ahead (0.5 m bumper gap) leaves no safe shift inside a 0.5 m half-width: keep the offset and follow.
  const blocked = Mixed.gapOptions(ego(100, 0, 10), [other(105, 0)], 0.5, false);
  assert.equal(blocked.target, 0);
  assert.equal(blocked.front, 0.5);
  assert.equal(blocked.lead, 4);
  // A slower leader at 13.5 m bumper gap is overtaken laterally: the target sits one clearance column beside it.
  const free = Mixed.gapOptions(ego(100, 0, 10), [other(118, 0)], 3.2, false);
  assert.ok(Math.abs(free.target - -(sep + 0.12)) < 1e-9);
  assert.equal(free.front, 13.5);
  assert.equal(free.lead, 4);
  // If the left column is occupied, the right column is selected instead.
  const sideBlocked = Mixed.gapOptions(ego(100, 0, 10), [other(118, 0), other(118, -2.5)], 3.2, false);
  assert.ok(Math.abs(sideBlocked.target - (sep + 0.12)) < 1e-9);
  // Lane mode never leaves the requested offset.
  const laneLocked = Mixed.gapOptions(ego(100, 0, 10), [other(118, 0)], 3.2, true);
  assert.equal(laneLocked.target, 0);
  assert.equal(laneLocked.front, 13.5);
  // A fast closing follower (closing 3 m/s needs 1.2 + 3*0.8 = 3.6 s gap, only 2.5 m available) vetoes the left shift.
  const fastRear = Mixed.gapOptions(ego(100, 0, 15), [other(118, 0), other(93, -2.4, 18)], 3.2, false);
  assert.ok(Math.abs(fastRear.target - (sep + 0.12)) < 1e-9);
  // The same follower closing at only 0.5 m/s (needs 1.6 < 2.5) does not veto the left shift.
  const slowRear = Mixed.gapOptions(ego(100, 0, 15), [other(118, 0), other(93, -2.4, 15.5)], 3.2, false);
  assert.ok(Math.abs(slowRear.target + sep + 0.12) < 1e-9);
});

test("motorcycle filtering appears on a wide road only with continuous lateral freedom", () => {
  const mix = trace(filteringScenario("mixed")), lane = trace(filteringScenario("lane"));
  assert.deepEqual(mix.M.arrivals, lane.M.arrivals, "same seeded demand in both modes");
  for (const run of [mix, lane]) {
    assert.equal(run.stats.collisions, 0);
    assert.equal(run.stats.boundaryViolations, 0);
    assert.equal(run.stats.signalViolations, 0);
    assert.equal(run.summary.guards, 0);
    assert.equal(run.summary.admitted + run.summary.pending, 60);
  }
  assert.equal(mix.M.arrivals.filter(a => a.route === "Slow").length, 15);
  assert.equal(mix.M.arrivals.filter(a => a.route === "Moto").length, 45);
  // Motorcycles overtake heavy vehicles side by side in mixed mode (1503 pair-ticks) and never in lane mode.
  assert.ok(mix.stats.overtakeSamples > 500, "mixed overtaking samples " + mix.stats.overtakeSamples);
  assert.equal(lane.stats.overtakeSamples, 0);
  assert.ok(mix.stats.sideSamples > lane.stats.sideSamples);
  assert.ok(mix.summary.lateralSd > 1.5 && lane.summary.lateralSd < 1.6);
  assert.ok(mix.summary.lateralSd > lane.summary.lateralSd + 0.2);
  assert.ok(mix.stats.distinctOffsets.size >= 60);
  assert.ok(lane.stats.distinctOffsets.size <= 2);
  const mean = (run, route, key) => run.stats.routeStats[route][key] / run.stats.routeStats[route].exits;
  assert.ok(mix.stats.routeStats.Moto.exits >= 30 && mix.stats.routeStats.Slow.exits >= 10);
  // Motorcycles thread past the heavy vehicles: shorter trips than slow vehicles and than lane-bound motorcycles.
  assert.ok(mean(mix, "Moto", "trip") < mean(mix, "Slow", "trip") - 5, "moto " + mean(mix, "Moto", "trip") + " slow " + mean(mix, "Slow", "trip"));
  assert.ok(mean(mix, "Moto", "trip") < mean(lane, "Moto", "trip") - 2, "mixed " + mean(mix, "Moto", "trip") + " lane " + mean(lane, "Moto", "trip"));
  assert.ok(mix.summary.delay < lane.summary.delay - 1.5, "mixed delay " + mix.summary.delay + " lane " + lane.summary.delay);
});

test("obstacles are avoided with side clearance and widen effective capacity in mixed mode", () => {
  const mix = exampleRun(3, "mixed"), lane = exampleRun(3, "lane");
  assert.equal(mix.stats.collisions, 0, "no vehicle body overlaps the obstacle footprint or another vehicle");
  assert.equal(lane.stats.collisions, 0);
  assert.ok(mix.stats.obstaclePasses > 1000, "vehicles pass alongside the obstacle: " + mix.stats.obstaclePasses);
  assert.ok(lane.stats.obstaclePasses > 100 && lane.stats.obstaclePasses < mix.stats.obstaclePasses);
  // In lane mode the blocked lane queues indefinitely behind the works; mixed traffic uses the remaining width.
  assert.ok(mix.summary.completed > lane.summary.completed * 1.5, `done ${mix.summary.completed} vs ${lane.summary.completed}`);
  assert.ok(peakQueueM(mix.M) < peakQueueM(lane.M) / 2, `queue metres ${peakQueueM(mix.M)} vs ${peakQueueM(lane.M)}`);
  assert.ok(lane.summary.maxQueue >= 30 && lane.summary.pending > 0);
  assert.equal(mix.summary.admitted + mix.summary.pending, 120);
});

test("no body overlap, boundary escape or non-finite state in any example run", () => {
  for (let i = 0; i < 5; i++) for (const mode of ["mixed", "lane"]) {
    const { M, stats, summary } = exampleRun(i, mode);
    const tag = `#${i} ${mode}`;
    assert.equal(stats.collisions, 0, tag + " collisions");
    assert.equal(stats.boundaryViolations, 0, tag + " boundary violations");
    assert.equal(stats.nonFinite, 0, tag + " non-finite states");
    assert.ok(stats.maxSpeedRatio <= 1.0001, tag + " speed overshoot " + stats.maxSpeedRatio);
    assert.ok(summary.guards <= 20, tag + " guard fallbacks " + summary.guards);
    // Per-vehicle counters still in the network must be added to those retired on completion.
    const activeGuards = [...M.vehicles.values()].reduce((a, v) => a + (v.fallbacks || 0), 0);
    assert.equal(summary.guards, stats.guardFlags + activeGuards, tag + " guard count matches per-vehicle counters");
    assert.ok(summary.completed > 0, tag + " completes trips");
    assert.ok(stats.maxActive > 0);
  }
  // The dense scenario records guard interventions and reports them identically.
  const dense = exampleRun(4, "mixed");
  assert.ok(dense.summary.guards >= 1);
  assert.equal(dense.summary.guards, dense.M.fallbacks);
});

test("vehicle conservation, class accounting and crossing identities", () => {
  for (let i = 0; i < 5; i++) for (const mode of ["mixed", "lane"]) {
    const { M, stats } = exampleRun(i, mode);
    const m = M.metrics();
    const tag = `#${i} ${mode}`;
    assert.equal(m.demand, M.arrivals.length, tag + " generated arrivals recorded");
    assert.equal(m.admitted, m.active + m.completed, tag + " admitted = active + completed");
    assert.equal(m.demand, m.admitted + m.pending, tag + " demand = admitted + backlog");
    assert.equal(m.active, M.vehicles.size, tag + " active count equals fleet size");
    assert.equal(m.completed, M.completed, tag + " completed count");
    assert.equal(m.exits, m.completed);
    assert.ok(M.history.length >= 20);
    assert.equal(M.history.at(-1).time, m.time);
    for (const row of M.history) {
      assert.equal(row.admitted, row.active + row.completed, tag + " history conservation at " + row.time);
      assert.equal(row.demand, row.admitted + row.pending, tag + " history demand at " + row.time);
      assert.ok(row.active >= 0 && row.completed >= 0);
    }
    let entered = 0, exits = 0, active = 0;
    m.classes.forEach((c, k) => {
      assert.equal(c.name, Mixed.fleet[k].name);
      assert.equal(c.entered, M.stats[k].entered);
      assert.equal(c.entered, c.exits + c.active, tag + " class " + c.name);
      entered += c.entered; exits += c.exits; active += c.active;
    });
    assert.equal(entered, m.admitted, tag + " class entries sum");
    assert.equal(exits, m.completed, tag + " class exits sum");
    assert.equal(active, m.active, tag + " class active sum");
    const finished = Object.values(stats.routeStats).reduce((a, r) => a + r.exits, 0);
    assert.equal(finished, m.completed, tag + " per-route completions sum");
    assert.equal(m.crossings, M.events.length - M.completed, tag + " crossings identity");
    if (i === 1) {
      assert.ok(m.crossings > 50, tag + " junction crossings recorded");
      assert.equal(M.events.length, m.crossings + m.completed);
    } else {
      assert.equal(m.crossings, 0, tag + " single-road routes cross no junction");
      assert.equal(M.events.length, M.completed);
    }
  }
});

test("signal compliance, phase timing and amber dilemma", () => {
  for (const mode of ["mixed", "lane"]) {
    const { M, stats, summary } = exampleRun(1, mode);
    assert.equal(stats.signalViolations, 0, mode + " no vehicle crosses the stop line on red");
    assert.deepEqual([...stats.aspectsSeen].sort(), ["amber", "green", "red"]);
    assert.ok(summary.crossings > 50);
    assert.equal(summary.crossings, M.events.length - M.completed);
    const clearance = M.metrics().clearance;
    assert.ok(clearance !== null && clearance > 0 && clearance < 60, mode + " queue clearance " + clearance);
    assert.ok(M.history.filter(h => h.clearance != null).length > 50);
  }
  const mix = exampleRun(1, "mixed");
  assert.ok(mix.M.events.some(e => e.aspect === "amber"), "some vehicles legally commit during amber");
  assert.ok(mix.M.events.some(e => e.aspect === "green"));
  // Fixed-time program: cycle 57 s = 27 green A, 3 amber, 1 all-red, 22 green B, 3 amber, 1 all-red.
  const S = new Mixed.Model(Mixed.example(1));
  const wIn = S.roads.get("W in"), nIn = S.roads.get("N in");
  const at = (t, r) => { S.tick = Math.round(t / DT); return S.signal(r); };
  assert.equal(at(0, wIn), "green");
  assert.equal(at(26.9, wIn), "green");
  assert.equal(at(27, wIn), "amber");
  assert.equal(at(29.9, wIn), "amber");
  assert.equal(at(30, wIn), "red");
  assert.equal(at(31, nIn), "green");
  assert.equal(at(52.9, nIn), "green");
  assert.equal(at(53, nIn), "amber");
  assert.equal(at(56, nIn), "red");
  assert.equal(at(57, wIn), "green");
  // Amber dilemma and red/green decision on a synthetic vehicle.
  const rw = S.roads.get("W in"), sedan = S.scenario.fleet[4];
  const line = rw.length - rw.trim;
  const vehicle = (dist, speed) => ({ road: rw, next: S.roads.get("E out"), s: line - sedan.length / 2 - dist, speed, type: { ...sedan }, d: 0 });
  S.signal = () => "amber";
  // Stop distance = v*t_reaction + v^2/(2b) = 10*1.2 + 100/4.4 = 34.7 m.
  assert.equal(S.signalDecision(rw, vehicle(50, 10)), "stop");
  assert.equal(S.signalDecision(rw, vehicle(10, 10)), "go");
  S.signal = () => "red";
  assert.equal(S.signalDecision(rw, vehicle(10, 10)), "stop");
  S.signal = () => "green";
  assert.equal(S.signalDecision(rw, vehicle(0.1, 10)), "go");
});

test("signalised junction structure and concurrent compatible movements", () => {
  const probe = new Mixed.Model(Mixed.example(1));
  assert.deepEqual([...probe.junctions.entries()].map(([n, j]) => n + ":" + j.movements.size).sort(), ["E:1", "J:16", "N:1", "S:1", "W:1"]);
  const J = probe.junctions.get("J");
  const through = J.movements.get("W in>E out"), opposite = J.movements.get("E in>W out"), crossing = J.movements.get("N in>S out");
  assert.equal(through.straight, true);
  assert.equal(crossing.straight, true);
  assert.equal(J.movements.get("W in>N out").straight, false);
  assert.ok(J.movements.get("W in>N out").turn < -1 && J.movements.get("W in>S out").turn > 1);
  // Opposing through connectors are laterally separated; crossing through connectors conflict.
  assert.equal(through.conflicts.has(opposite.key), false);
  const c = through.conflicts.get(crossing.key);
  assert.ok(c && c.frac >= 0 && c.frac <= 1 && c.endFrac >= c.frac && c.endFrac <= 1);
  assert.ok(c.otherFrac >= 0 && c.otherEndFrac >= c.otherFrac && c.dist < Mixed.MOVEMENT_CLEARANCE);
  assert.deepEqual(crossing.conflicts.get(through.key), { frac: c.otherFrac, otherFrac: c.frac, endFrac: c.otherEndFrac, otherEndFrac: c.endFrac, dist: c.dist });
  assert.ok(through.sameOrigin.has("W in>N out"));
  assert.ok(through.sameDestination.has("N in>E out"));
  for (const mode of ["mixed", "lane"]) {
    const { stats } = exampleRun(1, mode);
    assert.ok(stats.maxOccupants >= 2, mode + " multiple vehicles inside the junction");
    assert.ok(stats.concurrentMovementTicks > 500, mode + " compatible movements proceed together: " + stats.concurrentMovementTicks);
    assert.ok(stats.maxConcurrentMovements >= 2, mode + " distinct movements concurrent");
    assert.equal(stats.movementsSeen.size, 8, mode + " all eight routed movements used");
  }
});

test("queue formation and dissipation at the signalised junction", () => {
  const { M, summary } = exampleRun(1, "mixed");
  const series = M.history.map(h => ({ t: h.time, q: h.queue, qM: h.queueM }));
  const peak = Math.max(...series.map(s => s.q));
  assert.ok(peak >= 10, "queue builds to " + peak + " stopped vehicles");
  assert.equal(peak, summary.maxQueue);
  assert.equal(peak, M.maxQueue);
  assert.equal(peak, exampleRun(1, "mixed").stats.peakQueue);
  assert.ok(peakQueueM(M) >= 10, "queue reaches metres: " + peakQueueM(M));
  assert.ok(summary.congestion > 50, "sustained congestion time " + summary.congestion);
  const peakIndex = series.findIndex(s => s.q === peak);
  const afterPeak = series.slice(peakIndex + 1).map(s => s.q);
  assert.ok(afterPeak.length > 5);
  assert.ok(Math.min(...afterPeak) <= peak - 6, `queue discharges after peak ${peak} to ${Math.min(...afterPeak)}`);
  assert.ok(series[0].q <= 1, "network starts empty");
  assert.ok(series.at(-1).q > 0, "evening peak leaves a residual queue at 240 s");
  // Lane-restricted traffic queues more than mixed traffic with the same arrivals.
  const lane = exampleRun(1, "lane");
  assert.ok(peakQueueM(lane.M) > peakQueueM(M) * 1.5);
});

test("entryStatus resolves following, origin, merge, conflict, exit, yield and priority rules", () => {
  const M = new Mixed.Model(Mixed.example(1));
  M.signals.clear();
  const J = M.junctions.get("J");
  const sedan = M.scenario.fleet[4];
  const ego = (roadId, nextId, over = {}) => {
    const r = M.roads.get(roadId);
    return { id: 9001, type: { ...sedan }, s: r.length - r.trim - 10, d: 0, speed: 5, road: r, next: M.roads.get(nextId), ...over };
  };
  const occ = (roadId, nextId, over = {}) => {
    const o = { id: 2, type: { ...sedan }, d: 0, junctionMovement: J.movements.get(roadId + ">" + nextId), junctionTravelled: 0, ...over };
    o.junctionD = over.junctionD ?? o.d;
    return o;
  };
  const check = (v, r, next, near, occupants) => {
    M.vehicles.clear(); J.occupants.clear();
    for (const o of occupants) { M.vehicles.set(o.id, o); J.occupants.add(o); }
    return M.entryStatus(v, r, next, near);
  };
  const ok = { blocked: false, reason: "" };
  const v = ego("W in", "E out");
  // Same movement: follow until leader rear >= gap + 0.3 (sedan gap 1.3, rear = travelled - 2.25).
  assert.deepEqual(check(v, v.road, v.next, [], [occ("W in", "E out", { junctionTravelled: 5 })]), ok);
  assert.deepEqual(check(v, v.road, v.next, [], [occ("W in", "E out", { junctionTravelled: 3.5 })]), { blocked: true, reason: "follow" });
  assert.deepEqual(check(v, v.road, v.next, [], [occ("W in", "E out", { junctionTravelled: 4 })]), ok);
  // Straight movement allows side-by-side entry when lateral separation clears the combined width plus margins.
  assert.deepEqual(check(v, v.road, v.next, [], [occ("W in", "E out", { junctionTravelled: 0, d: 2.5 })]), ok);
  assert.deepEqual(check(v, v.road, v.next, [], [occ("W in", "E out", { junctionTravelled: 0, d: 1.5 })]), { blocked: true, reason: "follow" });
  // Same origin with a turning companion: a left-turner starting to the ego's right cuts across and blocks
  // until its rear clears the whole connector (28 + 0.3); starting on the ego's left is safe side by side.
  assert.deepEqual(check(v, v.road, v.next, [], [occ("W in", "N out", { junctionTravelled: 10, junctionD: 2.5 })]), { blocked: true, reason: "origin" });
  assert.deepEqual(check(v, v.road, v.next, [], [occ("W in", "N out", { junctionTravelled: 31, junctionD: 2.5 })]), ok);
  assert.deepEqual(check(v, v.road, v.next, [], [occ("W in", "N out", { junctionTravelled: 10, junctionD: -2.5 })]), ok);
  // Same destination: merging movement blocked until occupant rear >= connector + gap + 0.3.
  const vS = ego("S in", "E out");
  assert.deepEqual(check(vS, vS.road, vS.next, [], [occ("N in", "E out", { junctionTravelled: 12, junctionD: 2.5 })]), { blocked: true, reason: "merge" });
  assert.deepEqual(check(vS, vS.road, vS.next, [], [occ("N in", "E out", { junctionTravelled: 32, junctionD: 2.5 })]), ok);
  // Crossing conflict: released once the occupant's rear clears the end of its own sampled conflict zone.
  const self = J.movements.get("N in>S out").conflicts.get("W in>E out");
  const connLen = J.movements.get("N in>S out").from.trim + J.movements.get("N in>S out").to.trim;
  assert.equal(connLen, 28);
  assert.ok(self.endFrac > self.frac);
  const release = self.endFrac * connLen + sedan.length / 2 + sedan.gap + 0.35;
  assert.deepEqual(check(v, v.road, v.next, [], [occ("N in", "S out", { junctionTravelled: release - 0.6, junctionD: 3 })]), { blocked: true, reason: "conflict" });
  assert.deepEqual(check(v, v.road, v.next, [], [occ("N in", "S out", { junctionTravelled: release + 0.6, junctionD: 3 })]), ok);
  // Exit blocked: a user occupying the entry of the receiving road within the longitudinal/lateral envelope.
  const eout = M.roads.get("E out");
  const stationary = (s, d) => ({ road: eout, s, d, type: { ...sedan, side: 0.12 } });
  assert.deepEqual(check(v, v.road, v.next, [stationary(eout.trim + 2, 0)], []), { blocked: true, reason: "exit" });
  assert.deepEqual(check(v, v.road, v.next, [stationary(eout.trim + 2, 3.5)], []), ok);
  assert.deepEqual(check(v, v.road, v.next, [stationary(eout.trim + 30, 0)], []), ok);
  // Unsignalised yield: lower-priority or later-arriving conflicting traffic with a short time-to-line blocks.
  const nin = M.roads.get("N in");
  const other = (dist, speed) => ({ id: 77, road: nin, next: M.roads.get("S out"), s: nin.length - nin.trim - dist, speed, type: { ...sedan }, d: 0 });
  assert.deepEqual(check(v, v.road, v.next, [], []), ok, "empty junction allows entry");
  M.vehicles.clear(); M.vehicles.set(77, other(5, 5));
  assert.deepEqual(M.entryStatus(v, v.road, v.next, []), { blocked: true, reason: "yield" }, "arrives in 1.0 s < accept + 0.8");
  M.vehicles.clear(); M.vehicles.set(77, other(15, 5));
  assert.deepEqual(M.entryStatus(v, v.road, v.next, []), ok, "arrives in 3.0 s");
  M.vehicles.clear(); M.vehicles.set(77, other(3, 0));
  assert.deepEqual(M.entryStatus(v, v.road, v.next, []), { blocked: true, reason: "yield" }, "stopped 3 m away at 2.5 m/s floor: 1.2 s");
  M.roads.get("N in").priority = 5; M.roads.get("W in").priority = 0;
  M.vehicles.clear(); M.vehicles.set(77, other(6, 5));
  assert.deepEqual(M.entryStatus(v, v.road, v.next, []), { blocked: true, reason: "yield" }, "other road has priority");
  M.roads.get("W in").priority = 5; M.roads.get("N in").priority = 0;
  M.vehicles.clear(); M.vehicles.set(77, other(6, 5));
  assert.deepEqual(M.entryStatus(v, v.road, v.next, []), ok, "ego road has priority");
});

test("unsignalised T-junction: priority produces starvation while equal priority stays fair, mixed mode serves more", () => {
  const priorityMix = trace(mergeTScenario(5, 0, "mixed"));
  const priorityLane = trace(mergeTScenario(5, 0, "lane"));
  const equalMix = trace(mergeTScenario(0, 0, "mixed"));
  for (const run of [priorityMix, priorityLane, equalMix]) {
    assert.equal(run.stats.collisions, 0);
    assert.equal(run.stats.boundaryViolations, 0);
    assert.equal(run.stats.signalViolations, 0);
    assert.ok(run.stats.maxOccupants >= 2);
  }
  const mean = (run, route, key) => run.stats.routeStats[route][key] / run.stats.routeStats[route].exits;
  // Priority 5 vs 0: main road flows almost freely, side road waits. Equal priority: both wait about the same.
  assert.ok(mean(priorityMix, "Main", "wait") < 2, "main wait " + mean(priorityMix, "Main", "wait"));
  assert.ok(mean(priorityMix, "Side", "wait") > 15, "side wait " + mean(priorityMix, "Side", "wait"));
  assert.ok(mean(priorityMix, "Side", "wait") - mean(priorityMix, "Main", "wait") > 20);
  assert.ok(Math.abs(mean(equalMix, "Side", "wait") - mean(equalMix, "Main", "wait")) < 5,
    `equal priority waits side ${mean(equalMix, "Side", "wait")} main ${mean(equalMix, "Main", "wait")}`);
  assert.ok(mean(priorityMix, "Side", "wait") > mean(priorityMix, "Main", "wait") * 5);
  // Mixed lateral freedom reduces side-road waiting and queue spillback and serves more vehicles.
  assert.ok(priorityMix.stats.routeStats.Main.exits >= 30 && priorityMix.stats.routeStats.Side.exits >= 12);
  assert.ok(priorityMix.summary.completed > priorityLane.summary.completed + 5, `done ${priorityMix.summary.completed} vs ${priorityLane.summary.completed}`);
  assert.ok(mean(priorityLane, "Side", "wait") > mean(priorityMix, "Side", "wait") + 5,
    `side wait lane ${mean(priorityLane, "Side", "wait")} mixed ${mean(priorityMix, "Side", "wait")}`);
  assert.ok(peakQueueM(priorityLane.M) > peakQueueM(priorityMix.M) * 2, `queue metres ${peakQueueM(priorityLane.M)} vs ${peakQueueM(priorityMix.M)}`);
  assert.equal(priorityLane.summary.guards, 0);
  assert.equal(priorityMix.summary.guards, 0);
  assert.equal(equalMix.summary.guards, 0);
});

test("scenario import/export round trip reproduces runs and rejects tampering", () => {
  const source = Mixed.example(3);
  const frozen = JSON.stringify(source);
  const exported = JSON.stringify(Mixed.normalize(source), null, 2);
  assert.equal(JSON.stringify(source), frozen, "normalize leaves the source scenario untouched");
  const a = trace(Mixed.normalize(source)), b = trace(Mixed.normalize(JSON.parse(exported)));
  assert.deepEqual(a.M.scenario, b.M.scenario);
  assert.deepEqual(a.M.history, b.M.history);
  assert.deepEqual(a.M.arrivals, b.M.arrivals);
  assert.deepEqual(a.stats.routeStats, b.stats.routeStats);
  // Edited fleet, mix, obstacle, mode and duration survive a JSON round trip and run identically.
  const custom = Mixed.normalize(Mixed.example(4));
  Object.assign(custom, { mode: "lane", duration: 40, name: "Round trip custom" });
  custom.fleet[0].side = 0.2;
  custom.fleet[5].agility = 0.6;
  custom.routes[0].mix = [5, 40, 10, 10, 10, 5, 5, 10, 5];
  custom.obstacles = [{ road: "Eastbound", s: 120, d: 1.8, length: 4, width: 1.8 }];
  const normalized = Mixed.normalize(custom);
  const round = Mixed.normalize(JSON.parse(JSON.stringify(normalized)));
  assert.deepEqual(round, normalized);
  const c1 = trace(normalized), c2 = trace(round);
  assert.deepEqual(c1.M.history, c2.M.history);
  assert.equal(c1.stats.collisions, 0);
  assert.equal(c1.M.scenario.routes[0].mix.reduce((x, y) => x + y, 0), 100);
  // Tampered JSON is rejected at validation.
  const tamper = (mutate, pattern) => {
    const copy = JSON.parse(JSON.stringify(normalized));
    mutate(copy);
    assert.throws(() => Mixed.normalize(copy), pattern);
  };
  tamper(c => { c.routes[0].mix[0] = 4; }, /Composition must total 100%/);
  tamper(c => { c.fleet.reverse(); }, /Check class order/);
  tamper(c => { c.fleet[3].name = "Van"; }, /Check class order/);
  tamper(c => { c.roads.push({ ...c.roads[0], id: "Duplicate" }); }, /Duplicate direction/);
  tamper(c => { c.roads[0].endWidth = 1; }, /Check width, median or bend/);
  tamper(c => { c.mode = "rail"; }, /Invalid mode or fleet/);
  tamper(c => { c.version = 9; }, /version 1 scenario name/);
  tamper(c => { c.duration = 0; }, /Duration/);
  const outside = JSON.parse(JSON.stringify(normalized));
  outside.obstacles.push({ road: "Eastbound", s: 379, d: 0, length: 4, width: 2 }); // extends 1 m past the 380 m road end
  assert.throws(() => new Mixed.Model(outside), /Obstacle must fit on its road/);
});

test("analytics identities, distributions and class statistics", () => {
  for (const [i, mode] of [[0, "mixed"], [1, "mixed"], [1, "lane"], [4, "mixed"]]) {
    const { M } = exampleRun(i, mode);
    const m = M.metrics(), h = M.history, tag = `#${i} ${mode}`;
    assert.ok(h.length >= 20);
    for (let k = 1; k < h.length; k++) assert.ok(Math.abs(h[k].time - h[k - 1].time - 1) < 1e-9, tag + " 1 s history spacing");
    assert.ok(Math.abs(h.at(-1).time - M.time) < 1e-9);
    assert.deepEqual(Object.keys(h.at(-1)).sort(), Object.keys(m).sort());
    assert.ok(Math.abs(m.volume - 3600 * m.admitted / m.time) < 1e-9);
    assert.ok(Math.abs(m.throughput - 3600 * m.completed / m.time) < 1e-9);
    assert.ok(Math.abs(m.density - m.active / M.km) < 1e-9);
    assert.ok(Math.abs(M.area - [...M.roads.values()].reduce((a, r) => a + r.length * (r.width + r.endWidth) / 2, 0)) < 1e-6);
    let area = 0; for (const v of M.vehicles.values()) area += v.type.length * v.type.width;
    assert.ok(Math.abs(m.occupancy - 100 * area / M.area) < 1e-9);
    assert.ok(m.occupancy >= 0 && m.occupancy <= 100);
    let speedBins = 0, lateralBins = 0;
    for (let b = 0; b < 5; b++) { speedBins += m["speedBin" + b]; lateralBins += m["lateralBin" + b]; }
    assert.equal(speedBins, m.active, tag + " speed histogram covers active vehicles");
    assert.equal(lateralBins, m.active, tag + " lateral histogram covers active vehicles");
    assert.ok(m.timeMeanSpeed >= 0 && m.timeMeanSpeed <= 130);
    assert.ok(m.lateralMean !== null && m.lateralSd !== null && m.lateralSd >= 0);
    assert.ok(m.demandRate > 0 && m.queueM >= 0 && m.queueMean >= 0);
    assert.equal(m.guards, M.fallbacks);
    assert.equal(m.exits, m.completed);
    // Peak queue is tracked on every 0.1 s tick, so it can exceed the maximum on the 1 s snapshots.
    assert.ok(m.maxQueue >= Math.max(...h.map(r => r.queue), m.queue));
    assert.ok(m.maxQueue >= m.queue && Number.isInteger(m.maxQueue));
    assert.ok(m.delay >= 0 && m.delay <= m.travel + 1e-9);
    assert.ok(m.space === null || m.space >= 0);
    assert.ok(m.temporal === null || m.temporal > 0);
    assert.ok(m.ttc === null || m.ttc >= 0);
    assert.ok(m.clearance === null || m.clearance > 0);
    assert.equal(m.classes.length, 9);
    for (const c of m.classes) {
      if (c.exits > 0) {
        assert.ok(c.meanTravel > 0 && c.meanDelay >= 0 && c.meanWait >= 0 && c.meanDelay <= c.meanTravel + 1e-9);
      } else {
        assert.equal(c.meanTravel, null); assert.equal(c.meanDelay, null); assert.equal(c.meanWait, null);
      }
      if (c.meanSpeed !== null) assert.ok(c.meanSpeed >= 0 && c.meanSpeed <= 130);
    }
  }
  // Signalised junction exposes queue clearance; free-flow corridors have no signal so clearance stays null.
  const e1 = exampleRun(1, "mixed").summary;
  assert.ok(e1.clearance > 0 && e1.crossings > 0 && e1.temporal > 0 && e1.space > 0 && e1.ttc !== null);
  const e0 = exampleRun(0, "mixed").summary;
  assert.equal(e0.clearance, null);
  assert.equal(e0.crossings, 0);
  assert.ok(e0.queueM >= 0 && e0.speedBin0 + e0.speedBin1 + e0.speedBin2 + e0.speedBin3 + e0.speedBin4 === e0.active);
});

test("lane-vs-mixed comparison keeps every input identical and changes only lateral freedom", () => {
  for (let i = 0; i < 5; i++) {
    const mix = exampleRun(i, "mixed"), lane = exampleRun(i, "lane");
    const tag = "#" + i;
    assert.equal(mix.M.scenario.mode, "mixed");
    assert.equal(lane.M.scenario.mode, "lane");
    const strip = s => ({ ...s, mode: null });
    assert.deepEqual(strip(mix.M.scenario), strip(lane.M.scenario), tag + " identical scenario apart from mode");
    assert.ok(mix.M.arrivals.length > 100, tag + " arrivals recorded");
    assert.deepEqual(mix.M.arrivals, lane.M.arrivals, tag + " identical arrival schedule (time, class, route)");
    assert.deepEqual(mix.stats.aspectSeries, lane.stats.aspectSeries, tag + " identical signal aspects over time");
    assert.ok(mix.stats.aspectSeries.length >= 20);
    assert.equal(mix.M.time, lane.M.time, tag + " identical duration");
    assert.equal(mix.summary.demandRate, lane.summary.demandRate, tag + " identical demand rate");
    // Outcomes differ only because of lateral freedom.
    assert.ok(mix.summary.completed > lane.summary.completed, `${tag} mixed completes ${mix.summary.completed} vs lane ${lane.summary.completed}`);
    assert.ok(mix.summary.lateralSd > 0 && lane.summary.lateralSd > 0);
    if (i !== 3) assert.ok(mix.summary.delay < lane.summary.delay, `${tag} delay mixed ${mix.summary.delay} vs lane ${lane.summary.delay}`);
    else assert.ok(peakQueueM(mix.M) < peakQueueM(lane.M) / 2, "obstacle scenario queue metres");
  }
  // Side-by-side movement and overtaking only exist in mixed mode.
  for (const [i, mode] of [[0, "mixed"], [1, "mixed"], [2, "mixed"], [4, "mixed"]]) {
    assert.ok(exampleRun(i, mode).stats.overtakeSamples > 0);
    assert.equal(exampleRun(i, "lane").stats.overtakeSamples, 0);
  }
  // Generic replay: re-running either mode from the captured scenario reproduces its own history.
  const replay = new Mixed.Model(exampleRun(1, "mixed").M.scenario);
  while (!replay.finished) replay.step();
  assert.deepEqual(replay.history, exampleRun(1, "mixed").M.history);
});

test("density performance and conservation at doubled demand", () => {
  const s = Mixed.example(0);
  Object.assign(s, { name: "Density stress", duration: 150 });
  for (const r of s.routes) r.rate *= 2; // 3600 veh/h eastbound + 3000 veh/h westbound
  const M = new Mixed.Model(s);
  const t0 = performance.now();
  let peakActive = 0;
  while (!M.finished) {
    M.step();
    if (M.vehicles.size > peakActive) peakActive = M.vehicles.size;
  }
  const elapsed = performance.now() - t0;
  const ticksPerSecond = M.tick / elapsed * 1000;
  const m = M.metrics();
  assert.ok(peakActive >= 80, "peak concurrent vehicles " + peakActive);
  assert.ok(elapsed < 15000, "elapsed ms " + elapsed.toFixed(0));
  assert.ok(ticksPerSecond >= 120, "ticks per second " + ticksPerSecond.toFixed(0));
  assert.equal(m.demand, M.arrivals.length);
  assert.equal(m.admitted, m.active + m.completed);
  assert.equal(m.demand, m.admitted + m.pending);
  assert.ok(m.completed >= 100, "completed " + m.completed);
  assert.ok(m.pending > 0, "oversaturated entry forms an external backlog");
  assert.ok(m.guards <= 20, "guards " + m.guards);
  assert.ok(Number.isFinite(m.delay) && m.delay > 0);
  for (const row of M.history) assert.equal(row.admitted, row.active + row.completed);
});
