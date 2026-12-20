# Project progress

Last updated: 2026-12-20 (final — engine, tests, browser workbench, smoke test and documentation complete)

## Phase 1 audit — recovered state

| Item | State on takeover | Evidence |
|---|---|---|
| `engine.js` lane-based core | Complete, 6 tests passing | `node --test engine.test.js` → 6 pass |
| `app.js` lane-based UI | Complete for the old two-class model | Loaded by `index.html` |
| `index.html` / `style.css` | Working three-column workspace | No reference to `mixed.js` or `view.js` |
| `mixed.js` continuous-space engine | Written but never executed, tested or connected | `node --check` passes; manual probe runs |
| `view.js` mixed-model renderer/forms | Partial, not loaded by `index.html` | References undefined globals and missing DOM nodes |
| `VISSIM-Technical-Report.md` | Partial (56 lines) | Missing required sections |
| `Indian-Traffic-Research.md` | Useful initial review | Needs expansion and calibration detail |
| `REA-VISSIM-Reverse-Engineering.md` | Complete for the REA evidence obtained | Preserve |
| `Simulation-Architecture.md` | Partial (22 lines) | Describes the intended mixed core |
| `Feature-matrix.md` | Original REA matrix, browser column describes old prototype | Needs current implementation column |
| `Calibration-and-Validation.md` | Missing | — |
| `Implementation-Report.md` | Missing | — |
| `README.md` | Missing | — |
| `PROGRESS.md` | Missing | This file |
| REA evidence | Preserved under `REA-evidence/` | Do not regenerate inventory |

### What Codex had completed

- Initial codebase assessment, 51-feature comparison matrix and 9,432-file REA inventory.
- Lane-based browser prototype (`engine.js`, `app.js`, `index.html`, `style.css`) and six passing tests.
- REA 6.10.1 CLI execution, product/FAQ/tutorial captures, raw evidence and reproducible scripts.
- Initial Indian heterogeneous traffic research and continuous-space design notes.
- Start of `mixed.js` (vehicle fleet, geometry, lateral gap scoring, swept-footprint guards) and `view.js` (mixed-model rendering and forms).

### What was incomplete

- `mixed.js` was never loaded by the browser, never covered by tests and contained a whole-junction exclusive reservation that limited signalised capacity to roughly one vehicle per connector traversal.
- `view.js` depended on DOM elements and globals that did not exist in `index.html`/`app.js`.
- No lane-versus-non-lane comparison UI, no scenario library, no composition editor, no obstacles editor, no mixed-model metrics UI.
- No calibration/validation report, implementation report, README or progress log.
- The technical report was a short reference note, not the required comprehensive report.

### Baseline test run before changes

```
node --test engine.test.js
tests 6, pass 6, fail 0, duration 725.8 ms
```

## Phase 2 — implementation checklist

- [x] Audit workspace, run original tests, inspect syntax and modified files.
- [x] Replace whole-junction reservation with conflict-area/movement reservations (`buildJunctions`, 25-sample connectors, `MOVEMENT_CLEARANCE = 3.2 m`, `entryStatus`).
- [x] Add signal amber decision, unsignalised gap acceptance and first-come priority (`signalDecision`, amber stopping-distance dilemma, road `priority`, FCFS distance-to-line tie-break, `otherDist / max(other.speed, 2.5) < accept + 0.8` yield rule).
- [x] Harden lateral gap scoring, obstacle avoidance and swept collision checks (`gapOptions` candidate offsets with closing-speed veto, obstacle footprints, swept separating-axis body test, third "hold & stop" candidate increments guard counters).
- [x] Add mixed-model metrics (time-mean speed, queue metres, occupancy, lateral spread, class performance, TTC, spacing, temporal headway, crossing counts).
- [x] Add `mixed.test.js` covering continuous lateral movement, filtering, collisions, boundaries, signals, queues, determinism, conservation, comparison and performance (19 tests; original 6 preserved untouched).
- [x] Integrate `mixed.js` into the application UI (scenario library, mode switch, composition, obstacles, comparison, chart).
- [x] Browser smoke test in headless Chrome (45 checks, 0 failures).
- [x] Complete `VISSIM-Technical-Report.md`.
- [x] Expand `Indian-Traffic-Research.md` and `Simulation-Architecture.md`.
- [x] Update `Feature-matrix.md`.
- [x] Write `Calibration-and-Validation.md`, `Implementation-Report.md`, `README.md`.
- [x] Final full test run, smoke test and progress update.

## Engine milestone (complete)

`mixed.js` is now a working continuous-space microscopic engine extending the untouched lane engine `Traffic.Simulation`:

