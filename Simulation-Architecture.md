# Simulation architecture

**Version 1.0 · 20 December 2026 · D:/VSSIM**

This document describes the architecture of the browser-based mixed-traffic simulator in this workspace. It is an engineering description of code that exists, not a claim about PTV Vissim's internal architecture. The evidence classes from [VISSIM-Technical-Report.md](VISSIM-Technical-Report.md) apply: **O** observed here, **D** documented by PTV, **L** literature, **I** inferred.

## 1. Design goals

1. **Continuous space, not cosmetic heterogeneity.** Vehicles have physical length and width, a continuous lateral offset and a heading. Lane markings are a display and comparison option, not the only coordinate.
2. **Heterogeneous fleet.** Nine classes with editable dimensions, desired speeds, acceleration, braking, reaction, gaps, agility, acceptance and driver variation.
3. **Deterministic experiments.** Fixed 0.1 s steps and seeded per-route streams. The same scenario and seed reproduce the same run.
4. **Fair comparison.** Lane-bound and continuous modes share geometry, demand, composition, fleet, dimensions, signals, duration, seed and arrival schedule. Only lateral freedom differs.
5. **Explicit safety.** Every proposed pose is tested against nearby bodies and obstacles; the engine never intentionally overlaps vehicles. A guard fallback records the rare case where no candidate is safe.
6. **No install, no build.** Classic scripts load from `index.html` and run in a browser from `file://`.
7. **Inspectable outputs.** Metrics, class tables, histograms, chart, CSV and JSON are generated locally.

Non-goals: exact Vissim equivalence, field calibration, pedestrians, public transport, roundabouts, actuated signals, 3D rendering and multi-user server execution.

## 2. Module map

```mermaid
flowchart TB
  subgraph Browser
    H[index.html] --> E[engine.js]
    H --> M[mixed.js]
    H --> V[view.js]
    H --> A[app.js]
    V --> A
    A --> M
    M --> E
  end
  subgraph Core
    E --> EV[Traffic.validate]
    E --> ES[Traffic.Simulation]
    M --> MN[Mixed.normalize]
    M --> MM[Mixed.Model]
    MM --> G[geometry / joinPose / pose]
    MM --> GO[gapOptions]
    MM --> OV[box / overlap]
    MM --> GR[Grid]
  end
  subgraph UI
    A --> S[Scenario state and editors]
    A --> R[Run loop and metrics panel]
    A --> C[Chart and CSV/JSON]
    V --> D[Canvas renderer]
    V --> I[Inspectors]
    V --> CP[Comparison table]
  end
```

| File | Responsibility | Loaded as |
|---|---|---|
| `engine.js` | Base validation, fixed-step `Simulation`, lane movement, signal aspect, base metrics | Classic script, first |
| `mixed.js` | Continuous `Model`, geometry, fleet, demand, lateral/junction logic, obstacles, analytics | Classic script, second |
| `view.js` | Canvas network, vehicle/obstacle footprints, inspectors, class table, comparison | Classic script, third |
| `app.js` | State, editing, run controls, metrics, chart, storage, import/export, examples | Classic script, fourth |
| `index.html` | Workbench markup and DOM ids | Entry point |
| `style.css` | Layout, panels, tables, chart, responsive rules | Stylesheet |
| `engine.test.js` | Original six lane-engine regression tests | Node test |
| `mixed.test.js` | Nineteen mixed-engine behavioural/regression tests | Node test |

`engine.js` is intentionally untouched. `mixed.js` extends `Traffic.Simulation` but overrides the step, spawn and movement logic. The base class supplies scenario validation, road/node maps, signal timing, stream seeds, counters, history and basic metrics. **[O]**

## 3. Data model

### 3.1 Scenario

```text
Scenario {
  version: 1,
  name: string,
  seed: uint32,
  duration: 1..7200 s,
  mode: "mixed" | "lane",
  nodes: [{ id, x, y }],
  roads: [{ id, from, to, width, endWidth, lanes, speed, marks, bend, median, priority }],
  routes: [{ id, roads: [roadId], rate, truck?, until?, mix: [9 percentages] }],
  signals: [{ node, first: [roadId], greenA, greenB, amber, offset }],
  fleet: [9 vehicle classes],
  obstacles: [{ road, s, d, length, width }]
}
```

