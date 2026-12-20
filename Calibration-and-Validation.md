# Calibration and validation

**Version 1.0 · 20 December 2026 · D:/VSSIM**

This document defines how the browser simulator would be calibrated and validated, records what was actually verified in this project, and separates synthetic verification from field evidence. It does not report a field calibration. No field dataset was collected, fitted or claimed.

## 1. Status at a glance

| Activity | Status | Evidence |
|---|---|---|
| Code verification (determinism, conservation, boundaries, collisions) | Complete | `node --test engine.test.js mixed.test.js` → 25/25 pass |
| Browser UI verification | Complete | Headless Chrome smoke test → 45/45 checks |
| Synthetic behavioural comparison (lane vs mixed) | Complete | Ten example runs, identical inputs |
| Field data collection | Not performed | No survey, counts or trajectories |
| Calibration to field data | Not performed | No fitted parameters |
| Independent validation | Not performed | No holdout dataset |
| Vissim numerical comparison | Not performed | No running desktop Vissim |

The distinction is essential: a test can prove that the engine conserves vehicles; it cannot prove that the model reproduces a real junction. **[O/I]**

## 2. Definitions

| Term | Meaning in this project |
|---|---|
| **Verification** | Does the code do what the specification says? Examples: conservation, no body overlap, deterministic seeds, red-light stop. |
| **Calibration** | Adjust model inputs so simulated observations match a calibration dataset within stated tolerances. |
| **Validation** | Test the calibrated model on an independent dataset and report whether it meets pre-defined criteria. |
| **Sensitivity analysis** | Measure how outputs respond to parameter changes, without claiming that one setting is “true”. |
| **Replication** | Repeat a stochastic run with different seeds to estimate variability. |

A model can be verified and uncalibrated. A calibrated model can fail validation. The browser engine is in the first category. **[O/I]**

## 3. Evidence classes

The report uses the same four classes as [VISSIM-Technical-Report.md](VISSIM-Technical-Report.md):

- **O** — observed/reproduced in this workspace;
- **D** — documented by PTV;
- **L** — independent literature/standards;
- **I** — inferred or unverified.

No number in this document should be read as a field observation unless it is explicitly labelled as one. The example arithmetic in section 6 is synthetic.

## 4. Data required for a real calibration

| Data | Minimum content | Use |
|---|---|---|
| Geometry | Link lengths, widths, lane counts, curvature, junction layout | Build the network |
| Control | Signal cycle, green/amber/all-red, offsets, stop lines | Reproduce control |
| Classified counts | 15-min flows by approach, movement and class | Demand, composition, route splits |
| Trajectories | Position, speed, acceleration, lateral offset by class | Car-following and lateral calibration |
| Travel times | Section or route travel time by direction and period | Validation |
| Queues | Maximum and temporal queue length in metres and vehicles | Queue calibration |
| Gap acceptance | Offered, accepted and rejected gaps by movement | Priority rules |
| Pedestrians/curbside | Crossing flows, bus dwell, parking/encroachment | Boundary conditions |
| Weather/incidents | Dry/wet, special events, works | Exclusions or scenarios |

A calibration dataset needs a time window, a warm-up period and a clear definition of each measurement. Mixing days or hours without stratification can hide a systematic error. **[L/I]**

## 5. Measures and equations

### 5.1 GEH

```text
GEH = √(2(M − C)² / (M + C))
```

`M` is modelled flow and `C` observed flow in the same unit and interval. GEH is undefined when both are zero; treat that cell as not applicable. A common screening convention is:

| GEH | Interpretation |
|---|---|
| < 5 | Good match |
| 5–10 | Investigate; may be acceptable depending on context |
| > 10 | Poor match; investigate before accepting |

These thresholds are a convention, not a law. Agree project-specific criteria before fitting. Report the number of cells, the interval and the percentage of cells passing. **[L/I]**

### 5.2 MAE, RMSE and bias

```text
MAE  = (1/n) Σ |M_i − C_i|
RMSE = √((1/n) Σ (M_i − C_i)²)
bias = (1/n) Σ (M_i − C_i)
```