- **Nine vehicle classes** (`Bicycle`, `Motorcycle`, `Auto-rickshaw`, `Hatchback`, `Sedan`, `SUV`, `LCV`, `Bus`, `Truck`) with editable length, width, desired speed, acceleration, comfort/emergency braking, reaction time, stopped gap, side gap, lateral agility, merge acceptance, aggressiveness and driver variation. Fleet edits flow into footprints, boundary limits and behaviour.
- **Continuous longitudinal and lateral motion**: IDM-style acceleration with desired-speed and turn-speed limits; lateral target from `gapOptions`, rate-limited lateral speed and lateral acceleration; candidate loop `[lateral step, straight, hold & stop]` with swept separating-axis body tests against nearby vehicles and obstacles. Road boundaries are enforced from the local carriageway width, vehicle width and bend curvature (`limits`).
- **Gap acceptance / filtering**: slower leaders are passed on the left or right at a lateral separation column when longitudinal and closing-speed headways are safe; occupied target columns are rejected; lane mode pins vehicles to lane centres.
- **Junctions**: per-node movement table (16 movements for the four-way node, 1 per approach), sampled connector conflict zones, same-movement follow rule, same-origin "origin" cuts rule, same-destination "merge" rule, crossing "conflict" release rule, downstream "exit" check, unsignalised road priority with FCFS tie-break and time-to-line yield, signal amber dilemma, red stops at the stop line.
- **Obstacles**: validated on-road footprints; vehicles keep side clearance and mix around works; lane mode queues behind a blocked lane.
- **Determinism**: seeded per-stream RNG, fixed 0.1 s steps; arrival schedule `(time, kind, route)` is identical between lane and mixed modes for the same seed.
- **Analytics** in `metrics()`: base lane metrics plus `volume`, `demandRate`, `timeMeanSpeed`, `density`, `occupancy`, `queueM`, `queueMean`, `clearance`, `congestion`, `space`, `ttc`, `temporal`, `crossings`, `exits`, `guards`, `lateralMean`, `lateralSd`, five speed bins, five lateral bins and nine class rows. Peak queue metrics are `maxQueue` (vehicles, every tick) and per-snapshot `queueM` (metres).

### Documented engine behaviours worth knowing

- `clearance(a, b)` = `(w1 + w2) / 2 + max(side1, side2) + 0.2 + 0.015 * min(speed1, speed2)`. `gapOptions` calls it with the vehicle class as the first argument (which has no `speed`), so in gap selection `sep = (w1 + w2) / 2 + max(side1, side2) + 0.2` (2.25 m for two default sedans, whose side gap is 0.25 m; 2.12 m for the unit-test fixture with side 0.12 m) and candidate offsets are `o.d ± sep + 0.12`. Tests encode this actual behaviour.
- `events` record `aspect` at the moment the vehicle crosses the end of its current road record (into the junction connector); a legal green/amber entry may therefore be logged as `"red"` if the phase changes before the record boundary. Red-light compliance is verified independently at the stop line on every tick (`signalViolations === 0` in all runs).
- Guard fallbacks (`guards`, per-vehicle `fallbacks`) are a last resort when all three motion candidates are blocked; they pin speed to zero for that tick. All five examples stay at 0–3 guards in mixed mode and 0–6 in lane mode.

## UI integration milestone (complete)

The browser workbench now loads `engine.js`, `mixed.js`, `view.js` and `app.js` as classic scripts and runs entirely from `file://` with no install or build step:

- Five-example library (mixed urban road, signalised crossing, peak hour, roadside works, mode comparison), blank scenario, demo and fit-to-network.
- Mixed/lane radio switch that resets the run, with all other inputs held identical.
- Inspectors for roads (width/end width/speed/lanes/median/priority/bend/markings), junctions (coordinates plus fixed-time signal timing), routes (roads, demand, cutoff and nine-class composition with live total), fleet classes (13 behaviour/dimension fields), obstacles and live vehicles.
- Save/load in `localStorage`, normalized JSON export/import, CSV metric export without object/array columns, and a 17-row lane-vs-mixed comparison table with difference column.
- Live 28-metric panel, class performance table, speed/lateral histograms, run chart (active vehicles and stopped queue) and collision-free canvas renderer with heat, area, zones, trails, heading, gap and speed-colour layers.
- Headless Chrome smoke test (DevTools protocol, no npm dependencies) passed 45/45 checks: initial layout, run/pause/resume to exactly 240 s and 194 completed trips, painted canvas, analytics and chart at the final tick, CSV shape, comparison numbers (lane 167 vs mixed 194), example 2 with a 16-movement junction, lane-mode run (129 completed / 37 active), fleet/route/road/obstacle/signal/vehicle inspectors, draw-road tool, save/load/export/import, blank-scenario refusal, editing guards and invalid-input handling, with zero console errors or uncaught exceptions. Two real UI defects were found and fixed: inspector detail lines were only filled on the next animation frame, and the final chart/table could lag one heavy-update interval behind the end of a run.