`Traffic.validate` enforces the version-1 core: unique ids, finite coordinates, road length ≥ 15 m, lanes 1–4, speed 5–130 km/h, connected routes, rates 0–6000 veh/h, valid signal groups and times. `Mixed.normalize` adds the mixed fields and enforces:

| Field | Rule | Error |
|---|---|---|
| `mode` | `"mixed"` or `"lane"` | Invalid mode or fleet |
| `fleet` | Exactly 9 classes in default name order | Check class order |
| Fleet length | 1–15 m | Length m out of range |
| Fleet width | 0.4–3.5 m | Width m out of range |
| Desired speed | 3–130 km/h | Speed km/h out of range |
| Acceleration | 0.2–5 m/s² | Acceleration m/s² out of range |
| Comfort braking | 0.5–6 m/s² | Comfort braking m/s² out of range |
| Emergency braking | 2–12 m/s² and ≥ comfort braking | Emergency m/s² out of range / check class order |
| Reaction | 0.2–3 s | Reaction s out of range |
| Stopped gap | 0.2–5 m | Stopped gap m out of range |
| Side gap | 0.05–1 m | Side gap m out of range |
| Agility | 0.1–2 m/s | Lateral limit m/s out of range |
| Merge acceptance | 0.2–5 s | Merge gap s out of range |
| Aggression | 0–1 | Aggressiveness out of range |
| Variation | 0–30% | Variation % out of range |
| Road width | 2–20 m | Check width, median or bend |
| Median | 0–6 m | Check width, median or bend |
| Priority | 0–10 | Check width, median or bend |
| Bend | `abs(bend) ≤ 0.22·chord` | Check width, median or bend |
| Duplicate direction | One road per `from→to` | Duplicate direction. Use one wider carriageway. |
| Route mix | 9 values, each 0–100, sum 100 ± 1e-6 | Composition must total 100% |
| Demand cutoff | 0–7200 s | Invalid demand cutoff |
| Obstacles | ≤ 50; finite; length 0.5–20 m; width 0.2–6 m | Invalid obstacle / dimensions out of range |
| Obstacle fit | On its road, within width limits, no overlap | Obstacle must fit on its road / Obstacles overlap |
| U-turn | Not allowed as a consecutive road pair | Use a separate curved link for U-turns |

`Mixed.example(i)` returns a raw scenario without a fleet; `Mixed.normalize` adds the default fleet. The UI always keeps a normalized scenario. **[O]**

### 3.2 Runtime model

`Mixed.Model` adds:

| Field | Meaning |
|---|---|
| `grid` | 16 m uniform spatial hash of vehicles and obstacles |
| `obstacles` | Validated static footprints |
| `events` | Road-boundary crossings with time, road, destination, vehicle, class, aspect, headway, wait |
| `arrivals` | Seeded `(time, kind, route)` demand records |
| `fallbacks` | Count of guard interventions |
| `congested` | Seconds with at least three stopped vehicles |
| `lastClear` | Last queue clearance time |
| `lastGreen` | Per-road green-to-clear tracking |
| `junctions` | Node → movements, incoming/outgoing roads, occupants |
| `stats` | Per-class entered/exits/travel/wait/delay/speed/lateral accumulators |
| `history` | Metrics snapshots every 10 ticks (1 s) |
| `area`, `km` | Total road area and length |
| `speedSum`, `latSum`, etc. | Running speed/lateral accumulators |

Each vehicle stores its type, route, current road/next road, index, lane (lane mode only), `s`, `d`, speed, acceleration, wait, start time, free-flow estimate, body/sweep rectangles and trail. **[O]**

## 4. Geometry and coordinate system

### 4.1 Road frame

A road has endpoints `a`, `b`, a chord, a signed bend and a start/end width. The centreline is a quadratic-ish lateral displacement `4·bend·t·(1−t)` along the chord normal, with arc length computed by 128 samples. `r.at(s, d)` returns position, heading and local width at arc length `s` and offset `d`.

