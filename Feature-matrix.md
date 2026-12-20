# Feature comparison • original REA, browser prototype and current workbench

Read with [the source review and roadmap](Assessment.md) and [the implementation report](Implementation-Report.md). The status columns describe different artifacts and must not be conflated:

- **REA status** — the original REA feature assessment.
- **Browser prototype** — the original lane-based browser prototype inherited by this project.
- **Current browser (this project)** — the continuous-space workbench delivered in `D:/VSSIM` on 20 December 2026.

The reference column summarises user-facing capabilities from the sources in section 2 of the assessment. Each evidence code joins the row to the exact existing files and behaviour below. **Current browser** statuses are based on code inspection, the 25-test Node suite and the 45-check headless Chrome smoke test. **[O]**

## Legend

| Code | Meaning |
|---|---|
| G | Semantic graphs and generic analysis contracts (REA) |
| D | Input schemas and validation patterns (REA) |
| E | Analysis orchestration and software sessions (REA) |
| R | Demo playback and browser observation scenarios (REA) |
| V | Canvas animation of a fixed example (REA) |
| X | Example notes CSV download and evidence delivery (REA) |

Complexity L/M/H means low/medium/high. P0 supports a valid single run, P1 extends analysis and editing, P2 is deferred. Dependencies reference the numbered milestones in the assessment. M12 is follow-on work after the eleven milestones. For the current browser column:

- **Implemented** — works end-to-end and is covered by tests or the smoke test;
- **Partial** — a meaningful subset works, but a documented capability is missing;
- **Not implemented** — no working capability.

## Summary

| Area | Implemented | Partial | Not implemented |
|---|---:|---:|---:|
| A Roads | 2 | 5 | 1 |
| B Vehicles and demand | 4 | 4 | 0 |
| C Dynamics | 5 | 2 | 0 |
| D Signals | 2 | 2 | 1 |
| E Runs | 5 | 1 | 0 |
| F View | 5 | 1 | 1 |
| G Evaluations | 9 | 1 | 0 |
| **Total (51 rows)** | **32** | **16** | **3** |

The three explicit gaps are roundabouts, vehicle actuation and 3D visualisation. Several “implemented” rows have narrower scope than the Vissim workflow; the notes say so.

## A • Roads

|Feature|Vissim workflow|REA evidence|REA status|Missing capability and required change|Browser prototype|Complexity|Dependencies|Priority|Current browser (this project)|
|---|---|---|---|---|---|---|---|---|---|
|Links and direction|Directed roadway segments|G|Missing|Store from/to nodes and validate length|Straight links|M|Base schema → M1|P0|Implemented — directed roads with metric length and endpoints|
|Geometry and editing|Shape handles and road alignment|G|Missing|Add vertex editing, splitting and undo|Endpoints editable|H|Base schema → M1|P0|Partial — endpoints, start/end width, median, bend offset; no vertex/split/undo|
|Multiple lanes|Lane counts and transitions|G|Missing|Define lane widths and tapers|1–4 lanes|M|Base schema → M1|P0|Partial — 1–4 lanes, lane centres/markings and width taper; no lane transitions|
|Connectors and turns|Lane-specific movement paths|G|Missing|Compile lane pairs and turn curves|Implicit transitions|H|M1 → M2|P0|Partial — one sampled connector per incoming→outgoing road pair; no lane-specific connector editing|
|Intersections|Conflict areas and priority rules|G|Missing|Derive crossing conflicts and downstream storage|Exclusive node lock|H|M1 → M2|P0|Implemented — movement-level conflict zones, entry rules and priority; no general conflict-area editor|
|Roundabouts|Circulating priority and entry gaps|G|Missing|Add yield rules and entry gap acceptance|Manual ring only|H|M2–4 → M5|P1|Not implemented — a ring of roads does not reproduce circulating priority|
|Speed controls|Desired speeds and local reductions|G|Missing|Apply spatial speed profiles|Link limit|M|M1 → M3|P0|Partial — road speed limit and turn-speed limits; no spatial speed profile|
|Network exchange|Import network geometry and save models|G|Missing|Validate units and map interchange IDs|Own JSON only|H|M1–10 → M11|P1|Partial — own JSON import/export; no ANM/OpenDRIVE|