## Documentation milestone (complete)

- `VISSIM-Technical-Report.md` — expanded into a full technical report: four-way evidence classification, product scope and execution modes, conceptual object model, network/demand/routing, Wiedemann 74/99 and IDM equations, lateral behaviour/MOBIL, junction/signal/priority rules, pedestrians/PT, calibration/validation with GEH/MAE/RMSE/PCU, evaluation, runtime/interoperability, REA evidence, the browser implementation, differences from Vissim, limitations, Mermaid diagrams, tables and a 27-item reference list.
- `Indian-Traffic-Research.md` — expanded with fleet dimensions, lateral clearance geometry, filtering evidence, junction/signal behaviour, PCU, curbside/pedestrian issues, data collection, Chennai/Mumbai/Delhi transfer cautions, model requirements R1–R12 and explicit non-claims.
- `Simulation-Architecture.md` — expanded with module map, data model, validation rules, geometry, connectors, SAT overlap, step pipeline, demand, IDM, lateral model, junction policy, signals, safety layers, metrics, determinism, UI/rendering, comparison sequence, performance, tests, extension points and limitations.
- `Feature-matrix.md` — original REA columns and prototype column preserved; a current-browser column added for all 51 rows (32 implemented, 16 partial, 3 not implemented: roundabouts, actuation, 3D), plus additional capabilities and verification summary.
- `Calibration-and-Validation.md` — new: verification vs calibration vs validation, data requirements, GEH/MAE/RMSE/MAPE/R²/PCU equations with synthetic worked arithmetic, staged calibration plan, engine parameter table, Mumbai/Chennai/Delhi evidence, verified results, field validation protocol, proposed acceptance criteria, threats to validity and reporting checklist.
- `Implementation-Report.md` — new: starting point and preservation, engine and UI implementation, test suite, smoke test, verified results, bugs found and fixed, performance, design trade-offs, limitations, reproduction commands and file inventory.
- `README.md` — new: quick start, features, controls, examples, verified results, project structure, model summary, limitations, compatibility and attribution.

Documentation consistency was checked with a script: balanced code fences, valid table column counts across 11 Markdown files and all local Markdown links resolve.

## Files modified by OpenCode

- `PROGRESS.md` (new, continuously updated).
- `mixed.js` (completed engine; `engine.js` left untouched as the legacy lane engine and regression fixture).
- `mixed.test.js` (new 19-test behavioural/regression suite).
- `index.html` (rewritten workbench markup with all mixed-model controls).
- `app.js` (rewritten as the mixed-model controller).
- `view.js` (completed renderer, inspectors and comparison table).
- `style.css` (extended layout, panels, tables, chart and responsive rules).
- `VISSIM-Technical-Report.md`, `Indian-Traffic-Research.md`, `Simulation-Architecture.md`, `Feature-matrix.md` (expanded/updated).
- `Calibration-and-Validation.md`, `Implementation-Report.md`, `README.md` (new).
- Preserved untouched: `engine.js`, `engine.test.js`, `Assessment.md`, `REA-VISSIM-Reverse-Engineering.md`, `REA-Reverse-Engineering-Report.md`, `REA-inventory.txt`, `REA-evidence/`.

## Latest test results

```
node --test engine.test.js mixed.test.js
tests 25, pass 25, fail 0, skipped 0, duration ≈ 37.6 s   (Node v24.20.0, Windows; final run)
```

- Syntax: `node --check` passes for `engine.js`, `mixed.js`, `view.js`, `app.js`, `engine.test.js`, `mixed.test.js`.
- Browser smoke test: 45 pass, 0 fail, 0 uncaught exceptions, 0 console errors/warnings (rerun after the final UI fixes).
- Density stress in the latest suite: 2.28 s for the 150 s run.
- Original six lane-engine tests (`engine.test.js`): 6 pass, 0 fail — untouched test file, untouched `engine.js`.
- New `mixed.test.js`: 19 pass, 0 fail, covering:
  fleet/normalize legacy compatibility; invalid scenario/obstacle/U-turn rejection; determinism and seed sensitivity; 9-class generation, composition and editable dimensions; continuous lateral offsets, side-by-side samples and lane tracking; `gapOptions`; motorcycle filtering; obstacle avoidance/capacity; zero body overlaps, boundary escapes, non-finite states and speed overshoot in all 10 example runs; vehicle/class/crossing conservation; signal compliance, 57 s cycle timing and amber dilemma; 16-movement junction table and concurrent compatible movements; queue formation/dissipation; `entryStatus` follow/origin/merge/conflict/exit/yield/priority cases; unsignalised T-junction priority vs equal priority; scenario import/export round trip and tamper rejection; analytics identities and histograms; lane-vs-mixed comparison with identical inputs; density performance at doubled demand (peak 104 active, 150 s run under ~2.6 s in test).
