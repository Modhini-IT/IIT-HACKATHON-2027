# Indian mixed traffic — observations, evidence and model requirements

**Version 1.0 · 20 December 2026 · D:/VSSIM**

This document reviews the characteristics of Indian urban traffic that matter for microscopic simulation, separates published evidence from design inference, and states the requirements used by the browser simulator in this workspace. It does not claim to represent “Indian driving” with a single parameter set. The evidence classes are the same as in [VISSIM-Technical-Report.md](VISSIM-Technical-Report.md): **O** observed here, **D** documented by PTV, **L** independent literature/standards, **I** inferred or unverified.

> **Scope limit.** No field survey, number-plate survey, trajectory extraction or local calibration was performed for this project. The values in the browser fleet are synthetic defaults. Published studies are used to motivate model structure and measurement, not to assert that the browser reproduces a particular city.

## 1. What “mixed traffic” means technically

A lane-based model assigns each vehicle to a lane and a single leader. Indian urban traffic frequently violates both assumptions: vehicles of very different sizes share the carriageway, lateral position is only loosely related to painted markings, and a faster two-wheeler may pass between or beside cars without a lane change in the lane-based sense. A model therefore needs at least:

1. **Physical footprints** — length and width, not only a car-equivalent unit.
2. **Continuous lateral position** — a vehicle can occupy an offset that is not a lane centre.
3. **Multiple neighbours** — a leader ahead and a lateral neighbour can both constrain motion.
4. **Gap acceptance** — filtering and junction entry depend on lateral and longitudinal gaps, not only on headway to one leader.
5. **Heterogeneous behaviour** — two-wheelers, autos, cars and heavy vehicles differ in acceleration, desired speed, clearance and compliance.
6. **Road-space constraints** — narrow carriageways, encroachments, parked vehicles, bus stops and work zones reduce effective width.
7. **Control and priority** — signals, unsignalised junctions, pedestrians and curbside activity interact.

These are model requirements, not a complete behavioural theory. The literature supports the direction of each requirement; it does not supply a universal parameter set. **[L/I]**

## 2. Fleet composition and dimensions

Indian traffic includes bicycles, motorcycles and scooters, auto-rickshaws, hatchbacks, sedans, SUVs, light commercial vehicles, buses and trucks. The browser uses nine editable classes. The default dimensions are:

| Class | Length m | Width m | Desired km/h | Typical role |
|---|---:|---:|---:|---|
| Bicycle | 1.8 | 0.6 | 18 | Short trips, curb-side movement, high lateral flexibility |
| Motorcycle | 2.0 | 0.8 | 53 | High filtering propensity, small footprint |
| Auto-rickshaw | 2.6 | 1.3 | 39 | Intermediate public transport, moderate speed |
| Hatchback | 3.7 | 1.6 | 54 | Private car |
| Sedan | 4.5 | 1.8 | 58 | Private car |
| SUV | 4.8 | 1.9 | 58 | Private car, larger footprint |
| LCV | 5.5 | 2.0 | 46 | Goods and service trips |
| Bus | 12.0 | 2.5 | 40 | Public transport, large footprint and dwell needs |
| Truck | 10.0 | 2.5 | 38 | Goods, low acceleration |

The dimensions are editable scenario inputs. They are not legal limits and not measured fleet means. Indian regulations distinguish vehicle categories and allowable dimensions; a legal maximum cannot supply the observed distribution of lengths, widths, loads and effective clearances. The occupancy-time PCU study tabulates dimensions for its own sample. For field work, measure effective width including bodywork, carried loads and lateral clearance, then fit separate margins by class and site. **[L/O]**

### 2.1 Why width matters more than length in mixed traffic

For parallel footprints, the necessary cross-section is

```text
W_required = Σ w_i + Σ g_i + b_left + b_right
```

where `w_i` is the effective width of vehicle `i`, `g_i` the gap between adjacent vehicles and `b` the edge buffers. At a relative heading `θ`, a rectangle projects

```text
w_projected = w·|cos θ| + L·|sin θ|
```

across the road. A long bus therefore loses usable clearance even at a small steering angle. In a taper, evaluate the narrowest section along the planned footprint. An auto-rickshaw fits fewer gaps than a motorcycle of the same lateral preference. This is a geometric inference, not a behavioural calibration. **[I/L]**

```text
edge  0.4 | sedan 1.8 | 0.4 | bike 0.8 | 0.4 | auto 1.3 | 0.4 | bike 0.8 | 0.7  edge
                                   total 7.0 m
```