MAE and RMSE have the unit of the measurement. RMSE penalises large errors more strongly. Bias shows systematic over- or under-prediction. Report all three; a low MAE can hide a consistent bias. **[L/I]**

### 5.3 Relative error and R²

```text
MAPE = (100/n) Σ |M_i − C_i| / max(ε, C_i)
R²   = 1 − Σ(M_i − C_i)² / Σ(C_i − C̄)²
```

MAPE is unstable when observed values are near zero. R² can look high when the range of observations is large even if the absolute errors are operationally important. Use them as supplements, not substitutes for GEH/MAE/RMSE. **[L/I]**

### 5.4 PCU

```text
q_PCU = Σ_i q_i · p_i
```

PCU factors depend on facility, mix, direction, control and regime. Report the source and context of every factor. Do not apply a midblock factor to a signalised approach without evidence. This project does not convert its outputs to PCU. **[L]**

### 5.5 Queue and delay

Queue length should be reported in metres and vehicles, with the definition of “stopped” (e.g. speed < 0.5 m/s) and the spatial gap used to join platoons. Delay should state the reference: free-flow travel time, ideal cycle, or a control-delay formula. The browser's `delay` is trip time minus a per-vehicle free-flow estimate; it includes acceleration and is not isolated intersection delay. **[O/I]**

## 6. Illustrative arithmetic (not field data)

The following table is a worked example of the formulas. The “observed” values are invented for arithmetic only and must not be cited as data.

| Interval | Observed `C` | Modelled `M` | `M−C` | GEH | `Abs(M−C)` | `(M−C)²` |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 500 | 450 | −50 | 2.29 | 50 | 2,500 |
| 2 | 620 | 650 | +30 | 1.19 | 30 | 900 |
| 3 | 480 | 560 | +80 | 3.52 | 80 | 6,400 |
| 4 | 710 | 690 | −20 | 0.75 | 20 | 400 |
| 5 | 550 | 600 | +50 | 2.09 | 50 | 2,500 |

```text
MAE  = (50 + 30 + 80 + 20 + 50)/5 = 46.0 vehicles
RMSE = √((2500 + 900 + 6400 + 400 + 2500)/5) = √2540 ≈ 50.4 vehicles
bias = (−50 + 30 + 80 − 20 + 50)/5 = +18.0 vehicles
```

All five GEH values are below 5. That would be a good screening result *if the numbers were real*. They are not. The example only demonstrates the arithmetic and the reporting format. **[I]**

## 7. Staged calibration plan

### Stage 0 — Scope and acceptance criteria

Define the study question, the network boundary, the time period, the measures, the tolerances and the validation holdout before looking at the fit. A common mistake is to choose criteria after seeing the results. **[L/I]**

### Stage 1 — Geometry and control

Fix link lengths, widths, lane counts, junction layout and signal timings from drawings, site measurements and controller logs. Check that the simulated stop lines and lane assignments match the field. Do not calibrate behaviour to compensate for a geometry error. **[L/I]**

### Stage 2 — Demand and composition

Fit entry flows, class composition and time profile to classified counts. Check total demand, class shares and movement splits separately. A model can match total flow while misallocating classes or turns. **[L/I]**

### Stage 3 — Route choice

Fit movement splits at decision points. If the network has alternative paths, compare observed and modelled path flows. Keep the route choice model separate from the entry demand. **[L/I]**

### Stage 4 — Car-following

Calibrate saturation flow, queue spacing, start-up lost time and speed oscillations. In Vissim terms this is the Wiedemann parameter set (`CC0..CC9` or `ax/bx`); in the browser it is `a`, `b`, `emergency`, `reaction`, `gap` and desired speed. Do not transfer a parameter set between models without testing. **[D/L/O]**

### Stage 5 — Lateral behaviour

Calibrate filtering frequency, lateral offset distribution, overtaking clearances and gap acceptance. Use trajectory data where possible; otherwise use classified counts and video observation. Check that the model does not create unrealistically narrow or wide clearances. **[L/O]**