- Key comparison evidence (240 s, identical inputs, only lateral freedom differs):

| # | Scenario | Mode | Completed | Active | Admitted | Pending | Mean delay s | Peak stopped | Peak queue m | Lateral SD m | Distinct offsets | Guards | Overtake samples |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | Mixed urban road | mixed | 194 | 29 | 223 | 0 | 5.67 | 2 | 12.00 | 1.65 | 122 | 0 | 1072 |
| 0 | Mixed urban road | lane | 167 | 56 | 223 | 0 | 17.30 | 2 | 12.00 | 1.30 | 2 | 0 | 0 |
| 1 | Signalised crossing | mixed | 131 | 35 | 166 | 0 | 16.49 | 13 | 15.79 | 1.70 | 122 | 0 | 775 |
| 1 | Signalised crossing | lane | 129 | 37 | 166 | 0 | 24.97 | 17 | 32.97 | 0.88 | 2 | 6 | 0 |
| 2 | Peak hour | mixed | 197 | 16 | 213 | 0 | 14.19 | 4 | 12.00 | 1.34 | 97 | 0 | 3996 |
| 2 | Peak hour | lane | 158 | 55 | 213 | 0 | 24.01 | 7 | 24.57 | 1.30 | 16 | 0 | 0 |
| 3 | Roadside works | mixed | 82 | 38 | 120 | 0 | 21.11 | 13 | 42.40 | 1.59 | 122 | 0 | 1061 |
| 3 | Roadside works | lane | 42 | 71 | 113 | 7 | 7.78 (42 completions; 71 active or queued) | 53 | 161.35 | 1.29 | 11 | 0 | 0 |
| 4 | Mode comparison | mixed | 196 | 47 | 243 | 17 | 15.59 | 4 | 12.08 | 1.85 | 127 | 3 | 6051 |
| 4 | Mode comparison | lane | 147 | 50 | 197 | 63 | 27.83 | 2 | 12.05 | 1.75 | 2 | 0 | 0 |

All ten runs: collisions 0, boundary violations 0, non-finite states 0, red stop-line violations 0, `maxSpeedRatio = 1.000`. `laneDevMax` is 0 on the constant-width two-lane roads (#0, #1, #4) and 0.1762 / 0.0069 on the tapered roads (#2, #3), where lane centres move inward with the narrowing carriageway. Signalised scenario (#1): 143 mixed / 138 lane junction crossings, 274 / 267 events, 2182 concurrent-movement ticks and 8 distinct movements seen in both modes; events by aspect in mixed mode are green 128, amber 8, red 7, null (exit) 131 (the "red" entries are legal earlier entries whose record boundary fell after the phase changed). Extra scenarios in `mixed.test.js`: filtering corridor (180 s, 380 m × 7 m; mixed 47 completed / 13 active, mean delay 4.17 s, lateral SD 1.76, 1503 motorcycle-overtake pair-ticks, 36 motorcycle exits; lane 47 / 13, delay 6.68 s, lateral SD 1.43, 0 overtakes) and unsignalised priority T-junction (180 s; priority 5 vs 0 mixed: main wait 0.60 s, side wait 27.49 s, peak queue 14.6 m, 51 completed mixed vs 42 lane; equal priority mixed waits 23.34 s main and 24.01 s side).

## Future work (not part of this delivery)

1. Authorized Vissim desktop comparison on a redistributable exercise network.
2. Field data collection and staged calibration/validation (geometry, signals, classified counts, trajectories, travel times, queues).
3. Lane-specific connectors, roundabouts and general conflict areas; two-pass frozen update; seed replication and confidence intervals.
4. Pedestrians, public transport, dynamic curbside activity, time-varying demand and route decisions.
5. Worker-based execution for larger networks.

## Final status

All requested deliverables are present in `D:/VSSIM`:

- Working continuous-space simulator: `mixed.js`, browser workbench `index.html` + `app.js` + `view.js` + `style.css`.
- Tests: `engine.test.js` (6, untouched) and `mixed.test.js` (19) — 25/25 pass; headless Chrome smoke test 45/45.
- Reports: `VISSIM-Technical-Report.md`, `Indian-Traffic-Research.md`, `Simulation-Architecture.md`, `Feature-matrix.md`, `Calibration-and-Validation.md`, `Implementation-Report.md`, `README.md`, `PROGRESS.md`.
- Preserved REA work and evidence: `REA-VISSIM-Reverse-Engineering.md`, `REA-Reverse-Engineering-Report.md`, `Assessment.md`, `REA-inventory.txt`, `REA-evidence/`.

No field calibration, Vissim numerical equivalence, desktop Vissim inspection, proprietary code use or new dependency is claimed.
