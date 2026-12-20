# Implementation report

**Version 1.0 · 20 December 2026 · D:/VSSIM**

This report records what was implemented, how it was verified, what changed, and what remains unproven. It is an engineering record, not a marketing summary. The browser simulator is an independent model for heterogeneous, non-lane-based traffic; it is not PTV Vissim and does not reproduce Vissim's numerical results.

## 1. Executive summary

Starting from a partially written continuous-space engine and a lane-based browser prototype, this work delivered:

- a completed `mixed.js` engine with nine vehicle classes, continuous lateral movement, filtering, gap acceptance, swept collision checks, movement-level junction conflicts, fixed-time signals, unsignalised priority, obstacles, deterministic demand and analytics;
- a rewritten browser workbench (`index.html`, `app.js`, `view.js`, `style.css`) that loads the mixed engine and offers five examples, a mode switch, editors, live metrics, a chart, CSV/JSON export and a lane-vs-mixed comparison;
- a 19-test mixed-engine suite in addition to the original six lane-engine tests, all passing;
- a 45-check headless Chrome smoke test, all passing with zero console errors;
- this report, a technical report, an Indian traffic research review, an architecture document, a calibration/validation protocol, a feature matrix, a README and an updated progress log.

The original `engine.js` and its six tests were left untouched as the legacy lane engine and regression fixture. No new dependencies were added. The app runs from `file://` with no build step.

## 2. Starting point and preservation

The workspace already contained:

- `engine.js` — a working lane-based engine with validation, fixed 0.1 s steps, two vehicle classes, periodic demand, a whole-junction reservation and two-group signals;
- `engine.test.js` — six passing tests;
- `mixed.js` — a partial continuous-space engine that had never been loaded by the browser or covered by tests;
- `view.js` — a partial renderer/forms file that referenced globals and DOM nodes not present in the app;
- `index.html`, `app.js`, `style.css` — the old lane-based UI;
- REA evidence and reports under `REA-evidence/`, `REA-VISSIM-Reverse-Engineering.md`, `REA-Reverse-Engineering-Report.md`, `Assessment.md` and `REA-inventory.txt`;
- partial `VISSIM-Technical-Report.md`, `Indian-Traffic-Research.md`, `Simulation-Architecture.md` and `Feature-matrix.md`.

The REA inventory was not regenerated. The old prototype copy under `REA-evidence/inputs/prototype/` was preserved. `engine.js` and `engine.test.js` were not modified.

## 3. Engine implementation (`mixed.js`)

### 3.1 Validation and normalization

`Mixed.normalize` extends the version-1 validator with:

- mode `"mixed"` or `"lane"`;
- a nine-class fleet in a fixed name order, with 13 bounded parameters per class;
- road width, end width, median, priority, markings and bend limits;
- route composition that sums to 100%;
- optional demand cutoff;
- up to 50 obstacles with finite positions, dimensions and on-road fit;
- rejection of duplicate directions and U-turns.

The error messages are stable and are asserted by the tests and the UI smoke test. Examples: `Composition must total 100%`, `Width m out of range`, `Obstacle must fit on its road`, `Duplicate direction. Use one wider carriageway.`, `Use a separate curved link for U-turns`.

### 3.2 Geometry

- Directed road centrelines with start/end width and a signed bend offset.
- 128-sample arc-length table; `r.at(s, d)` returns position, heading and local width.
- Two-way roads are offset by `(width + median)/2`; the opposite direction uses the other carriageway.
- Connectors are cubic Hermite-like curves between trimmed road ends.
- Movement metadata: 25 samples, turn angle, straight flag, conflict map, same-origin and same-destination sets.
- `MOVEMENT_CLEARANCE = 3.2 m` for conflict-zone detection.

### 3.3 Fleet and demand

- Nine classes: bicycle, motorcycle, auto-rickshaw, hatchback, sedan, SUV, LCV, bus, truck.
- Each class has length, width, desired speed, acceleration, comfort/emergency braking, reaction, stopped gap, side gap, lateral agility, merge acceptance, aggressiveness and variation.
- Per-route LCG streams seeded from the scenario seed and route index.
- Credit-based demand generation; class sampling; seeded variation of selected parameters.
- Footprint admission across lane centres (lane mode) or up to 21 candidate offsets (mixed mode).
- Pending backlog when admission fails; conservation holds.

### 3.4 Longitudinal and lateral motion