### Stage 6 — Signals and priority

Calibrate amber compliance, start-up behaviour, saturation headway and unsignalised gap acceptance. Check red-light violations and queue discharge by movement. **[L/O]**

### Stage 7 — Validation

Run the calibrated model on a holdout day/site with the same measures. Report GEH, MAE, RMSE, bias, queue and travel-time errors. Do not re-tune on the validation set. If the model fails, report the failure and diagnose it; do not hide it by changing the criteria. **[L/I]**

## 8. Parameters in this engine

| Parameter | Range | Current value | Calibration status |
|---|---|---|---|
| Length | 1–15 m | Class-specific defaults | Synthetic; measure effective length |
| Width | 0.4–3.5 m | Class-specific defaults | Synthetic; measure effective width |
| Desired speed | 3–130 km/h | Class-specific defaults | Synthetic; fit distribution |
| Acceleration `a` | 0.2–5 m/s² | Class-specific | Synthetic; fit from trajectories |
| Comfort braking `b` | 0.5–6 m/s² | Class-specific | Synthetic |
| Emergency braking | 2–12 m/s² | Class-specific | Synthetic |
| Reaction time | 0.2–3 s | Class-specific | Synthetic |
| Stopped gap | 0.2–5 m | Class-specific | Synthetic |
| Side gap | 0.05–1 m | Class-specific | Synthetic |
| Lateral agility | 0.1–2 m/s | Class-specific | Synthetic |
| Merge acceptance | 0.2–5 s | Class-specific | Synthetic |
| Aggressiveness | 0–1 | Class-specific | Synthetic |
| Variation | 0–30% | Class-specific | Synthetic |
| Signal green/amber/offset | 1–600 s / 1–15 s / 0–3600 s | Scenario-specific | From scenario, not fitted |
| Road priority | 0–10 | Scenario-specific | From scenario, not fitted |
| Obstacle footprint | 0.5–20 m × 0.2–6 m | Scenario-specific | From scenario, not fitted |

The browser parameters are not the same as Vissim's Wiedemann parameters. A `CC0`/`CC1` table cannot be pasted into the browser and called calibration. **[O/I]**

## 9. Indian evidence and transfer

### 9.1 Mumbai

Manjunatha, Mathew and Vortisch report class-specific Vissim calibration values for a Mumbai study. Their Table 2 is reproduced in [VISSIM-Technical-Report.md](VISSIM-Technical-Report.md) and [Indian-Traffic-Research.md](Indian-Traffic-Research.md). The values show that two-wheelers need a much shorter safety distance than cars and heavy vehicles in that study. They are site-specific and historical. **[L]**

### 9.2 Chennai

Chennai video-trajectory research examines longitudinal and lateral motion, speed and acceleration in mixed traffic. It supports continuous lateral modelling and trajectory-based calibration. It does not supply a universal parameter set for the browser. **[L]**

### 9.3 Delhi

Delhi bus-stop and roadside-friction studies show that curbside activity can change effective road space and traffic behaviour. The browser can represent a static obstacle but not a dynamic bus stop or pedestrian stream. A Delhi calibration would need those boundary conditions, or the study would be biased. **[L]**

### 9.4 National guidance

IRC 106 (urban capacity), IRC 86 (urban geometry) and Indo-HCM provide a national framework for capacity and geometric design. The occupancy-time PCU study illustrates a measurement-based approach at unsignalised intersections. These sources inform the questions; they do not validate the browser. **[L]**

## 10. What was verified here

### 10.1 Engine tests

```text
node --test engine.test.js mixed.test.js
tests 25, pass 25, fail 0, skipped 0, duration ≈ 37.6 s (latest run)
Node v24.20.0, Windows
```

The tests verify:

- deterministic reproduction for a fixed seed and different output for a changed seed;
- nine-class generation and composition;
- dimensions affecting footprints and capacity;
- continuous lateral offsets and side-by-side movement;
- filtering and gap rejection;
- obstacle avoidance and capacity;
- zero body overlaps, boundary escapes, non-finite states and speed overshoot across all ten example runs;
- conservation `generated = admitted + pending` and `admitted = active + completed`;
- signal compliance, cycle timing and amber dilemma;
- junction structure, concurrency and `entryStatus` cases;
- queue formation and dissipation;
- import/export round trip and tampering;
- analytics identities and histograms;
- lane-vs-mixed comparison;
- density performance.

These are **verification** results, not calibration. **[O]**

### 10.2 Example comparison

All ten runs use identical geometry, demand, composition, fleet, dimensions, signals, seed and duration; only lateral mode changes. The full table is in [PROGRESS.md](PROGRESS.md) and [VISSIM-Technical-Report.md](VISSIM-Technical-Report.md). Key values:

| Scenario | Mixed completed | Lane completed | Mixed mean delay s | Lane mean delay s |
|---|---:|---:|---:|---:|
| Mixed urban road | 194 | 167 | 5.67 | 17.30 |
| Signalised crossing | 131 | 129 | 16.49 | 24.97 |
| Peak hour | 197 | 158 | 14.19 | 24.01 |
| Roadside works | 82 | 42 | 21.11 | 7.78 (42 completions) |
| Mode comparison | 196 | 147 | 15.59 | 27.83 |

All runs: collisions 0, boundary violations 0, non-finite states 0, red stop-line violations 0, `maxSpeedRatio = 1.000`. These are synthetic regression values. They show that the comparison is internally consistent; they do not show which mode is more realistic. **[O]**

### 10.3 Browser smoke test

Headless Chrome passed 45/45 checks, including run/pause/resume to 240 s, final metrics, CSV, comparison, inspectors, persistence, import/export and error handling. This verifies the UI wiring, not the traffic model. **[O]**

## 11. Field validation protocol

### 11.1 Site and period

Select a site with:

- a clear network boundary and a manageable number of movements;
- a signal log or observable controller timing;
- video coverage of approaches and the junction;
- a representative weekday peak and off-peak;
- a separate day for validation.

Record weather, incidents, roadworks and enforcement activity. Exclude periods with unusual events unless the scenario explicitly models them.

### 11.2 Measurements

| Measure | Method | Aggregation |
|---|---|---|
| Classified counts | Manual/video counting or automatic classifier with audit | 15 min |
| Turning movements | Approach and exit counts | 15 min |
| Trajectories | Video tracking, calibrated homography | 0.1–1 s |
| Speed | Trajectory or radar | Distribution by class |
| Travel time | Plate matching or Bluetooth/Wi-Fi with privacy review | 15 min |
| Queue | Video tail tracking | 1 s or cycle |
| Signal | Controller log or video | Cycle |
| Gap acceptance | Video coding | Event |

### 11.3 Sample size and replication

Use at least 10–20 seeds per scenario for screening, more if the between-seed variance is large. For a paired comparison, use the same seeds for both alternatives. Report the mean, standard deviation and 95% confidence interval. Do not choose a single run because it matches the field best. **[L/I]**

### 11.4 Warm-up and horizon

Choose the warm-up from observed stabilization, not from a default. Report the warm-up and the evaluation window. If the network starts empty, a long warm-up may be needed to fill the network; if it starts from a measured state, say so. The browser examples start empty, so their early minutes are a fill transient. **[O/I]**

### 11.5 Acceptance criteria (proposed)

These are proposed criteria for a future study, not results:

| Measure | Proposed criterion | Note |
|---|---|---|
| GEH by movement | ≥ 85% of cells < 5; no cell > 10 | Agree cells and intervals first |
| Total flow | Within 5% of observed | Check class and movement totals |
| Mean travel time | Within 10% or 1 min | Report direction and period |
| Queue length | Within 15% or 10 m | Report definition and percentile |
| Speed distribution | KS test not rejected at 5% | Or compare mean and 85th percentile |
| Filtering rate | Within 20% of observed | If trajectory data available |
| Red-light compliance | Within observed range | Do not assume zero |

The criteria should be tightened or relaxed only with a documented reason. A model that fails one measure may still be useful for another question, but the failure must be reported. **[L/I]**

