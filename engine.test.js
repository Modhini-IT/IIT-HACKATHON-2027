const test = require("node:test");
const assert = require("node:assert/strict");
const { Simulation, demo, validate, GAP } = require("./engine.js");

function verify(sim) {
  const metrics = sim.metrics();
  assert.equal(metrics.admitted, metrics.active + metrics.completed);
  const backlog = sim.streams.reduce((total, s) => total + s.pending.length - s.head, 0);
  assert.equal(metrics.demand, metrics.admitted + backlog);
  const ids = new Set();
  for (const road of sim.roads.values()) {
    for (const lane of road.traffic) {
      for (let i = 0; i < lane.length; i++) {
        const v = lane[i];
        assert.ok(!ids.has(v.id));
        assert.ok(Number.isFinite(v.speed) && v.speed >= 0);
        assert.ok(v.position >= 0 && v.position <= road.length + 1e-9);
        assert.equal(sim.vehicles.get(v.id), v);
        if (i) assert.ok(lane[i - 1].position - lane[i - 1].type.length - v.position >= GAP - 1e-8);
        ids.add(v.id);
      }
    }
  }
  assert.equal(ids.size, metrics.active);
}

function run(scenario, observe = () => {}) {
  const sim = new Simulation(scenario);
  while (!sim.finished) {
    sim.step();
    verify(sim);
    observe(sim);
  }
  return sim;
}

function corridor(lanes, rate) {
  const s = demo();
  s.roads = [{ ...s.roads[0], lanes }];
  s.routes = [{ ...s.routes[0], roads: [s.roads[0].id], rate }];
  s.signals = [];
  return s;
}

test("single lane admits and clears light demand", () => {
  const sim = run(corridor(1, 120));
  assert.equal(sim.generated, 10);
  assert.ok(sim.completed >= 8);
  assert.equal(sim.metrics().pending, 0);
});

test("multiple lanes carry mixed traffic and heavy demand backs up", () => {
  const lanes = new Set();
  const types = new Set();
  const sim = run(corridor(2, 6000), (state) => {
    for (const v of state.vehicles.values()) {
      lanes.add(v.lane);
      types.add(v.type.length);
    }
  });
  assert.equal(lanes.size, 2);
  assert.equal(types.size, 2);
  assert.equal(sim.generated, 500);
  assert.ok(sim.metrics().pending > 0);
});

test("fixed signal blocks the red approach and queues subsequently discharge", () => {
  const states = new Set();
  let peak = 0;
  let cleared = false;
  const sim = run(demo(), (state) => {
    states.add(state.signal(state.roads.get("North in")));
    if (state.time < 28) assert.equal(state.roads.get("North in").crossings, 0);
    const count = state.queue();
    peak = Math.max(count, peak);
    if (peak >= 3 && count < peak) cleared = true;
  });
  assert.deepEqual(states, new Set(["red", "green", "amber"]));
  assert.ok(cleared && sim.completed > 0);
});

test("both streams clear the unsignalized junction through reservations", () => {
  const s = { ...demo(), signals: [] };
  const sim = run(s);
  assert.ok(sim.roads.get("West in").crossings > 0);
  assert.ok(sim.roads.get("North in").crossings > 0);
});

test("seed, input order and tick count reproduce the same history", () => {
  assert.deepEqual(run(demo()).history, run(demo()).history);
  assert.notDeepEqual(run(demo()).history, run({ ...demo(), seed: 43 }).history);
});

test("import rejects broken routes, invalid lanes and incomplete signal groups", () => {
  const s = demo();
  s.routes[0].roads.reverse();
  assert.throws(() => validate(s), /connected/);
  s.routes[0].roads.reverse();
  s.roads[0].lanes = 1.5;
  assert.throws(() => validate(s), /lanes/);
  s.roads[0].lanes = 2;
  s.signals[0].first = ["West in", "North in"];
  assert.throws(() => validate(s), /two nonempty/);
});