For a two-way pair, the offset is shifted by `(w + median)/2` so each direction uses its own carriageway. The screen-right normal is used consistently. `limits(r, s, type)` computes the usable half-width:

```text
half = min(w(s − L/2), w(s + L/2))/2
usable = half − vehicleWidth/2 − 0.07 − bendCurvature
bendCurvature = |bend|·L² / max(1, roadLength)²
```

The 0.07 m term is a fixed edge buffer. The curvature term accounts for the extra lateral sweep of a long vehicle on a bend. **[O]**

### 4.2 Connectors

A connector joins the trimmed end of the incoming road to the trimmed start of the outgoing road. Trimming is `min(14 m, 0.37·roadLength)`. The cubic Hermite-like curve uses control offsets `k = 0.39·|B−A|`. The connector length is `from.trim + to.trim`; for a four-way junction with 190 m arms this is 28 m. `pose(v, s, d)` uses the road pose before the trim and the connector pose inside the junction. **[O]**

### 4.3 Oriented boxes and overlap

Every vehicle body is an oriented rectangle represented by centre, heading, half-length, half-width, cosine and sine. The overlap test is a separating-axis test on the two rectangles' local axes:

```text
|Δ·u_a| < a.l + b.l·|u_a·u_b| + b.b·|u_a×u_b|
|Δ·v_a| < a.b + b.b·|u_a·u_b| + b.l·|u_a×u_b|
... and the symmetric pair for b
```

Touching edges do not count as overlap. This test is exact for rectangles in 2D, but it is applied to sampled poses; it is not a continuous-time proof. **[O]**

## 5. Step pipeline

```mermaid
flowchart TD
  A[step] --> B[Clear grid; insert obstacles and vehicles]
  B --> C[For each vehicle in insertion order: advance]
  C --> D[Neighbours within speed-dependent radius]
  D --> E[Local width limits]
  E --> F[Gap options: target, front, lead]
  F --> G[Signal decision if approaching junction]
  G --> H[entryStatus if not committed]
  H --> I[IDM acceleration and trapezoidal distance]
  I --> J[Lateral target and rate-limited step]
  J --> K[Candidate poses: lateral, straight, hold-and-stop]
  K --> L[Swept SAT against neighbours and obstacles]
  L -->|accepted| M[Commit pose; handle crossing/exit]
  L -->|none| N[Guard: speed 0, fallback count]
  M --> O[Rebuild grid; spawn demand]
  N --> O
  O --> P[Increment tick; update road items and queue]
  P --> Q[History every 10 ticks]
```

The update is sequential and in-place. Vehicles are visited in insertion order. This is deterministic for a fixed scenario and seed, but it is not a simultaneous-update scheme; earlier vehicles can claim a gap before later ones. A two-pass frozen update would remove this bias at the cost of extra state and a second collision resolution phase. The current design is documented as a limitation. **[O/I]**

## 6. Demand and admission

Each route becomes a stream with its own LCG random generator seeded from the scenario seed and route index:

```text
state ← (1664525·state + 1013904223) mod 2³²
u ← state / 2³²
```

The stream accumulates credit at `rate·Δt/3600`. When credit reaches 1, it samples a class from the nine-class mix, applies a variation factor to selected parameters, and pushes a pending specification. The spawn step then tries lateral offsets:

- **Lane mode**: one offset per lane centre, in lane order.
- **Mixed mode**: a seeded preference offset plus 17 evenly spaced offsets across the usable width.

An offset is accepted if the vehicle's entry footprint (length + gap, width + 2·side + 0.4) does not overlap a nearby body. If no offset fits, the specification remains pending and the vehicle waits outside the network. This is the backlog. **[O]**

## 7. Longitudinal model

For each vehicle:

```text
line = road.length − road.trim
committed = next && s + length/2 > line
approach = next && line − s < max(28, speed·3.2)
range = limits(road, min(length, s + max(1, speed·1.6)), type)
if approach: range = min(range, limits(next, next.trim, type))
```

`gapOptions` returns a lateral target, the front bumper gap and the leader speed. If the vehicle is approaching a junction and not committed, the signal decision and `entryStatus` can block entry; the front gap is then capped at the distance to the stop line.