## B • Vehicles and demand

|Feature|Vissim workflow|REA evidence|REA status|Missing capability and required change|Browser prototype|Complexity|Dependencies|Priority|Current browser (this project)|
|---|---|---|---|---|---|---|---|---|---|
|Types and dimensions|Fleet classes with length and width|D|Missing|Edit type records and lateral envelope|Two fixed classes|M|M1 → M3|P0|Implemented — nine editable classes with length, width and behaviour|
|Acceleration and braking|Vehicle performance functions|D|Missing|Expose class parameters and bounds|Class constants|M|M1 → M3|P0|Implemented — class acceleration, comfort/emergency braking and reaction|
|Desired speed|Sample speed distributions|D|Missing|Add measured cumulative distributions|Seeded factor|M|M1 → M3|P0|Partial — class desired speed plus seeded variation; no empirical CDF|
|Composition|Weighted fleet shares|D|Missing|Validate and sample multiple classes|Truck percentage|M|M1 → M3|P0|Implemented — nine-class percentages with live total and validation|
|Inputs and volumes|Demand by entry and interval|D|Missing|Schedule rates and retain backlog|Constant route rates|M|M1 → M3|P0|Partial — constant rate plus optional cutoff; no time-interval table|
|Generation|Vehicles admitted to available space|D|Missing|Add stochastic headways and admission logs|Periodic arrivals|M|M1 → M3|P0|Implemented — seeded credit arrivals, footprint admission and backlog|
|Routing|Decision points and route paths|D|Missing|Check movement reachability|Explicit link lists|H|M2–3 → M4|P0|Partial — explicit connected road sequences; no decision objects|
|Turn percentages|Relative flows at decisions|D|Missing|Sample normalized weights by interval|Separate route rates|M|M2–3 → M4|P0|Partial — separate routes can approximate a split; no normalized decision weights|

## C • Dynamics

|Feature|Vissim workflow|REA evidence|REA status|Missing capability and required change|Browser prototype|Complexity|Dependencies|Priority|Current browser (this project)|
|---|---|---|---|---|---|---|---|---|---|
|Individual time steps|Track every vehicle at simulation resolution|E|Missing|Freeze state and commit updates simultaneously|Fixed 100 ms|H|M2–4 → M5|P0|Partial — fixed 0.1 s ticks; sequential in-place updates, not a frozen two-pass scheme|
|Following behavior|Wiedemann longitudinal interaction|E|Missing|Calibrate independent IDM parameters|IDM-style update|H|M2–4 → M5|P0|Implemented — IDM-style following with class parameters; not Wiedemann|
|Headway and braking|Adapt gaps and braking to leader|E|Missing|Look ahead across connectors and log hard stops|Local gap cap|H|M2–4 → M5|P0|Implemented — gap options, reaction and kinematic braking term|
|Collision avoidance|Constrain interacting trajectories|E|Missing|Check swept envelopes and resolve competing claims|Lane checks only|H|M2–4 → M5|P0|Implemented — swept oriented SAT plus guard fallback; not a formal proof|
|Lane changes|Mandatory and discretionary lateral moves|E|Missing|Implement MOBIL safety, incentive and route urgency|Absent|H|M2–4 → M5|P0|Partial — continuous filtering and lateral offsets; no mandatory/discretionary lane-change model|
|Right of way|Yield and gap acceptance|E|Missing|Prioritize conflicting movements fairly|Road-order bias|H|M2–4 → M5|P0|Implemented — priority, distance-to-line, gap threshold and movement rules; no general conflict areas|
|Flow and queues|Formation, spillback and dissipation|E|Missing|Model downstream blocking by movement|Basic queues|H|M5 → M9|P1|Implemented — queue metres, peak counts, clearance and downstream exit checks; no lane-specific counters|

## D • Signals