- IDM-style acceleration with desired-speed and turn-speed limits.
- Kinematic gap term with reaction time.
- Trapezoidal distance integration.
- Lateral target from `gapOptions`: current offset, centre, edges and positions beside nearby vehicles.
- Lateral clearance `(w1+w2)/2 + max(side1, side2) + 0.2` plus a 0.12 m candidate offset; the speed term in `clearance()` is zero in this path because the class is passed without `speed`.
- Rate-limited lateral speed and acceleration.
- Candidate loop: lateral step, straight step, hold-and-stop.
- Swept oriented separating-axis test against nearby bodies and obstacles.
- Guard fallback: hold the last safe pose, set speed to zero, increment counters.

### 3.5 Junction logic

- One movement table per node: all incoming→outgoing road pairs.
- Conflict zones from sampled connector distance.
- Occupant set with movement, node, lateral offset and travelled distance.
- Entry checks: exit storage, same movement, same origin (with turning-cut rule), same destination (merge), crossing conflict, unsignalised priority/gap acceptance.
- Release thresholds use the occupant's rear and the conflict end fraction, plus the class gap and a small margin.
- Signal decision: red stop, amber stopping-distance dilemma, green proceed.
- Commit when the front crosses the stop line; leave when the rear clears the connector.

### 3.6 Signals

- One fixed-time signal per node, two groups (`first` vs remaining incoming roads).
- Cycle `greenA + greenB + 2·amber + 2`.
- One second of all-red after each amber.
- Offset modulo cycle.
- No actuation, pedestrian phase or corridor coordination.

### 3.7 Obstacles

- Validated static footprints on a road.
- On-road fit and non-overlap checks.
- Included in the spatial grid and swept collision tests.
- Vehicles pass on either side in continuous mode; lane mode queues behind a blocked lane.

### 3.8 Metrics

The model reports base metrics plus `volume`, `demandRate`, `timeMeanSpeed`, `density`, `occupancy`, `queueM`, `queueMean`, `clearance`, `congestion`, `space`, `ttc`, `temporal`, `crossings`, `exits`, `guards`, `lateralMean`, `lateralSd`, five speed bins, five lateral bins and nine class rows. The exact field names are asserted by the tests and consumed by the UI. There are no `done`, `arrived`, `latSd`, `maxQ` or `maxQm` fields; the correct names are `completed`, `admitted`, `lateralSd`, `maxQueue` and `queueM`.

## 4. UI implementation

### 4.1 Layout and loading

`index.html` loads `engine.js`, `mixed.js`, `view.js` and `app.js` as classic scripts with `defer`, in that order. `style.css` provides the three-column workspace, panels, tables, chart and responsive rules. No module server, bundler or npm package is required.

### 4.2 Scenario library

- Five examples: Mixed urban road, Signalised crossing, Peak hour, Roadside works, Mode comparison.
- Load button, demo button and blank scenario.
- Fit-to-network on load.
- The example selector is synchronised with the scenario name.

### 4.3 Editors

| Editor | Capabilities |
|---|---|
| Road | Width, end width, speed, lanes, median, priority, bend, markings; delete |
| Junction | X/Y coordinates; fixed-time signal form when ≥ 2 incoming roads; delete |
| Route | Name, ordered roads, demand, optional cutoff, nine-class composition with live total, reset to default, delete |
| Fleet class | 13 dimension/behaviour fields; class selector |
| Obstacle | Along-road position, lateral offset, length, width; add at mid-road; remove |
| Vehicle | Live class, route, status, speed, `s`, offset, lane, wait, guards |
| Scenario | Name, seed, duration |
| Draw road | Two clicks, snap to existing node, 15 m minimum, default 7 m/two lanes/50 km/h |

All edits go through `change()`, which clones the scenario, applies the transform, normalizes and rebuilds the model. Editing while running is blocked with `Pause or stop the run before editing.` Invalid input is caught and shown in the status line.

### 4.4 Run controls and metrics

- Run/Pause/Resume, Stop, Reset.
- Speed selector 0.5×–20×.
- Progress and clock.
- 28 live metrics, including demand, admitted, pending, active, completed, queue, peak queue, speeds, travel, waiting, delay, throughput, volume, density, occupancy, queue metres, congestion, clearance, lateral mean/SD, spacing, temporal headway, TTC, crossings and guards.
- Class performance table (entered, exits, active, speed, delay) and speed/lateral histograms.
- Canvas layers: heat, area, zones, trails, heading, gaps, speed colour.
- Run chart: active vehicles and stopped queue against time.
- CSV export with scalar metrics only (no class array).
- JSON scenario export/import with normalization and a 2 MB limit.
- localStorage save/load.
- Comparison table with 17 metrics and a difference column.