The desired speed is

```text
desired = min(road.speed, type.desired, approach ? turnSpeed : 130) / 3.6
turnSpeed = 25 km/h if |turn| > 0.5 rad, 40 if > 0.25, else 130
```

The acceleration is

```text
gap* = type.gap + max(0, speed·reaction + speed·(speed − lead)/(2√(a·b)))
a = clamp(type.a·(1 − (speed/desired)^4 − (gap*/max(0.05, front))²), −emergency, type.a)
speed2 = max(0, speed + a·Δt)
ds = (speed + speed2)·Δt/2
```

If blocked, `ds` is capped at the distance to the stop line. If there is no next road and the vehicle reaches the end, it finishes. Otherwise it proposes a pose and tests it. **[O]**

## 8. Lateral model

`gapOptions` is the core of the continuous lateral behaviour. It:

1. Builds candidates: current `d`, centreline, both edges, and `o.d ± sep + 0.12` for each nearby vehicle.
2. Computes `sep` from widths, side gaps and a 0.2 m steering margin.
3. Rejects candidates that overlap a neighbour's lateral corridor within the stopped gap, or whose lateral sweep crosses a corridor without enough time separation.
4. Scores candidates by forward room minus a lateral-travel penalty (1.5 − aggression) and a small centre bias.
5. Returns the best target, the front gap and the leader speed.

The motion toward the target is rate-limited:

```text
goal = clamp((target − d)·1.6, −agility, agility)
lateral = lat + clamp(goal − lat, −0.18, 0.18)
dd = clamp(lateral·Δt, −|target − d|, |target − d|)
```

The candidate loop tries `[dd, straight, hold-and-stop]`. For each candidate it computes the pose, a yaw limit from the remaining lateral room and the side gap, and a swept box. The swept box is padded by the rotation radius and the displacement between the old and new pose. If any neighbour or obstacle overlaps the swept box, the candidate is rejected. If all candidates fail, the vehicle holds its last safe pose, sets speed to zero and increments the fallback counters. **[O]**

## 9. Junction model

### 9.1 Movement compilation

At each node, all incoming roads are paired with all outgoing roads. Each movement is sampled 25 times. Two movements conflict if any sample pair is within `MOVEMENT_CLEARANCE = 3.2 m`. The closest sample gives the crossing fraction; the last sample inside the radius gives the end fraction. The movement also records whether it is straight, its turn angle, same-origin movements and same-destination movements. **[O]**

### 9.2 Occupancy and release

When a vehicle's front crosses the stop line, it is added to the junction's occupant set with its movement, node, lateral offset and travelled distance. It leaves when its travelled distance exceeds the connector length plus half its length plus 0.25 m. The occupant set is used by `entryStatus` to block conflicting entries. **[O]**

### 9.3 Entry policy

| Check | Rule |
|---|---|
| Exit | If a vehicle is within the outgoing trim plus combined lengths plus gap and laterally close, block `exit` |
| Same movement | If side-by-side and straight, allow; otherwise block `follow` until the leader's rear ≥ gap + 0.3 |
| Same origin | Side-by-side allowed only if no turning path cuts across; otherwise block `origin` until the rear clears the connector (or gap) + 0.3 |
| Same destination | Block `merge` until the rear clears connector + gap + 0.3 |
| Crossing conflict | Block `conflict` until the occupant's rear clears the conflict end fraction + gap + 0.35 |
| Unsignalised priority | Higher road priority wins; equal priority uses distance-to-line; exact tie uses vehicle id; yield if `otherDist/max(other.speed, 2.5) < accept + 0.8` |
| Signal | Red stops; amber uses stopping-distance dilemma; green proceeds |

The policy is deliberately conservative. It prevents most overlap at the cost of capacity in dense, aggressive merging. The guard fallback is the last line of defence. **[O/I]**

## 10. Signals

`Traffic.Simulation.signal(road)` returns `""` if there is no signal, otherwise `"green"`, `"amber"` or `"red"`:

```text
cycle = greenA + greenB + 2·amber + 2
t = (time + offset) mod cycle
start = first.includes(road.id) ? 0 : greenA + amber + 1
green = start ? greenB : greenA
if t < start or t ≥ start + green + amber: red
else if t < start + green: green
else: amber
```

The browser uses one fixed-time signal per node. Group A is the `first` list; group B is all other incoming roads. The all-red intervals are 1 s each. There is no detector actuation, pedestrian phase or corridor coordination. **[O]**

## 11. Collision prevention and safety

Safety is layered:

1. **Gap selection** rejects lateral corridors that overlap a neighbour within the stopped gap or cross a corridor without time separation.
2. **Entry policy** blocks conflicting junction movements.
3. **Swept SAT** rejects a proposed pose if its swept rectangle overlaps a nearby body or obstacle.
4. **Guard fallback** holds the last safe pose and stops if no candidate is accepted.

The tests check zero body overlaps across all ten example runs, zero boundary escapes, zero non-finite states, zero red stop-line violations and a maximum speed ratio of 1.000. They do not prove safety for arbitrary user geometry or for a continuous-time trajectory between samples. **[O/I]**

## 12. Metrics and analytics

`Mixed.Model.metrics()` extends the base metrics with:

| Metric | Definition |
|---|---|
| `volume` | `3600·admitted/time` |
| `demandRate` | `3600·generated/time` |
| `timeMeanSpeed` | Mean of per-tick active speeds over all samples |
| `density` | Active vehicles / network km |
| `occupancy` | 100·sum(vehicle area)/total road area |
| `queueM` | Longest contiguous stopped platoon in metres on any road |
| `queueMean` | Mean of `queueM` over roads with a queue |
| `clearance` | Time from last green with a stopped vehicle to the road clearing |
| `congestion` | Seconds with at least three stopped vehicles |
| `space` | Mean bumper-to-bumper spacing for same-direction pairs |
| `ttc` | Minimum `gap/closing speed` proxy |
| `temporal` | Mean temporal headway at road exits |
| `crossings` | Junction connector crossings (`events − completed`) |
| `guards` | Guard fallbacks |
| `lateralMean`, `lateralSd` | Mean and standard deviation of lateral offset |
| `speedBin0..4` | 10 km/h speed bands, last ≥ 40 km/h |
| `lateralBin0..4` | Left-to-right width fifths |
| `classes` | Per-class entered, exits, active, stopped, mean speed, travel, wait, delay, lateral |

The base metrics are `time`, `demand`, `admitted`, `active`, `completed`, `pending`, `queue`, `maxQueue`, `speed`, `travel`, `waiting`, `delay`, `throughput`. **[O]**

## 13. Determinism and reproducibility

Determinism comes from:

- fixed `Δt = 0.1 s`;
- per-route LCG streams seeded from the scenario seed;
- deterministic insertion order and vehicle IDs;
- no wall-clock time in the physics;
- no floating-point randomness outside the seeded streams.

The UI run speed affects how many ticks are executed per animation frame, not the physics. Pause/resume preserves the tick and clock debt; reset rebuilds the model. The comparison runs both modes from the same captured scenario with the same seed. **[O]**

## 14. UI and rendering

`app.js` owns the scenario, selection, camera, run state and chart. `view.js` owns the network drawing, inspectors and comparison table. The canvas uses a world-to-screen transform; `screen()` and `world()` are inverses. The renderer draws roads as filled shapes, lane markings when enabled, signal bars at stop lines, nodes, obstacles and vehicle footprints. Layers toggle heat, area labels, junction zones, trails, heading, gap boxes and speed colour. **[O]**

The run loop uses `requestAnimationFrame`; at most 40 steps are executed per frame, with a speed selector from 0.5× to 20×. The metrics panel updates at most every frame, while the class table and chart update at most every 250 ms or immediately when the run finishes. The chart plots active vehicles and stopped queue against time. **[O]**

## 15. Comparison mode

`view.js` captures a structured clone of the scenario, then runs `new Mixed.Model({...captured, mode: "lane"})` and `new Mixed.Model({...captured, mode: "mixed"})` in 100-tick chunks. Both models share geometry, demand, composition, fleet, dimensions, signals, seed and duration. The only difference is `mode`. The table reports 17 metrics and a difference column; the summary reports exits, pending, peak stopped and mean delay. **[O]**