|Feature|Vissim workflow|REA evidence|REA status|Missing capability and required change|Browser prototype|Complexity|Dependencies|Priority|Current browser (this project)|
|---|---|---|---|---|---|---|---|---|---|
|Controllers and groups|Map movements to signal heads|E|Missing|Bind stop lines and compatible movements|Two inbound groups|H|M2,5 → M6|P0|Partial — one fixed-time signal per node, two groups; no heads or movement-level mapping|
|Phases and colors|Green, amber and clearance sequence|E|Missing|Define phase transitions and amber decision|Two greens with amber and all-red|M|M2,5 → M6|P0|Implemented — green, amber, 1 s all-red and amber dilemma|
|Cycle and fixed timing|Repeat scheduled phases|E|Missing|Validate cycle totals and clearance|Derived cycle|M|M2,5 → M6|P0|Implemented — `greenA + greenB + 2·amber + 2`|
|Coordination|Align plans across controllers|E|Missing|Verify offsets against common clock|Offsets|M|M2,5 → M6|P1|Partial — offset field modulo cycle; no corridor optimiser|
|Vehicle actuation|Detector calls alter phase length|E|Outside initial MVP scope|Implement gap-out and maximum green|Absent|H|M6,8,11 → M12|P2|Not implemented|

## E • Runs

|Feature|Vissim workflow|REA evidence|REA status|Missing capability and required change|Browser prototype|Complexity|Dependencies|Priority|Current browser (this project)|
|---|---|---|---|---|---|---|---|---|---|
|Start, pause and resume|Control simulation progression|R|Partially implemented|Own command state and acknowledgements|Available|L|M5–6 → M7|P0|Implemented — run/pause/resume with clock debt preserved|
|Stop and reset|End a run or reinitialize|R|Partially implemented|Preserve final metrics and reset state|Available|L|M5–6 → M7|P0|Implemented — stop preserves metrics; reset rebuilds the model|
|Speed and duration|Set pacing and horizon|R|Missing|Separate rendering from worker ticks|Available|M|M5–6 → M7|P0|Implemented — 0.5–20× pacing and 1–7200 s duration|
|Random seeds|Reproducible stochastic input|R|Missing|Persist independent streams and versions|Seeded fleet|M|M5–6 → M7|P0|Implemented — per-route LCG streams from the scenario seed|
|Multiple runs|Replicated experiments|R|Missing|Queue seed lists and aggregate results|Manual reruns|M|M7,9 → M10|P1|Partial — comparison runs both modes once; no seed replication or intervals|
|Scenarios|Manage model variants and results|R|Missing|Store versioned baselines and revisions|One local slot plus JSON|M|M1–10 → M11|P1|Implemented — five examples, blank, localStorage, JSON import/export|

## F • View

|Feature|Vissim workflow|REA evidence|REA status|Missing capability and required change|Browser prototype|Complexity|Dependencies|Priority|Current browser (this project)|
|---|---|---|---|---|---|---|---|---|---|
|Interactive 2D view|Navigate and inspect a network|V|Missing|Build world transforms and hit tests|Canvas pan and zoom|M|M7 → M8|P0|Implemented — fit, pan, zoom, selection and object list|
|Live movement|Display individual traffic states|V|Partially implemented|Interpolate tick snapshots|Tick rendering|M|M7 → M8|P0|Implemented — per-tick Canvas rendering with layers|
|Object selection|Inspect vehicles, roads and junctions|V|Missing|Bind IDs to live inspector|Available|M|M7 → M8|P0|Implemented — roads, nodes, routes, fleet, obstacles and live vehicles|
|Signal indicators|Show controller aspects|V|Missing|Synchronize head position and state|Colored bars|M|M2,5 → M6|P0|Implemented — stop-line bars and text detail|
|Congestion display|Highlight slow or queued links|V|Missing|Map queue duration and density to layers|Any stopped vehicle|M|M5 → M9|P1|Implemented — heat/area/zones layers, queue chart and metrics|
|Trajectories|Review vehicle paths over time|V|Missing|Store bounded selected traces|Absent|M|M7 → M8|P1|Partial — bounded vehicle trails; no trajectory export|
|3D visualization|Present scenes with depth and cameras|V|Outside initial MVP scope|Add elevations and a separate renderer|Absent|H|M6,8,11 → M12|P2|Not implemented|