## 12. Threats to validity

1. **Geometry error** — a wrong width or stop line can dominate behaviour.
2. **Demand error** — under-counting a movement biases every downstream measure.
3. **Class misclassification** — two-wheelers and autos are easy to confuse in low-resolution video.
4. **Time synchronization** — camera clocks and controller clocks drift.
5. **Warm-up** — a fill transient can look like congestion.
6. **Single-site transfer** — parameters fitted in Mumbai may not apply in Chennai or Delhi.
7. **Model structure** — IDM with continuous lateral logic is not Wiedemann; a good fit on one measure does not make it equivalent.
8. **Seed selection** — choosing a favourable seed inflates apparent accuracy.
9. **Unmodelled actors** — pedestrians, buses and parked vehicles can change capacity.
10. **Definition drift** — queue, delay and occupancy definitions must be fixed before comparison.

## 13. Reporting checklist

- [ ] Scenario name, version, seed(s), duration and warm-up.
- [ ] Engine/model version and parameter file.
- [ ] Geometry and control source.
- [ ] Demand, composition and route source.
- [ ] Calibration dataset, period and exclusions.
- [ ] Validation dataset, period and exclusions.
- [ ] GEH, MAE, RMSE, bias by measure and movement.
- [ ] Queue and travel-time distributions, not only means.
- [ ] Number of replications and confidence intervals.
- [ ] Failed criteria and plausible causes.
- [ ] Differences from Vissim or other models, if compared.
- [ ] Data availability and privacy constraints.

## 14. References

1. Manjunatha, P., Mathew, T. V., & Vortisch, P. (2013). *Methodology for the Calibration of VISSIM in Mixed Traffic*. TRB. https://www.researchgate.net/publication/281290567_Methodology_for_the_Calibration_of_VISSIM_in_Mixed_Traffic
2. Siddharth, S. M. P., & Ramadurai, G. (2013). *Calibration of VISSIM for Indian Heterogeneous Traffic Conditions*. https://doi.org/10.1016/j.sbspro.2013.11.131
3. Chennai trajectory data study. https://toledo.net.technion.ac.il/files/2014/10/TRB_TrajectoryData_010814.pdf
4. *Motorized two-wheeler filtering manoeuvres*. https://www.sciencedirect.com/science/article/pii/S0386111223000250
5. Kanagaraj, V., & Treiber, M. (2018). *Self-driven particle model for mixed traffic*. Physica A. https://www.sciencedirect.com/science/article/pii/S0378437118306356
6. *Occupancy-time based passenger car equivalents at unsignalised intersections in India*. https://www.researchgate.net/publication/324125334_Occupancy_Time-Based_Passenger_Car_Equivalents_at_Unsignalized_Intersections_in_India
7. CSIR-CRRI. *Indo-HCM*. https://crridom.gov.in/en/indian-highway-capacity-manual
8. Indian Roads Congress. *IRC 106*. https://law.resource.org/pub/in/bis/irc/irc.gov.in.106.1990.pdf
9. Indian Roads Congress. *IRC 86*. https://law.resource.org/pub/in/bis/irc/irc.gov.in.086.2018.pdf
10. MoRTH. *GSR 414(E)*. https://morth.nic.in/sites/default/files/notifications_document/GSR%20414%28E%29-dated-26th-June-2020-regardind-dimension-of-vehicles-new.pdf
11. WSDOT. *Traffic Operations VISSIM Protocol*. https://wsdot.wa.gov/sites/default/files/2021-03/TrafficOps-VISSIM-Protocol.pdf
12. FHWA. *Traffic simulation calibration guidance*. https://highways.dot.gov/media/88726
13. Delhi bus stops. https://www.sciencedirect.com/science/article/pii/S2046043016300946
14. Roadside friction. https://www.sciencedirect.com/science/article/pii/S2213624X18302049
15. PTV Vissim tutorial, manual and FAQ, as cited in [VISSIM-Technical-Report.md](VISSIM-Technical-Report.md).