The example is illustrative. It shows that a 7 m carriageway can hold several small vehicles side by side while a bus and a truck cannot pass without using the opposing side or waiting.

## 3. Longitudinal behaviour

### 3.1 Heterogeneity

A motorcycle can accelerate and brake much harder than a loaded truck. A cycle-rickshaw or auto-rickshaw may have a lower desired speed. A bus has long dwell times at stops. Treating all vehicles as passenger cars with a single desired-speed factor loses these differences. The browser therefore exposes class-specific acceleration, comfortable and emergency braking, reaction time, desired speed and driver variation. **[O/I]**

The Mumbai calibration study reports class-specific Wiedemann 99 parameters. Its Table 2 values are reproduced here to show the direction and magnitude of class differences; they are not defaults for this browser engine. **[L]**

| Parameter | Reported default | Two-wheeler | Three-wheeler | Car/LCV | Bus/HCV |
|---|---:|---:|---:|---:|---:|
| `CC0` (m) | 1.50 | 0.47 | 1.00 | 1.20 | 2.00 |
| `CC1` (s) | 0.90 | 0.43 | 1.20 | 0.81 | 0.94 |

The two-wheeler values imply a much shorter safety distance at the same speed. The three-wheeler has a longer time headway than the car in this study. These are site-specific findings; transferring them to another city without recalibration would be unjustified.

### 3.2 Queue discharge and start-up

At a signal, the first few vehicles experience start-up lost time; subsequent vehicles discharge at a saturation headway. Heterogeneous fleets produce a distribution of headways, and the order of classes in the queue matters. A long bus behind a motorcycle can discharge more slowly than the reverse order. The browser models individual acceleration and reaction, so queue discharge emerges from the fleet mix and signal timing rather than from a fixed saturation-flow input. It does not model a separate start-up lost-time parameter. **[O/I]**

Useful field measures:

- start-up lost time (s) for the first 3–5 vehicles;
- saturation headway (s) by position and class;
- queue spacing (m) by class;
- discharge rate (veh/h) over the green;
- probability of a vehicle not clearing on amber.

## 4. Lateral behaviour and filtering

### 4.1 Evidence

Chennai video-trajectory research examines longitudinal and lateral motion, speed and acceleration for mixed traffic. Filtering research identifies lateral gap and relative speed as relevant variables for two-wheeler manoeuvres. Kanagaraj and Treiber couple longitudinal and lateral motion and discuss optional marking fields for Indian trajectories. These studies support continuous lateral freedom as a model requirement; they do not establish a single behavioural law. **[L]**

### 4.2 Model implications

A filtering model needs:

1. **Candidate gaps** — left, right and ahead, including gaps between two larger vehicles.
2. **Lateral clearance** — half widths plus side margins, not a fixed lane width.
3. **Closing-speed check** — a gap that is safe at low speed may be unsafe when the ego closes quickly on a slower leader or a follower closes on the ego.
4. **Swept footprint** — the path between the current and target offsets must be clear, not only the final position.
5. **Boundary** — the local carriageway width, median and taper limit the usable offset.
6. **Fallback** — if no safe candidate exists, hold and stop rather than overlap.

The browser implements these steps. The lateral clearance in gap selection is

```text
sep = (w_ego + w_other)/2 + max(side_ego, side_other) + 0.2
```

and candidates are placed at `d_other ± sep + 0.12`. For two default sedans this is 2.25 m; the unit-test fixture with a 0.12 m side gap gives 2.12 m. A candidate is rejected when it overlaps a neighbour's lateral corridor within the stopped gap, or when the lateral sweep crosses a corridor without enough time separation. **[O]**

### 4.3 Filtering is not free capacity

Filtering can reduce delay for two-wheelers without increasing the number of completed trips on a short corridor. In the browser filtering test (180 s, 380 m × 7 m), continuous mode produced 47 completed trips and 13 active vehicles, mean delay 4.17 s, lateral SD 1.76 m and 1,503 motorcycle-overtake pair-ticks; lane mode also produced 47 completed and 13 active, but mean delay was 6.68 s and there were zero overtakes. The equal completion count is a useful caution: lateral freedom changes the distribution of delay and the visual pattern, but throughput is constrained by the downstream bottleneck and the arrival rate. **[O]**

## 5. Junctions, signals and priority

### 5.1 Unsignalised junctions