## G • Evaluations

|Feature|Vissim workflow|REA evidence|REA status|Missing capability and required change|Browser prototype|Complexity|Dependencies|Priority|Current browser (this project)|
|---|---|---|---|---|---|---|---|---|---|
|Volume and throughput|Count passages and exits by interval|X|Missing|Aggregate detector events|Link exits and network rate|M|M7,9 → M10|P1|Implemented — entry/exit counts and cumulative rates|
|Average speed|Evaluate traffic speed|X|Missing|Specify sample weighting and intervals|Active arithmetic mean|M|M7,9 → M10|P1|Implemented — active mean and time-mean speed|
|Travel time|Time vehicles between sections|X|Missing|Pair entry and exit events|Completed trips|M|M7,9 → M10|P1|Implemented — per-trip completed travel time|
|Queue length|Measure approach queue tails|X|Missing|Locate contiguous stopped platoons in metres|Network stopped count|H|M5 → M9|P1|Implemented — longest platoon in metres, peak and mean|
|Waiting time|Measure stopped duration|X|Missing|Accumulate by trip and movement|Completed mean|M|M7,9 → M10|P1|Implemented — per-trip and class stopped time|
|Intersection delay|Estimate lost time through junctions|X|Missing|Define reference section and free-flow baseline|Whole-trip delay only|H|M7,9 → M10|P1|Partial — whole-trip free-flow delay; no movement-specific intersection delay|
|Occupancy|Evaluate detector or link use|X|Missing|Integrate presence over measurement intervals|Spatial length fraction|M|M7,9 → M10|P1|Implemented — area occupancy percentage|
|Congestion levels|Map performance by segment|X|Missing|Compute sustained speed ratios and spillback|Binary highlight|M|M5 → M9|P1|Implemented — signal congestion time, queue and heat layers|
|Comparison|Compare scenario results|X|Missing|Pair seeds and report differences with intervals|Manual CSV review|M|M7,9 → M10|P1|Implemented — 17-metric lane-vs-mixed table on identical inputs; one seed|
|Data export|Export measurements and raw records|X|Requires refactoring|Include units, run metadata and selected traces|Numeric CSV|L|M7,9 → M10|P1|Implemented — CSV metrics and normalized JSON scenario|

## Additional capabilities beyond the original 51 rows

|Capability |Status|Evidence|
|---|---|---|
|Nine-class composition editor with live total and validation|Implemented|UI route form; smoke check|
|Continuous lateral filtering with class-specific widths|Implemented|`gapOptions`; filtering test|
|Static obstacles and effective-width reduction|Implemented|Obstacle editor; obstacle tests|
|Movement-level junction conflicts and entry reasons|Implemented|`buildJunctions`, `entryStatus`; 16-movement test|
|Unsignalised priority and gap acceptance|Implemented|Priority T-junction test|
|Deterministic lane-vs-mixed comparison|Implemented|Comparison table; smoke check|
|Live 28-metric panel, class table, histograms and chart|Implemented|UI; smoke check|
|Scenario library, blank scenario and draw-road tool|Implemented|Five examples; draw-road smoke check|
|CSV metrics and JSON scenario export/import|Implemented|Smoke checks|
|Browser smoke test with zero console errors|Implemented|45/45 checks|
|Field calibration and validation|Not performed|No field data|
|Vissim numerical equivalence|Not performed|No running desktop Vissim|

## Verification summary

|Check|Result|Evidence|
|---|---|---|
|Original lane-engine tests|6/6 pass|`node --test engine.test.js`|
|Mixed-engine tests|19/19 pass|`node --test mixed.test.js`|
|Full Node suite|25/25 pass|`node --test engine.test.js mixed.test.js`|
|Browser smoke test|45/45 checks|Headless Chrome/CDP|
|Example runs|10/10 collision-free, boundary-clean, finite, red-compliant|Probe + tests|
|Field calibration|Not performed|No dataset|
|Vissim comparison|Not performed|No desktop instance|

The matrix is deliberately conservative. “Implemented” means the browser has a working, tested capability, not that it matches Vissim's scope or accuracy.
