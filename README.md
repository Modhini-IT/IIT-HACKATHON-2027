# Mixed Traffic Workbench

A browser-based microscopic traffic simulator for heterogeneous, non-lane-based traffic. It is an independent engineering prototype: continuous lateral movement, nine editable vehicle classes, signals, unsignalised priority, obstacles and a lane-bound comparison mode that keeps every input identical except lateral freedom.

> **Not PTV Vissim.** The workbench is informed by public Vissim documentation and Indian traffic research, but it uses a different model (IDM-style following, continuous lateral gap scoring, movement-level junctions) and is not calibrated or validated against field data. See [VISSIM-Technical-Report.md](VISSIM-Technical-Report.md).

## Quick start

1. Open `index.html` in Chrome, Edge or Firefox. No install, build step or server is required.
2. Press **Run**. The default example loads in continuous mixed mode. Use the speed selector to run faster, or pause to inspect a vehicle.
3. Select another example from the dropdown, switch between **Continuous mixed** and **Lane-bound** mode, or edit routes, fleet classes, roads, signals and obstacles in the left panel.
4. Use **Compare both modes** to run the current scenario twice on identical inputs and see the differences.

## What is in the box

| Area | Capabilities |
|---|---|
| Fleet | Nine classes: bicycle, motorcycle, auto-rickshaw, hatchback, sedan, SUV, LCV, bus, truck. Each has editable length, width, desired speed, acceleration, comfort/emergency braking, reaction, gap, side clearance, agility, merge acceptance, aggressiveness and variation. |
| Motion | Continuous `s`/`d` road coordinates, IDM-style acceleration, rate-limited lateral motion, gap scoring, filtering, swept separating-axis collision checks and road boundaries. |
| Junctions | Movement-level conflict zones for all incoming→outgoing pairs, follow/origin/merge/conflict rules, unsignalised road priority with distance-to-line tie-break and gap acceptance. |
| Signals | Fixed-time two-group signals with green, amber, 1 s all-red and offset; amber stopping-distance dilemma; red stops at the stop line. |
| Obstacles | Static on-road footprints (works, parked vehicles) with validation and effective-width reduction. |
| Demand | Seeded per-route streams, nine-class composition, optional cutoff, pending backlog when entry is blocked. |
| Comparison | Lane-bound vs continuous mode with identical geometry, demand, composition, fleet, dimensions, signals, duration, seed and arrival schedule. |
| Analytics | 28 live metrics, class table, speed/lateral histograms, run chart, CSV export, JSON scenario export/import. |
| Examples | 1. Mixed urban road · 2. Signalised crossing · 3. Peak hour · 4. Roadside works · 5. Mode comparison. |

## Controls

| Action | How |
|---|---|
| Run / pause / resume | **Run** button |
| Stop and keep results | **Stop** button |
| Reset the run | **Reset** button |
| Change speed | Speed selector (0.5×–20×) |
| Switch lateral mode | Radio buttons in the left panel |
| Select an object | Click it on the canvas or use the **Object** list |
| Pan | Choose **Pan** and drag; or use the middle mouse button |
| Zoom | Mouse wheel or the +/− buttons |
| Fit network | **Fit** button |
| Draw a road | Choose **Draw road**, click start and end. Click near an existing node to snap. Endpoints must be at least 15 m apart. |
| Add an obstacle | Select a road, then **Add obstacle at mid-road**; edit its position, offset, length and width |
| Save locally | **Save**. Reload with **Load**. One browser slot is used. |
| Export scenario | **Export JSON** downloads a normalized scenario |
| Import scenario | **Import** reads a JSON file (max 2 MB) and normalizes it |
| Export metrics | **Export CSV** downloads the history rows plus the latest snapshot |
| Compare modes | **Compare both modes** runs both modes on the current scenario |

Edits are disabled while a run is active. Pause or stop before editing. Invalid values are rejected with a message in the status line.

## Examples

| # | Scenario | What it exercises |
|---|---|---|
| 1 | Mixed urban road | Two-way 7 m road, 1800 + 1550 veh/h, nine-class mix |
| 2 | Signalised crossing | Four-way junction with 8 roads, 8 routes and one fixed-time signal (27 s / 22 s / 3 s amber) |
| 3 | Peak hour | 5.6 m road tapering to 4.8 m, 4800 veh/h until 160 s, high two-wheeler share |
| 4 | Roadside works | Bend plus a 16 m × 2.4 m obstacle at 170 m |
| 5 | Mode comparison | 7 m road, 3900 veh/h, mixed composition |

All examples run for 240 s. `Mixed.example(i)` returns the raw scenario; `Mixed.normalize` adds the default fleet.

## Verified results

Node tests:

```powershell
cd D:\VSSIM
node --test engine.test.js mixed.test.js
```

```text
tests 25, pass 25, fail 0, skipped 0, duration ≈ 37.6 s (latest run)
```

- `engine.test.js`: the original six lane-engine tests, untouched.
- `mixed.test.js`: 19 mixed-engine tests covering determinism, fleet/composition, continuous lateral movement, filtering, gap rejection, collision prevention, boundaries, signals, junction conflicts, priority, obstacles, queues, conservation, import/export, analytics, comparison and density performance.