At an unsignalised junction, right-of-way depends on priority, approach speed, distance to the conflict and the accepted gap. A simple rule is: a vehicle yields if a higher-priority vehicle's time-to-line is below a threshold. The browser uses

```text
yield if otherDist / max(other.speed, 2.5) < accept + 0.8
```

with road priority, then distance-to-line, then vehicle ID as tie-breakers. This is transparent but not a general conflict-area solver. Field work should record offered, accepted and rejected gaps by movement, approach speed and vehicle class. **[O/L]**

### 5.2 Signalised junctions

Indian signalised intersections often have heterogeneous discharge, two-wheeler filtering to the front, and incomplete compliance. The browser's fixed-time signal uses two groups, amber and all-red. It models a stopping-distance dilemma at amber and a hard stop at red. It does not model detector actuation, adaptive control, police-manual control or pedestrian phases. **[O/I]**

A mixed-traffic signal study should measure:

- arrival and discharge counts by movement and class;
- saturation headway and start-up lost time;
- red-light and amber compliance;
- queue length in metres and vehicles;
- filtering to the stop line;
- pedestrian and cyclist conflicts.

### 5.3 Roundabouts

Roundabouts require circulating priority and entry gap acceptance. The browser does not implement a roundabout object. A ring of roads can be drawn, but the movement logic will not reproduce circulating yield behaviour. This is a documented gap, not a hidden feature. **[O]**

## 6. Passenger car units and capacity

Passenger car units scale a mixed flow:

```text
q_PCU = Σ q_i · p_i
```

The factor `p_i` depends on facility, mix, direction, control and operating regime. A crossing occupancy-time ratio and a midblock speed-area equivalence answer different questions. IRC 106 and IRC 86 provide urban capacity and geometry guidance; Indo-HCM provides a national framework. The occupancy-time PCU study illustrates a measurement-based approach at unsignalised intersections. This project supplies no universal PCU factors and does not convert its outputs to PCU. **[L]**

| Context | What a PCU factor may represent | Caution |
|---|---|---|
| Midblock | Space/speed equivalence | Depends on mix and speed |
| Signalised approach | Queue discharge equivalence | Depends on position and class |
| Unsignalised crossing | Occupancy-time equivalence | Depends on conflicting flow |
| Roundabout | Entry capacity equivalence | Depends on circulating flow |

Retain classified counts when no defensible coefficient is available. A single PCU value for “Indian traffic” is not a calibration.

## 7. Road space, curbside activity and pedestrians

Indian urban roads often carry activity beyond moving vehicles: parked cars, buses stopping, vendors, pedestrians, animals, construction and encroachments. These reduce effective width and create friction. The browser can represent a static obstacle with a footprint, but not a dynamic bus stop, pedestrian stream or delivery event. **[O/L]**

Field questions:

- How often is the curb lane blocked, for how long, and by what?
- Does a bus stop create a moving bottleneck or a queue?
- Do pedestrians cross at unsignalised locations, and what gaps do they accept?
- How do parked vehicles change the effective width for filtering?
- Do work zones shift the lateral distribution permanently or only locally?

Delhi bus-stop and roadside-friction studies provide useful entry points. They do not supply transferable parameters for another city. **[L]**

## 8. Data collection and calibration transfer

### 8.1 Data types

| Data | Use | Minimum quality check |
|---|---|---|
| Classified counts | Demand, composition, movement splits | 15-min totals, camera time sync |
| Trajectories | Speed, acceleration, lateral position, gaps | Calibration of image coordinates, tracking accuracy |
| Signal logs | Cycle, green, amber, offset | Controller clock and phase labels |
| Travel times | Validation | Same route definition and time window |
| Queue observations | Queue length/spillback | Tail location and class count |
| Gap acceptance | Priority rules | Offered/accepted/rejected by movement |

### 8.2 Site selection

Chennai, Mumbai and Delhi provide the main site-specific references in this project. They differ in geometry, fleet mix, control and driving culture. A parameter set fitted in Mumbai should not be applied to Chennai or Delhi without testing. Independent observations would be required before applying parameters in Bengaluru or Hyderabad. **[L/I]**

### 8.3 Staged calibration

1. Fix geometry, lane widths, road lengths and signal timings from drawings and logs.
2. Fit demand and composition to classified counts.
3. Fit route/movement splits.
4. Fit car-following to saturation flow, queue spacing and speed profiles.
5. Fit lateral behaviour to filtering rates and offset distributions.
6. Validate on a holdout day with independent counts, travel times and queues.