```mermaid
sequenceDiagram
  participant U as User
  participant A as app.js
  participant V as view.js
  participant L as Lane Model
  participant M as Mixed Model
  U->>A: Compare both modes
  A->>V: compare()
  V->>V: structuredClone(scenario)
  V->>L: new Model({...scenario, mode:"lane"})
  V->>L: step() in 100-tick chunks
  L-->>V: metrics + history
  V->>M: new Model({...scenario, mode:"mixed"})
  V->>M: step() in 100-tick chunks
  M-->>V: metrics + history
  V-->>U: 17-row table + summary
```

## 16. Performance

The grid cell size is 16 m. Neighbour radius is `max(30, 4·speed + 16)`, so the candidate set grows with speed. The lateral candidate set is bounded by the number of nearby vehicles plus 21 base offsets. The swept test is O(neighbours) per candidate, with at most three candidates per vehicle per tick. The engine is single-threaded.

A density stress test at doubled demand reached 104 active vehicles at 140.7 s, processed 459 ticks/s and completed 150 s in about 3.3 s. This is adequate for interactive use on the test machine. A worker or a two-pass update would be the next step for larger networks. **[O]**

## 17. Testing

`mixed.test.js` uses a trace helper that runs a model to completion and records collisions, boundary violations, non-finite states, red stop-line violations, speed overshoot, lane deviation, distinct offsets, overtakes, queue peaks and class stats. The 19 tests cover:

- fleet/normalize/legacy exports;
- invalid scenario, obstacle and U-turn rejection;
- determinism and seed sensitivity;
- heterogeneous generation and composition;
- dimensions and continuous lateral offsets;
- side-by-side movement and lane tracking;
- `gapOptions` and motorcycle filtering;
- obstacle avoidance and capacity;
- zero body overlap, boundary and non-finite states across all examples;
- conservation and class/crossing identities;
- signal compliance, cycle timing and amber dilemma;
- junction structure and concurrent movements;
- queue formation and dissipation;
- `entryStatus` cases and unsignalised priority;
- import/export round trip and tampering;
- analytics identities and histograms;
- lane-vs-mixed comparison;
- density performance.

The original six tests in `engine.test.js` remain untouched. The browser smoke test adds 45 UI checks. **[O]**

## 18. Extension points

| Need | Extension |
|---|---|
| More complex junctions | Lane-specific connectors and a general conflict-area graph |
| Roundabouts | Circulating links plus entry yield rules |
| Actuated signals | Detector calls, min/max green, gap-out |
| Pedestrians | Separate agent model and crossing conflicts |
| Public transport | Stops, dwell, schedules and boarding |
| Time-varying demand | Interval rates and route weights |
| Calibration | Parameter import/export, objective functions, batch runs |
| Performance | Worker, typed arrays, two-pass update |
| Replication | Seed lists and confidence intervals |
| 3D | Separate renderer with elevation and camera |

## 19. Limitations

1. Sequential in-place updates can bias conflict resolution.
2. The junction model is node-based and movement-level, not a general conflict-area solver.
3. Lane mode pins vehicles to lane centres; it is a comparison fixture, not a full lane-change model.
4. Demand is rate-proportional, not Poisson; no time intervals beyond a cutoff.
5. No pedestrians, public transport, parking, roundabouts or actuated signals.
6. No field calibration or validation.
7. The guard fallback is a safety intervention, not a formal proof.
8. The UI and engine run on the main thread.
9. The comparison uses one seed and no confidence interval.
10. The browser does not read or write Vissim files.

## 20. References

See [VISSIM-Technical-Report.md](VISSIM-Technical-Report.md) for the full reference list and evidence classification. The IDM and MOBIL descriptions are at https://traffic-simulation.de/info/info_IDM.html and https://traffic-simulation.de/info/info_MOBIL.html. The Indian calibration and filtering literature is reviewed in [Indian-Traffic-Research.md](Indian-Traffic-Research.md).