Headless Chrome smoke test: 45/45 checks, zero console errors. It covers the real page: run/pause/resume, 240 s completion at 194 completed trips on example 1, canvas paint, final analytics and chart, CSV, comparison (lane 167 vs mixed 194), example 2's 16-movement junction, lane-mode run (129 completed), all inspectors, draw-road, persistence, import/export, blank scenario and error handling.

All ten example runs have zero body overlaps, zero boundary escapes, zero non-finite states, zero red stop-line violations and a maximum speed ratio of 1.000. See [PROGRESS.md](PROGRESS.md) for the full 14-column comparison table.

### Lane vs mixed at a glance (240 s, identical inputs)

| Scenario | Completed mixed | Completed lane | Mean delay mixed s | Mean delay lane s |
|---|---:|---:|---:|---:|
| Mixed urban road | 194 | 167 | 5.67 | 17.30 |
| Signalised crossing | 131 | 129 | 16.49 | 24.97 |
| Peak hour | 197 | 158 | 14.19 | 24.01 |
| Roadside works | 82 | 42 | 21.11 | 7.78 (42 completions) |
| Mode comparison | 196 | 147 | 15.59 | 27.83 |

These are synthetic regression values, not field validation.

## Project structure

| File | Role |
|---|---|
| `index.html` | Workbench page; loads the four scripts |
| `engine.js` | Legacy lane engine and base validation/signal/metrics; untouched |
| `mixed.js` | Continuous-space engine (`Mixed.Model`) |
| `view.js` | Canvas renderer, inspectors, class table, comparison |
| `app.js` | State, editors, run loop, metrics panel, chart, storage, import/export |
| `style.css` | Layout and responsive styling |
| `engine.test.js` | Original six lane-engine tests |
| `mixed.test.js` | Nineteen mixed-engine tests |
| `VISSIM-Technical-Report.md` | Comprehensive Vissim technical report with equations, diagrams and four-way evidence classification |
| `Indian-Traffic-Research.md` | Indian mixed-traffic evidence and model requirements |
| `Simulation-Architecture.md` | Architecture, data model, algorithms, junction rules and limitations |
| `Calibration-and-Validation.md` | Calibration/validation protocol, GEH/MAE/RMSE, PCU and Indian evidence |
| `Feature-matrix.md` | REA vs prototype vs current workbench |
| `Implementation-Report.md` | What was built, tested, fixed and left open |
| `PROGRESS.md` | Chronological progress log and verified numbers |
| `Assessment.md` | Original source review and roadmap |
| `REA-VISSIM-Reverse-Engineering.md`, `REA-Reverse-Engineering-Report.md`, `REA-evidence/` | Preserved REA investigation and evidence |

## How the model works (short version)

- **Coordinates**: `s` is arc length along a directed road; `d` is a signed lateral offset. Lane mode pins `d` to lane centres; mixed mode lets `d` vary within local width limits.
- **Following**: IDM-style acceleration with desired speed, turn speed, reaction time and a kinematic gap term; trapezoidal integration at 0.1 s steps.
- **Lateral**: candidates are the current offset, centre, edges and positions beside nearby vehicles. Safety checks reject corridors that overlap a neighbour or cross without enough separation. Motion is rate-limited.
- **Collision**: each proposed pose is tested with a swept oriented separating-axis rectangle against nearby bodies and obstacles. If no candidate is safe, the vehicle holds and stops and a guard counter increments.
- **Junctions**: each node compiles all incoming→outgoing road pairs. Movements that come within 3.2 m conflict. Entry rules cover exit storage, same movement, same origin, merging, crossing conflicts and unsignalised priority.
- **Signals**: one fixed-time two-group signal per node; cycle = green A + amber + 1 s + green B + amber + 1 s.
- **Determinism**: fixed 0.1 s step, per-route LCG streams seeded from the scenario seed, deterministic insertion order, no wall-clock randomness.

More detail: [Simulation-Architecture.md](Simulation-Architecture.md).

## Limitations

- No running desktop Vissim was inspected; no numerical comparison with Vissim was possible.
- REA static analysis of the prototype was blocked by Windows Application Control; no semantic graph was produced.
- No field calibration or validation was performed. All parameters are synthetic defaults.
- Junction logic is node-based and movement-level; no roundabouts, general conflict areas, lane-specific connectors or actuated signals.
- Lane mode is a comparison fixture, not a full lane-change model.
- Demand is rate-proportional, not Poisson; no time-interval table or route decisions.
- No pedestrians, public transport, parking or dynamic curbside activity.
- Sequential in-place updates can bias conflict resolution.
- The comparison uses one seed and no confidence interval.
- The engine and UI run on the main thread.

## Browser compatibility

Tested in headless Chrome (DevTools protocol). The app uses standard Canvas 2D, `structuredClone`, `ResizeObserver`, `FormData`, `File`/`Blob`, `localStorage` and classic scripts. A current Chrome, Edge or Firefox is recommended.

## License and attribution

The browser code in this repository is original work for this project. It does not include PTV Vissim code or assets. PTV Vissim is a trademark of PTV Group. REA is an independent MIT-licensed toolkit; its prior evidence lives under `REA-evidence/` and was not regenerated. Research sources are cited in the reports; no data was fabricated.