Use GEH, MAE and RMSE as aggregate measures; report the interval, sample size and warm-up. Use multiple seeds and paired comparisons. Do not tune a parameter to a single queue snapshot. The full protocol is in [Calibration-and-Validation.md](Calibration-and-Validation.md). **[L/I]**

## 9. Requirements for the browser model

| ID | Requirement | Status in this project |
|---|---|---|
| R1 | Nine vehicle classes with editable dimensions and behaviour | Implemented |
| R2 | Continuous lateral position and road boundaries | Implemented |
| R3 | Heterogeneous desired speed and driver variation | Implemented |
| R4 | Filtering with lateral gap and closing-speed checks | Implemented |
| R5 | Collision prevention with swept footprints | Implemented, with guard fallback |
| R6 | Signalised and unsignalised junction logic | Implemented for fixed-time and priority rules |
| R7 | Obstacles and effective-width reduction | Implemented for static obstacles |
| R8 | Deterministic seeded demand and conservation | Implemented |
| R9 | Lane-bound comparison on identical inputs | Implemented |
| R10 | Pedestrians, buses, parking and curbside dynamics | Not implemented |
| R11 | Roundabouts and general conflict areas | Not implemented |
| R12 | Field calibration and validation | Not performed |

## 10. What this project does not claim

- It does not claim that the nine classes or their defaults are a representative Indian fleet.
- It does not claim that IDM with synthetic parameters reproduces Wiedemann or observed Indian car-following.
- It does not claim that the junction rules are a general representation of Indian priority behaviour.
- It does not claim that the comparison results are field-validated; they are synthetic regression evidence.
- It does not claim a universal PCU factor or a single “Indian driving style”.

The value of the browser workbench is transparency: every parameter, rule and test is inspectable, and the lane-bound comparison isolates the effect of lateral freedom on identical demand. That is a useful experimental tool, not a calibrated operational model. **[O/I]**

## 11. References

1. Manjunatha, P., Mathew, T. V., & Vortisch, P. (2013). *Methodology for the Calibration of VISSIM in Mixed Traffic*. TRB. https://www.researchgate.net/publication/281290567_Methodology_for_the_Calibration_of_VISSIM_in_Mixed_Traffic
2. Siddharth, S. M. P., & Ramadurai, G. (2013). *Calibration of VISSIM for Indian Heterogeneous Traffic Conditions*. https://doi.org/10.1016/j.sbspro.2013.11.131
3. Chennai trajectory data study. https://toledo.net.technion.ac.il/files/2014/10/TRB_TrajectoryData_010814.pdf
4. *Motorized two-wheeler filtering manoeuvres*. https://www.sciencedirect.com/science/article/pii/S0386111223000250
5. Kanagaraj, V., & Treiber, M. (2018). *Self-driven particle model for mixed traffic*. Physica A. https://www.sciencedirect.com/science/article/pii/S0378437118306356
6. Mukhopadhyay et al. *Signalised road intersection modelling*. https://ece.iisc.ac.in/~anurag/papers/anurag/mukhopadhyay-etal16signalised-road-intersection-modeling_ieee-tr-its_accepted_03Feb2017.pdf
7. *Occupancy-time based passenger car equivalents at unsignalised intersections in India*. https://www.researchgate.net/publication/324125334_Occupancy_Time-Based_Passenger_Car_Equivalents_at_Unsignalized_Intersections_in_India
8. CSIR-CRRI. *Indo-HCM*. https://crridom.gov.in/en/indian-highway-capacity-manual
9. Indian Roads Congress. *IRC 106 — Urban capacity*. https://law.resource.org/pub/in/bis/irc/irc.gov.in.106.1990.pdf
10. Indian Roads Congress. *IRC 86 — Urban geometry*. https://law.resource.org/pub/in/bis/irc/irc.gov.in.086.2018.pdf
11. MoRTH. *GSR 414(E) — Vehicle dimensions*. https://morth.nic.in/sites/default/files/notifications_document/GSR%20414%28E%29-dated-26th-June-2020-regardind-dimension-of-vehicles-new.pdf
12. Delhi bus stops. https://www.sciencedirect.com/science/article/pii/S2046043016300946
13. Roadside friction. https://www.sciencedirect.com/science/article/pii/S2213624X18302049
14. Indo-HCM snippets. https://crridom.gov.in/sites/default/files/files/Indo-HCM%20Snippets.pdf
15. PTV Vissim tutorial and manual, as cited in [VISSIM-Technical-Report.md](VISSIM-Technical-Report.md).