### 4.5 Comparison

`compare()` captures a structured clone of the scenario and runs two models: `mode: "lane"` and `mode: "mixed"`. Both share geometry, demand, composition, fleet, dimensions, signals, seed and duration. The runs are chunked in 100-tick slices to keep the UI responsive. The table reports completed trips, entered, waiting, peak stopped vehicles, peak queue metres, mean delay, travel time, stopped time, active speed, time-mean speed, exit rate, entry volume, spacing, TTC, lateral SD, junction crossings and guard fallbacks. The summary reports exits, pending, peak stopped and mean delay.

## 5. Test suite

### 5.1 Original tests

`engine.test.js` contains the original six lane-engine tests. They were not modified and still pass:

```text
node --test engine.test.js
tests 6, pass 6, fail 0
```

### 5.2 Mixed tests

`mixed.test.js` adds 19 tests. Helpers include `trace()`, `exampleRun()`, `spin()`, `peakQueueM()`, `filteringScenario()` and `mergeTScenario()`. Coverage:

1. Fleet/normalize/legacy exports.
2. Invalid scenarios, obstacles and U-turns.
3. Determinism and seed sensitivity.
4. Heterogeneous generation, composition and dimensions.
5. Continuous lateral offsets, side-by-side movement and lane tracking.
6. `gapOptions` target selection and rejection.
7. Motorcycle filtering.
8. Obstacle avoidance and capacity.
9. Zero body overlap, boundary escape, non-finite state and speed overshoot across all 10 example runs.
10. Conservation, class accounting and crossing identities.
11. Signal compliance, 57 s cycle and amber dilemma.
12. Signalised junction structure and concurrent movements.
13. Queue formation and dissipation.
14. `entryStatus` follow/origin/merge/conflict/exit/yield cases.
15. Unsignalised priority T-junction.
16. Import/export round trip and tampering.
17. Analytics identities and histograms.
18. Lane-vs-mixed comparison.
19. Density performance.

Full suite:

```text
node --test engine.test.js mixed.test.js
tests 25, pass 25, fail 0, skipped 0, duration ≈ 37.6 s (latest run)
Node v24.20.0, Windows
```

### 5.3 Browser smoke test

A headless Chrome/CDP script (Node built-ins only, no npm dependencies) exercises the real page. It checks:

- initial layout, title, 9 fleet buttons, 5 examples, 7 layers, 28 metrics, canvas/chart sizes, 9 class rows and 9 legend items, no horizontal overflow;
- run at 5×, pause/resume, run at 20× to completion: 240 s, 194 completed, 29 active, 223 admitted;
- painted canvas pixels, final class table and chart label;
- CSV download without the `classes` array and with `lateralSd`;
- comparison table (17 rows × 4 columns), lane 167 vs mixed 194 completed, summary text;
- example 2 with 8 roads, 16 movements and 5 junctions;
- lane-mode run: 129 completed, 37 active;
- fleet, route, road, obstacle, signal and vehicle inspectors;
- composition validation, road detail, signal timing, vehicle detail;
- draw-road tool;
- save/load, JSON export/import, comparison reset;
- blank-scenario refusal, editing guard, invalid fleet width, reset;
- zero uncaught exceptions and console errors.

Result: **45 pass, 0 fail**. The script is in `C:\Users\ADMIN\AppData\Local\Temp\opencode\smoke_browser.cjs` and is not part of the app; it can be rerun with Node 24+ and Chrome installed.

## 6. Verified results

All ten example runs, 240 s, identical inputs except lateral mode:

| # | Scenario | Mode | Completed | Active | Admitted | Pending | Mean delay s | Peak stopped | Peak queue m | Lateral SD m | Distinct offsets | Guards | Overtake samples |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | Mixed urban road | mixed | 194 | 29 | 223 | 0 | 5.67 | 2 | 12.00 | 1.65 | 122 | 0 | 1,072 |
| 0 | Mixed urban road | lane | 167 | 56 | 223 | 0 | 17.30 | 2 | 12.00 | 1.30 | 2 | 0 | 0 |
| 1 | Signalised crossing | mixed | 131 | 35 | 166 | 0 | 16.49 | 13 | 15.79 | 1.70 | 122 | 0 | 775 |
| 1 | Signalised crossing | lane | 129 | 37 | 166 | 0 | 24.97 | 17 | 32.97 | 0.88 | 2 | 6 | 0 |
| 2 | Peak hour | mixed | 197 | 16 | 213 | 0 | 14.19 | 4 | 12.00 | 1.34 | 97 | 0 | 3,996 |
| 2 | Peak hour | lane | 158 | 55 | 213 | 0 | 24.01 | 7 | 24.57 | 1.30 | 16 | 0 | 0 |
| 3 | Roadside works | mixed | 82 | 38 | 120 | 0 | 21.11 | 13 | 42.40 | 1.59 | 122 | 0 | 1,061 |
| 3 | Roadside works | lane | 42 | 71 | 113 | 7 | 7.78 (42 completions) | 53 | 161.35 | 1.29 | 11 | 0 | 0 |
| 4 | Mode comparison | mixed | 196 | 47 | 243 | 17 | 15.59 | 4 | 12.08 | 1.85 | 127 | 3 | 6,051 |
| 4 | Mode comparison | lane | 147 | 50 | 197 | 63 | 27.83 | 2 | 12.05 | 1.75 | 2 | 0 | 0 |

All runs: collisions 0, boundary violations 0, non-finite states 0, red stop-line violations 0, `maxSpeedRatio = 1.000`. The signalised example has 143 mixed / 138 lane junction crossings, 274 / 267 events, 2,182 concurrent-movement ticks and 8 distinct movements. Events by aspect in mixed mode: green 128, amber 8, red 7, null 131; the “red” entries are legal earlier entries whose record boundary fell after the phase changed. Red-light compliance is checked at the stop line on every tick.

### 6.1 Filtering and priority probes

- Filtering corridor (180 s, 380 m × 7 m): mixed 47 completed / 13 active, delay 4.17 s, lateral SD 1.76, 1,503 overtake pair-ticks, 36 motorcycle exits; lane 47 / 13, delay 6.68 s, lateral SD 1.43, 0 overtakes.
- Unsignalised T-junction (180 s): priority 5 vs 0 mixed, main wait 0.60 s, side wait 27.49 s, peak queue 14.6 m, 51 completed mixed vs 42 lane; equal priority mixed waits 23.34 s main and 24.01 s side.
- Density stress (doubled rates, 150 s): peak active 104 at 140.7 s, 459 ticks/s, 179 completed, 97 active, admitted 276, pending 3, 5 guards.

These are synthetic probes, not field data.

## 7. Bugs found and fixed

| Issue | Symptom | Fix |
|---|---|---|
| Stale inspector detail | Road/vehicle detail lines were empty until the next animation frame | `renderInterface()` now calls `updateMetrics()` after building the panel |
| Stale final analytics | The chart and class table could lag one heavy-update interval at the end of a run | Completion forces a heavy update (`heavy = {sim:null,...}`) before the final paint |
| Smoke-test regex | `SyntaxError: Invalid regular expression flags` | Corrected `/km\\/h/` to `/km\/h/` |
| Smoke-test CDP target | `Target position can only be set for new windows` | Create the target without width/height; set device metrics separately |
| Smoke-test route expectation | Expected total 101% but the edited mix totalled 153% | Corrected the check to the actual arithmetic |
| Smoke-test road control count | Counted only `input` elements, excluding the marks `select` | Count `input, select` |
| Smoke-test vehicle probe | At 5× for 600 ms, example 2 had no arrivals yet | Run at 20× for 900 ms and always pause before resolving |
| Smoke-test export name | Checked the name after mutating it to “Imported example” | Capture the exported name before mutation |

No engine behaviour was changed to satisfy a test. The two UI fixes are real synchronisation improvements.

## 8. Performance

| Test | Result |
|---|---|
| Full Node suite | ≈ 37.6 s on Node 24.20.0 (latest run) |
| Density stress | 150 s simulated, 459 ticks/s, ≈ 3.3 s wall time |
| Peak active in stress | 104 vehicles |
| Browser run at 20× | 240 s simulated in under 20 s wall time in headless Chrome |
| Comparison | Two 240 s runs in 100-tick chunks; UI remains responsive |

The engine is single-threaded. The grid cell size is 16 m; neighbour radius grows with speed. A worker or typed-array snapshot would be the next step for larger networks.

## 9. Design decisions and trade-offs

| Decision | Reason | Trade-off |
|---|---|---|
| Continuous lateral offsets | Represent filtering and mixed traffic without lane changes | More candidate search and collision checks |
| IDM-style following | Transparent, testable, few parameters | Not Wiedemann; no psychophysical thresholds |
| Movement-level junction table | Capture conflicts and priority without a general graph | Limited to node-based junctions; no roundabouts |
| Sequential in-place update | Simple and deterministic | First-mover bias at conflicts |
| Swept SAT + guard | Strong safety check without a physics engine | Conservative; can stop a vehicle and reduce capacity |
| Lane mode as a fixture | Fair comparison on identical inputs | Not a full lane-change model |
| Classic scripts | No install/build; works from `file://` | Global namespace and load-order coupling |
| Single seed comparison | Fast interactive diagnostic | No confidence interval or replication |
| Static obstacles only | Simple, testable | No buses, pedestrians or dynamic curbside activity |

## 10. Limitations and non-claims

- No running Vissim desktop instance was available; no numerical comparison was performed.
- REA static analysis was blocked by Windows Application Control; no semantic graph was produced.
- The model is not calibrated or validated against field data.
- The junction model is not a general conflict-area solver.
- Lane mode is a comparison fixture, not a full lane-change model.
- Demand is rate-proportional, not Poisson; time variation is limited to a cutoff.
- No pedestrians, public transport, parking, roundabouts or actuated signals.
- The guard fallback is not a formal proof of safety.
- The browser UI and engine share the main thread.
- The comparison uses one seed.
- The browser does not read or write Vissim files.

## 11. Reproduction

### 11.1 Run the app

Open `D:/VSSIM/index.html` in a modern browser. No server or install is required. The default example loads in continuous mode. Press Run, or use the example selector.

### 11.2 Run the tests

```powershell
cd D:\VSSIM
node --test engine.test.js mixed.test.js
```

Expected: 25 tests, 25 pass, 0 fail. Node 24+ is recommended.

### 11.3 Run the browser smoke test

```powershell
node "$env:TEMP\opencode\smoke_browser.cjs"
```

Requirements: Chrome at `C:\Program Files\Google\Chrome\Application\chrome.exe`, Node 24+ with global `WebSocket` and `fetch`. The script uses a temporary Chrome profile and cleans it up.

### 11.4 Check syntax

```powershell
node --check engine.js
node --check mixed.js
node --check view.js
node --check app.js
node --check mixed.test.js
```

## 12. File inventory

| File | Status | Role |
|---|---|---|
| `engine.js` | Unchanged | Legacy lane engine and base class |
| `engine.test.js` | Unchanged | Original six tests |
| `mixed.js` | Completed | Continuous-space engine |
| `mixed.test.js` | New | 19-test mixed suite |
| `index.html` | Rewritten | Workbench markup |
| `app.js` | Rewritten | Mixed-model controller |
| `view.js` | Completed | Renderer, inspectors, comparison |
| `style.css` | Extended | Layout and responsive styles |
| `VISSIM-Technical-Report.md` | Rewritten | Comprehensive technical report |
| `Indian-Traffic-Research.md` | Rewritten | Indian traffic evidence and requirements |
| `Simulation-Architecture.md` | Rewritten | Architecture and algorithms |
| `Feature-matrix.md` | Rewritten | REA + prototype + current browser |
| `Calibration-and-Validation.md` | New | Calibration/validation protocol |
| `Implementation-Report.md` | New | This report |
| `README.md` | New | User and developer entry point |
| `PROGRESS.md` | Updated | Continuous progress log |
| `Assessment.md`, `REA-*.md`, `REA-evidence/`, `REA-inventory.txt` | Preserved | Prior REA work and evidence |

## 13. Next steps

1. Obtain an authorized Vissim desktop session and a redistributable exercise network; run paired scenarios and compare documented outputs.
2. Collect a field dataset (geometry, signals, classified counts, trajectories, travel times, queues) and perform the staged calibration in [Calibration-and-Validation.md](Calibration-and-Validation.md).
3. Add lane-specific connectors, roundabouts and a general conflict-area graph.
4. Add a two-pass frozen update to remove first-mover bias.
5. Add seed replication and confidence intervals to the comparison.
6. Add time-varying demand and route decisions.
7. Add pedestrians, public transport and dynamic curbside activity.
8. Move the engine to a worker for larger networks.

## 14. References

See [VISSIM-Technical-Report.md](VISSIM-Technical-Report.md) for the full public reference list, [Indian-Traffic-Research.md](Indian-Traffic-Research.md) for Indian evidence, [Calibration-and-Validation.md](Calibration-and-Validation.md) for calibration methods, and [REA-VISSIM-Reverse-Engineering.md](REA-VISSIM-Reverse-Engineering.md) for the REA evidence boundary.
