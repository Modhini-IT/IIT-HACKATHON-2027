# PTV Vissim — technical report for mixed-traffic microsimulation

**Version 1.0 · 20 December 2026 · D:/VSSIM**

This report explains the public technical basis of PTV Vissim, the engineering workflow it exposes, the equations that are publicly documented, the calibration and validation problem, and the independent browser simulator delivered in this workspace. It is a technical reference and an evidence audit, not a claim of access to PTV's source code, private data structures or a licensed desktop installation.

> **Non-claims.** No running Vissim desktop instance was inspected for this project. No proprietary Vissim code was copied, decompiled or bypassed. The browser simulator is not a reimplementation of Vissim and does not reproduce its numerical results. “Vissim” is a trademark of PTV Group; this report is independent.

## 0. Evidence classification

Every material claim is tagged with one of four evidence classes. The classification is deliberately conservative: a vendor statement remains a statement even when it is credible, and an analyst reconstruction remains an inference even when it is plausible.

| Code | Class | Meaning | Typical sources in this project |
|---|---|---|---|
| **O** | Observed | Reproduced by a command, test, browser run or direct file inspection in this workspace | `node --test`, headless Chrome smoke test, `REA-evidence/` captures, source code |
| **D** | Documented | Explicitly stated in public PTV material (product page, FAQ, manual, tutorial, release notes) | PTV tutorial, manual 4.10, FAQ, 2025 material |
| **L** | Literature | Independent peer-reviewed research, standards or public guidance | Mumbai calibration, Chennai trajectories, filtering studies, IRC, Indo-HCM, FHWA |
| **I** | Inferred / unverified | Analyst reconstruction, a design decision, or a claim that could not be tested here | Vissim internals, scheduler, data schema, exact equivalence, unobserved desktop behaviour |

The evidence boundary matters. A public tutorial can establish the documented order of engineering actions; it cannot establish the private solver's algorithm. A browser test can establish that this project's engine conserves vehicles and avoids body overlap; it cannot establish field validity. Calibration and validation are treated separately in [Calibration-and-Validation.md](Calibration-and-Validation.md).

## 1. Executive summary

PTV Vissim is a microscopic, multimodal traffic simulation package. Its public documentation describes a network of directed links, lane connectors, vehicle types and compositions, route decisions, driver behaviour models (notably Wiedemann 74 and 99), signal controllers and priority rules, and evaluation objects such as detectors, travel-time sections and node results. PTV also offers mesoscopic and hybrid execution, COM automation, driving-simulator coupling and network exchange formats. **[D]**

The engineering workflow is more stable than any single numerical coefficient. Geometry defines possible movements; demand defines who arrives; routing decides where they go; behaviour decides how they follow, change lanes and accept gaps; control decides who may enter a conflict area; evaluation decides what is measured. This report uses that workflow as its organising structure. The internal class hierarchy, scheduler, persistence format and exact solver remain unknown. **[I]**

The independent simulator in this workspace implements a different, transparent model: nine vehicle classes with physical footprints, continuous lateral offsets, IDM-style longitudinal acceleration, rate-limited lateral motion, swept separating-axis collision checks, movement-level junction conflicts, fixed-time signals, unsignalised priority and gap acceptance, deterministic seeded demand, and a lane-bound comparison mode that shares every input except lateral freedom. It is a browser workbench for exploring mixed-traffic hypotheses, not a Vissim substitute. **[O]**

Verified results in this workspace (240 s, identical inputs, only lateral mode changed) include 194 completed trips in continuous mode versus 167 in lane-bound mode on the default example, and 131 versus 129 on the signalised four-way example. The full ten-run comparison is in section 14. All runs had zero body overlaps, zero boundary escapes, zero non-finite states, zero red stop-line violations and a maximum speed ratio of 1.000. **[O]**

## 2. Product scope and execution modes

PTV describes Vissim as software for microscopic multimodal traffic analysis, covering corridors, intersections, public transport and interacting road users. The product page and tutorial are the main public sources used here. **[D]** The package family also includes pedestrian simulation (Viswalk), mesoscopic and hybrid methods, and interfaces for automation and network exchange. **[D]**

| Mode | Representation | Typical use | Evidence |
|---|---|---|---|
| Microscopic | Individual vehicles and drivers, car-following and lateral behaviour, signal and priority interaction | Queue discharge, filtering, junction design, emission and safety studies | **D** product page, tutorial, manual |
| Mesoscopic | Event-based or coarser flow representation; PTV describes it as event based | Larger networks where individual lane detail is less important | **D** PTV hybrid article |
| Hybrid | Detailed micro areas embedded in a mesoscopic surrounding network, with consistency at the boundary | Corridor or district studies that need local detail without modelling every lane | **D** PTV hybrid article |

The choice of scale is a modelling decision, not a quality ranking. A capacity question at a signalised intersection usually needs individual footprints, arrival order and lane/connector geometry. A diversion study over a district may be dominated by travel costs and queue storage rather than by the detailed car-following law. Mixing scales introduces boundary bookkeeping: route costs, transition queues and vehicle counts must remain consistent when a vehicle crosses from one representation to another. **[D/I]**

```mermaid
flowchart LR
  A[Study question] --> B{Required resolution}
  B -->|Vehicle interactions| C[Microscopic model]
  B -->|Network flows| D[Mesoscopic model]
  B -->|Both| E[Hybrid model]
  C --> F[Links, connectors, behaviour, control]
  D --> G[Demand, routes, costs, queues]
  E --> H[Micro area + meso surroundings]
  F --> I[Evaluation and comparison]
  G --> I
  H --> I
```

## 3. Conceptual architecture

The public object model can be reconstructed from the tutorial, manual and FAQ. The following diagram is an analyst reconstruction of documented user-facing objects; it is not a claim about PTV's internal classes. **[D/I]**

```mermaid
flowchart TB
  subgraph Network
    N[Nodes] --> L[Directed links]
    L --> LN[Lanes and widths]
    LN --> C[Lane connectors]
    L --> SC[Speed controls]
  end
  subgraph Demand
    VT[Vehicle types] --> CO[Compositions]
    CO --> IN[Inputs and volumes]
    IN --> RD[Routing decisions]
    RD --> RT[Routes and partial routes]
  end
  subgraph Behaviour
    CF[Car-following: Wiedemann 74/99]
    LC[Lane change and lateral behaviour]
    GA[Gap acceptance and priority]
  end
  subgraph Control
    SG[Signal groups]
    PR[Programs and intergreens]
    HD[Signal heads]
    CA[Conflict areas]
  end
  subgraph Evaluation
    DT[Detectors]
    TT[Travel-time sections]
    ND[Node and movement results]
    QL[Queues and delays]
  end
  L --> CF
  C --> GA
  RD --> CF
  SG --> PR --> HD --> C
  CA --> GA
  CF --> DT
  LC --> DT
  GA --> ND
  DT --> TT
  DT --> QL
```

| Object | Documented role | What this project can verify | Evidence |
|---|---|---|---|
| Node | Junction or endpoint that connects links | Tutorial shows nodes and junction editing; the browser engine uses nodes as geometric endpoints and junction identities | **D/O** |
| Link | Directed roadway with lanes, width, speed and shape | Tutorial and manual; browser roads are directed, metric, with start/end widths and optional bend | **D/O** |
| Connector | Lane-to-lane or link-to-link path that defines a permitted movement | Tutorial pp. 6–14; browser compiles movements from incoming/outgoing road pairs | **D/O** |
| Vehicle type | Dimensions, performance, desired speed and behaviour attributes | Tutorial and manual; browser fleet has nine editable classes | **D/O** |
| Composition | Weighted share of vehicle types in a flow | Tutorial p. 18; browser route composition sums to 100% | **D/O** |
| Routing decision | Point where demand is split among destinations | Tutorial pp. 17–18 and 67–70; browser uses explicit road sequences rather than decision weights | **D/O** |
| Signal controller | Groups, programs, intergreens, heads and stop lines | Tutorial pp. 25–29; browser supports one fixed-time two-group signal per node | **D/O** |
| Priority rule / conflict area | Right-of-way at unsignalised conflicts | FAQ and tutorial pp. 30–31; browser uses road priority, FCFS tie-break and gap acceptance | **D/O** |
| Evaluation object | Detector, travel-time section, node, queue counter or area | Tutorial pp. 71–75; browser reports network and class metrics, not user-drawn evaluation areas | **D/O** |

The diagram is a workflow model. It says nothing about how Vissim stores objects, schedules updates, generates random numbers or resolves simultaneous conflicts. Those remain **I**.

## 4. Network representation

### 4.1 Links, lanes and geometry

Vissim networks are built from directed links. A link carries a number of lanes, a width, a speed limit and shape geometry. Connectors join selected lanes or lane ranges and define which turns are physically possible. A geometric crossing without a connector is not a permitted movement. This separation between “the lines cross” and “the movement exists” is one of the most important modelling lessons in the public tutorial. **[D]**

The tutorial uses links with different lane counts and joins them with connectors; it also shapes turn paths and sets approach constraints. A lane restriction can be tied to an emergency stopping distance. These are user-facing operations. The browser implementation deliberately follows the same conceptual separation: roads are directed; movements are compiled per incoming→outgoing pair; a movement exists only if both roads meet at a node. **[D/O]**

| Concept | Vissim (documented) | Browser implementation (observed) |
|---|---|---|
| Direction | Directed links | Directed roads from `from` to `to` |
| Width | Link width, lane geometry | `width`, `endWidth`, optional median, 2–20 m |
| Shape | Polyline/shape points | Straight chord plus signed bend offset (≤22% of chord) |
| Lanes | 1..n lanes, lane-specific connectors | 1–4 lanes; lane centres in lane mode, markings in mixed mode |
| Movement | Connector defines permitted turn | Incoming→outgoing pair compiled into a 25-sample connector |
| Junction | Node with conflict areas/priority | Node with movement table and conflict zones |
| Units | Metric project units | Metres, seconds, km/h internally converted to m/s |

### 4.2 Road coordinate system

The browser engine uses a Frenet-like road coordinate: `s` is arc length along the road centreline and `d` is a signed lateral offset to the screen-right normal of travel. The world pose is

```text
P(s, d) = C(s) + d · N(s)
heading(s, d) = atan2(dy/ds, dx/ds) + steering
```

where `C(s)` is the centreline and `N(s)` is its normal. For a two-way pair, the offset is shifted by `(w + median)/2` so that the two directions occupy separate carriageways. The lane-bound mode pins `d` to lane centres; the continuous mode lets `d` vary within the local width limits. This is an independent design choice, not a Vissim coordinate specification. **[O/I]**

### 4.3 Connectors and turn geometry

The browser connector is a cubic Hermite-like curve between the trimmed ends of two roads:

```text
B(t) = (1−t)³ A + 3(1−t)² t C + 3(1−t)t² E + t³ B
C = A + k·T_A,  E = B − k·T_B,  k = 0.39·|B−A|
```

`A` and `B` are the trimmed endpoints, `T_A` and `T_B` are the road tangents, and `t` is the normalized connector fraction. The connector is sampled 25 times for conflict detection. The turn angle is the heading change between the outgoing tangent and the incoming tangent. A movement is treated as “straight” when `|Δheading| < 0.2 rad`; turn-speed limits are applied at 0.25 and 0.5 rad. **[O]**

### 4.4 Junctions and conflict zones

At a node, every incoming road is paired with every outgoing road. Each pair becomes a movement. Two movements conflict when any sampled connector points come within `MOVEMENT_CLEARANCE = 3.2 m`. The closest pair of samples defines the crossing fraction, and the last sample inside the clearance radius defines the end of the conflict zone. This is a geometric approximation, not a swept-area proof. **[O/I]**

The junction record also stores:

- `sameOrigin`: movements that share an incoming road;
- `sameDestination`: movements that merge into the same outgoing road;
- `conflicts`: a map from the other movement to crossing fractions and clearance distance.

These sets drive the admission rules in section 8. The browser uses one movement table per node; Vissim exposes conflict areas and priority rules as editable objects, which is a richer and more general representation. **[D/O]**

## 5. Demand, fleet and routing

### 5.1 Vehicle types and dimensions

A Vissim vehicle type carries dimensions, performance, desired speed distribution and behaviour parameters. The tutorial and manual show type editing and composition. The browser fleet is an editable nine-class table: bicycle, motorcycle, auto-rickshaw, hatchback, sedan, SUV, LCV, bus and truck. Each class has length, width, desired speed, acceleration, comfortable and emergency braking, reaction time, stopped gap, side gap, lateral agility, merge acceptance, aggressiveness and driver variation. **[D/O]**

| Class | Length m | Width m | Desired km/h | a m/s² | b m/s² | Emergency m/s² | Reaction s | Gap m | Side m | Agility m/s | Accept s | Aggression | Variation % |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Bicycle | 1.8 | 0.6 | 18 | 0.9 | 1.5 | 4.0 | 0.90 | 0.60 | 0.14 | 0.75 | 1.00 | 0.40 | 15 |
| Motorcycle | 2.0 | 0.8 | 53 | 2.4 | 2.5 | 7.0 | 0.75 | 0.60 | 0.14 | 1.35 | 0.80 | 0.65 | 18 |
| Auto-rickshaw | 2.6 | 1.3 | 39 | 1.4 | 2.0 | 6.0 | 0.90 | 0.85 | 0.20 | 1.00 | 1.00 | 0.50 | 15 |
| Hatchback | 3.7 | 1.6 | 54 | 1.8 | 2.2 | 7.0 | 1.10 | 1.10 | 0.22 | 0.85 | 1.20 | 0.50 | 12 |
| Sedan | 4.5 | 1.8 | 58 | 1.7 | 2.2 | 7.0 | 1.20 | 1.30 | 0.25 | 0.80 | 1.30 | 0.45 | 12 |
| SUV | 4.8 | 1.9 | 58 | 1.6 | 2.0 | 7.0 | 1.20 | 1.40 | 0.26 | 0.80 | 1.40 | 0.40 | 10 |
| LCV | 5.5 | 2.0 | 46 | 1.25 | 2.0 | 6.0 | 1.30 | 1.50 | 0.28 | 0.70 | 1.50 | 0.40 | 12 |
| Bus | 12.0 | 2.5 | 40 | 0.85 | 1.6 | 5.0 | 1.50 | 1.80 | 0.30 | 0.60 | 1.80 | 0.35 | 8 |
| Truck | 10.0 | 2.5 | 38 | 0.75 | 1.5 | 5.0 | 1.60 | 2.00 | 0.32 | 0.55 | 2.00 | 0.30 | 10 |

These are synthetic, editable defaults. They are informed by the published Indian fleet dimensions and calibration literature, but they are not fitted to a field site. The Mumbai calibration table in section 10 is shown separately and is not the source of these values. **[O/L]**

### 5.2 Composition and demand

A route carries a demand rate in vehicles per hour and a nine-class composition in percent. The engine samples a class from the composition and applies a driver-variation factor to desired speed, acceleration, reaction time, agility, gap and side clearance. The composition must sum to 100% within `1e-6`. Demand is generated by a per-stream credit accumulator:

```text
credit ← credit + rate · Δt / 3600
if credit ≥ 1: emit one vehicle, credit ← credit − 1
```

This produces deterministic, rate-proportional arrivals with seeded class and variation draws. It is not a Poisson process; the public tutorial's random arrivals are a different modelling choice. The browser retains unmet demand in a per-stream `pending` list, so conservation holds even when the entry is blocked. **[D/O]**

| Quantity | Definition in the browser | Notes |
|---|---|---|
| Demand generated | Cumulative vehicles emitted by all streams | Includes vehicles still waiting to enter |
| Admitted | Cumulative vehicles placed on the network | Requires a free footprint at the entry |
| Pending | `generated − admitted` | Backlog outside the network |
| Active | Vehicles currently on the network | `vehicles.size` |
| Completed | Vehicles that reached a route end | Removed after the final crossing |
| Entry volume | `3600 · admitted / time` | veh/h, cumulative |
| Demand rate | `3600 · generated / time` | veh/h, cumulative |
| Exit rate | `3600 · completed / time` | veh/h, cumulative |

Conservation is checked in tests: `generated = admitted + pending` and `admitted = active + completed` at every tick. **[O]**

### 5.3 Routing

Vissim separates inputs from routing decisions. A routing decision can allocate demand to destinations with relative weights; partial routes can change by time interval. The tutorial example uses a west input of 1,000 veh/h with left/through/right weights 1:3:1, which implies expected rates of 200, 600 and 200 veh/h. **[D]**

The browser uses explicit road sequences per route. It does not implement decision weights, partial routes or time-dependent route choice. A user can approximate a split by creating several routes with different rates, but the arrival streams are independent, so the arrival and choice variability differ from a single decision with normalized weights. This is a documented gap, not a claim of equivalence. **[O/I]**

```mermaid
flowchart LR
  A[Input 1000 veh/h] --> B[Routing decision]
  B -->|1/5| C[Left 200 veh/h]
  B -->|3/5| D[Through 600 veh/h]
  B -->|1/5| E[Right 200 veh/h]
```

## 6. Longitudinal behaviour

### 6.1 Wiedemann 74

The public 4.10 manual describes Wiedemann 74 using a desired safety distance of the form

```text
d = ax + (bx_add + bx_mult · z) · √v
```

where `ax` is the average standstill distance in metres, `bx_add` and `bx_mult` are additive and multiplicative safety-distance components, `v` is speed in m/s, and `z` is a driver-dependent value. The manual describes `z` as centred near 0.5 with standard deviation about 0.15 and bounded in [0, 1]. The expression is version-specific and should not be treated as a universal law. **[D]**

| Parameter | Meaning | Illustrative value |
|---|---|---:|
| `ax` | Average standstill distance | 2.0 m |
| `bx_add` | Additive safety-distance component | 2.0 m |
| `bx_mult` | Multiplicative safety-distance component | 3.0 m |
| `z` | Driver variation | 0.5 |
| `v` | Speed | 9 m/s |
| `d` | Resulting desired safety distance | 12.5 m |

The arithmetic is illustrative only: `2 + (2 + 3·0.5)·3 = 12.5 m`. It demonstrates the functional form; it does not establish a calibrated value for any site.

### 6.2 Wiedemann 99

Wiedemann 99 uses a safety-distance relation of the form

```text
d_safe = CC0 + CC1 · v
```

where `CC0` is the standstill separation in metres and `CC1` is the time headway in seconds. Additional parameters control the following process: `CC2` (following-distance variation), `CC3` (entry into following), `CC4` and `CC5` (speed-difference thresholds), `CC6` (speed oscillation with spacing), `CC7` (oscillation acceleration), and `CC8`/`CC9` (acceleration at standstill and at 80 km/h). The parameters interact; fitting only `CC1` to match capacity can leave queue spacing and speed oscillations wrong. **[D]**

| Parameter | Public interpretation | Calibration risk |
|---|---|---|
| `CC0` | Standstill distance | Queue density and stop-line spacing |
| `CC1` | Time headway | Capacity and saturation flow |
| `CC2` | Following-distance variation | Speed and gap oscillation |
| `CC3` | Threshold to enter following | Platoon stability and hysteresis |
| `CC4`, `CC5` | Speed-difference thresholds | Approach/brake transitions |
| `CC6` | Speed oscillation vs spacing | Oscillation amplitude |
| `CC7` | Oscillation acceleration | Comfort and stability |
| `CC8`, `CC9` | Acceleration at standstill / 80 km/h | Start-up and high-speed behaviour |

### 6.3 Psychophysical state machine

Wiedemann's model is psychophysical: the driver moves between free driving, approaching, following and braking as perceived thresholds are crossed. The diagram below is a conceptual reconstruction from the documented model description, not a reproduction of PTV's code. **[D/I]**

```mermaid
stateDiagram-v2
  [*] --> Free
  Free --> Approaching: leader slower and within perception
  Approaching --> Following: gap reaches desired safety distance
  Following --> Braking: gap below critical threshold
  Braking --> Following: gap recovers
  Following --> Free: leader faster or lane change
  Approaching --> Braking: closing speed too high
  Braking --> Approaching: speed difference reduces
```

### 6.4 IDM as a transparent alternative

The browser engine uses an IDM-style acceleration law rather than Wiedemann. The standard IDM form is

```text
s* = s0 + max(0, vT + vΔv / (2√(ab)))
a_IDM = a [1 − (v/v0)^4 − (s*/s)²]
```

where `v` is speed, `v0` desired speed, `Δv = v − v_leader`, `s` bumper-to-bumper gap, `s0` standstill gap, `T` time headway, `a` maximum acceleration and `b` comfortable braking. The browser uses a class-specific gap that includes reaction time and a kinematic braking term:

```text
g* = g0 + max(0, v·T_r + v(v − v_lead)/(2√(a·b)))
a = clamp(a_class [1 − (v/v_desired)^4 − (g*/g)²], −b_emergency, a_class)
```

The acceleration is integrated over `Δt = 0.1 s` with a trapezoidal distance update. The desired speed is the minimum of the road limit, the class desired speed and a turn-speed limit when approaching a junction. This is an independent engineering choice; it is not Vissim's Wiedemann model and must not be presented as such. **[O/I]**

| Feature | Wiedemann 74/99 (documented) | Browser IDM-style (observed) |
|---|---|---|
| Basis | Psychophysical thresholds and perception | Continuous acceleration function |
| Parameters | `ax`, `bx_add`, `bx_mult`, `CC0..CC9` | `a`, `b`, `emergency`, `reaction`, `gap`, desired speed |
| Driver variation | `z` and parameter distributions | Seeded percentage variation |
| Lane context | Lane-based following with lateral rules | Continuous neighbours and gap scoring |
| Calibration status | Vendor model; site calibration required | Synthetic defaults; no field calibration |

## 7. Lateral behaviour, lane changing and mixed traffic

### 7.1 Documented Vissim behaviour

Vissim distinguishes mandatory lane changes (needed to reach a connector or route) from discretionary lane changes (seeking a speed advantage). A lane change requires acceptable front and rear conditions. The manual also exposes desired free-flow lateral position, minimum passing clearance by vehicle class at standstill and at speed, left/right same-lane overtaking permissions and observation of adjacent lanes. Center preference, marking restrictions and narrow links can suppress usable gaps. PTV discusses relaxing lateral constraints for mixed modes. **[D]**

MOBIL is a common transparent lane-change heuristic. Its safety criterion requires the new follower to be able to brake safely:

```text
ã_n ≥ −b_safe
```

and its incentive compares the ego acceleration gain with the politeness-weighted effects on the old and new followers:

```text
Δa_c = (ã_c − a_c) + p[(ã_n − a_n) + (ã_o − a_o)]
accept if Δa_c > Δa_th
```

where `p` is politeness and `Δa_th` a threshold. The browser does not implement MOBIL as a discrete lane-change rule. It uses continuous lateral gap scoring, which is a different model. **[D/L/O]**

### 7.2 Continuous lateral model in the browser

The browser's lateral layer is designed for heterogeneous, non-lane-based traffic:

1. Build a candidate set: current offset, centreline, both usable edges, and positions to the left and right of nearby vehicles.
2. Reject a candidate if its lateral corridor overlaps a nearby vehicle within the stopped gap, or if the lateral sweep crosses a corridor without enough longitudinal/time separation.
3. Score remaining candidates by forward room minus a lateral-travel penalty (modulated by aggressiveness) and a small centre bias.
4. Move toward the target with a rate-limited lateral speed and lateral acceleration.
5. Test the swept footprint against nearby bodies and obstacles using an oriented separating-axis test.
6. If all candidates fail, hold the last safe pose and count a guard fallback.

The lateral clearance used by `gapOptions` is

```text
sep = (w_ego + w_other)/2 + max(side_ego, side_other) + 0.2
```

for two default sedans (`width 1.8 m`, `side 0.25 m`) this gives `sep = 2.25 m`; the unit-test fixture uses `side 0.12 m`, giving `2.12 m`. Candidate offsets are `d_other ± sep + 0.12`. The `clearance()` helper also has a speed term, but `gapOptions` passes the vehicle class (which has no `speed`) as the first argument, so the speed term is zero in this path. The tests encode the actual behaviour. This is an implementation detail worth documenting because it affects filtering capacity. **[O]**

| Component | Browser rule | Effect |
|---|---|---|
| Target selection | Current, centre, edges, both sides of neighbours | Enables filtering without painted lanes |
| Safety | Lateral corridor + closing-speed veto | Prevents side-swipes at selection time |
| Motion | Rate-limited lateral speed and acceleration | Smooth, finite steering |
| Collision | Swept oriented rectangles | Rejects unsafe poses |
| Fallback | Hold and stop, increment guard counter | Last-resort safety |
| Lane mode | Pin `d` to lane centre | Identical geometry and demand, lane-bound behaviour |

### 7.3 Filtering and motorcycle behaviour

Filtering is the manoeuvre in which a smaller vehicle uses a lateral gap between or beside larger vehicles. The research literature identifies lateral clearance and relative speed as relevant variables; it does not support a single “Indian driving style” parameter. The browser allows motorcycles and bicycles to use narrower gaps because their physical width and side clearance are smaller, while buses and trucks require larger gaps. This is a geometric consequence of the footprint model, not a calibrated behavioural law. **[L/O]**

In the dedicated filtering test (180 s, 380 m × 7 m), continuous mode produced 47 completed trips, 13 active, mean delay 4.17 s, lateral SD 1.76 m, 1,503 motorcycle-overtake pair-ticks and 36 motorcycle exits. Lane mode produced 47 completed, 13 active, mean delay 6.68 s, lateral SD 1.43 m and zero overtakes. The equal completion count is a reminder that filtering can change delays and lateral behaviour without changing throughput on a short corridor. **[O]**

## 8. Junctions, signals and priority

### 8.1 Signal control

Vissim's public tutorial shows controllers, signal groups, programs, intergreens, heads and stop lines. Groups share indications; programs sequence them; intergreen constraints separate conflicting grants; heads apply an indication at a physical location. PTV documents fixed-time, actuated and external controller integration. **[D]**

A simple fixed-time cycle with two groups and two clearance intervals is

```text
C = g_A + g_B + 2·Y + 2·AR
```

where `g_A` and `g_B` are green durations, `Y` is amber and `AR` is all-red. The browser uses exactly this structure: `cycle = greenA + greenB + 2·amber + 2`, with one second of all-red after each amber. Group A is the set of incoming roads listed in `first`; all other incoming roads form group B. A road's aspect is green during its group's green, amber during the following amber, and red otherwise. **[O]**

The amber decision is a stopping-distance dilemma:

```text
dist = stop_line − (s + length/2)
stop_distance = v·T_r + v²/(2·b)
if dist ≥ stop_distance: stop
else: proceed
```

A vehicle already past the stop line proceeds. A red aspect always stops at the line. The engine records the aspect when a vehicle crosses a road-record boundary, which can legitimately show “red” for a vehicle that entered during green and crossed the record boundary after the phase changed. Red-light compliance is therefore checked separately at the stop line on every tick (`signalViolations`), not inferred from event aspects. **[O]**

| Control feature | Vissim (documented) | Browser (observed) |
|---|---|---|
| Controller | Signal groups, programs, intergreens | One fixed-time signal per node |
| Groups | Arbitrary group/head assignment | Two groups: `first` vs remaining incoming roads |
| Phases | Green, amber, clearance | Green, amber, 1 s all-red |
| Offset | Program offset | Offset field, modulo cycle |
| Actuation | Detector calls, min/max green, gap-out | Not implemented |
| Coordination | Corridor coordination | Offset only; no corridor optimiser |
| Pedestrian phases | Supported in Viswalk/controllers | Not implemented |

### 8.2 Unsignalised junctions and gap acceptance

At unsignalised junctions, Vissim exposes priority rules and conflict areas. A yielding movement must compare its arrival time with the priority vehicle's crossing and clearance time. The browser approximates this with:

- **Road priority**: higher `priority` wins; if equal, the vehicle closer to the line wins; exact ties use vehicle ID.
- **Time-to-line yield**: if the priority vehicle's `otherDist / max(other.speed, 2.5) < accept + 0.8`, the ego yields.
- **Downstream exit check**: if the outgoing road has no room near the entry, the movement is blocked (`exit`).
- **Movement conflicts**: same movement follows; same origin may run side-by-side only if the movement is straight and no turning path cuts across; same destination merges only after the occupant's rear clears the connector plus gap; crossing conflicts release after the occupant's rear clears the conflict zone.

The gap-acceptance threshold is a class parameter (`accept`, 0.2–5 s). It is a deterministic threshold, not a fitted distribution. The browser does not model pedestrian crossings, roundabout circulating priority or actuated detection. **[O/I]**

```mermaid
flowchart TD
  A[Vehicle approaches junction] --> B{Signal aspect}
  B -->|Red| C[Stop at line]
  B -->|Amber| D{Can stop safely?}
  D -->|Yes| C
  D -->|No| E[Proceed]
  B -->|Green or none| F{Downstream exit free?}
  F -->|No| G[Block: exit]
  F -->|Yes| H{Conflicting occupant?}
  H -->|Same movement| I[Follow or side-by-side if straight]
  H -->|Same origin| J[Origin rule / turning cut]
  H -->|Same destination| K[Merge rule]
  H -->|Crossing| L[Conflict-zone release]
  H -->|None| M{Priority vehicle approaching?}
  M -->|Yes, within gap threshold| N[Yield]
  M -->|No| O[Enter]
```

### 8.3 Roundabouts

A roundabout is represented in Vissim as circulating links with entry yield conflicts. The browser does not implement a roundabout object or circulating priority; a user could draw a ring of roads, but the movement logic would not reproduce entry yield behaviour. This is a clear gap. **[D/O]**

## 9. Pedestrians, cyclists, public transport and curbside activity

Vissim's multimodal scope includes pedestrians (Viswalk), cyclists, public transport and interactions at crossings and stops. PTV's public material describes pedestrian simulation and network objects for public transport. The browser treats bicycles as a vehicle class with a small footprint but does not model pedestrian agents, bus dwell, boarding, parking or delivery activity. **[D/O]**

For Indian mixed traffic, curbside activity is not a minor detail. Bus stops, parked vehicles, vendors, pedestrians and encroachments consume road width and create friction. The research review in [Indian-Traffic-Research.md](Indian-Traffic-Research.md) lists field questions for bus dwell, roadside friction and pedestrian crossings. The browser can represent a static obstacle (works, parked vehicle) but not a dynamic bus stop or pedestrian stream. **[L/O]**

| Actor/feature | Vissim (documented) | Browser (observed) |
|---|---|---|
| Pedestrians | Viswalk and crossing interactions | Not modelled |
| Cyclists | Vehicle class or dedicated modes | Bicycle class with 1.8 × 0.6 m footprint |
| Public transport | Routes, stops, dwell, schedules | Not modelled |
| Parking/deliveries | Static/dynamic objects and stopping | Static obstacle only |
| Roadside friction | Network and behaviour controls | Static obstacle footprint |

## 10. Calibration and validation

### 10.1 What calibration means

Calibration adjusts model inputs so that simulated observations reproduce a specified field dataset within tolerances. Validation tests the calibrated model on an independent dataset. A model can be numerically stable and still be uncalibrated; a calibrated model can still fail on a different site. The browser engine is verified for internal consistency, not calibrated to field data. **[O/I]**

A staged calibration is preferable to fitting everything at once:

1. **Geometry and control** — network lengths, widths, lane assignments, signal timings and stop lines.
2. **Demand and composition** — entry counts, class mix, turning proportions and time profile.
3. **Car-following** — saturation flow, queue spacing, start-up lost time and speed oscillations.
4. **Lateral behaviour** — lane-change/filtering rates, lateral offsets and gap acceptance.
5. **Route choice** — movement splits and path flows.
6. **Validation** — holdout day/site, independent counts, travel times and queues.

### 10.2 Error measures

Common aggregate measures are:

```text
GEH = √(2(M − C)² / (M + C))
MAE = (1/n) Σ |M_i − C_i|
RMSE = √((1/n) Σ (M_i − C_i)²)
```

where `M_i` is modelled and `C_i` is observed. GEH is a screening statistic widely used in traffic model calibration; a common convention is GEH < 5 for a good match, 5–10 for investigation and > 10 for a poor match. Project-specific criteria should be agreed before fitting. MAE and RMSE retain the unit of the measurement; RMSE penalises large errors more strongly. Report the sample size, aggregation interval, warm-up and exclusions alongside any statistic. **[L/I]**

For speed and travel time, also report bias and distributional summaries, not only a mean. A model can match a mean while misrepresenting the tail. For queues, report both vehicle count and metres, because heterogeneous vehicles make a count ambiguous. For lateral behaviour, report the distribution of offsets and the frequency of filtering manoeuvres, not just a standard deviation. **[L/I]**

### 10.3 Passenger car units

Passenger car units (PCU) scale a mixed flow to an equivalent car flow:

```text
q_PCU = Σ_i q_i · p_i
```

where `q_i` is the flow of class `i` and `p_i` its PCU factor. PCU factors depend on facility, mix, direction, control and operating regime. A crossing occupancy-time ratio and a midblock speed-area equivalence answer different questions. Retain classified counts when no defensible coefficient is available. This project supplies no universal PCU factors. **[L]**

### 10.4 Indian calibration evidence

Manjunatha, Mathew and Vortisch report Vissim calibration values for a Mumbai study. Their Table 2 is reproduced below to show class sensitivity; the values are historical, site-specific and not defaults for this browser engine. **[L]**

| Study parameter | Reported default | Two-wheeler | Three-wheeler | Car/LCV | Bus/HCV |
|---|---:|---:|---:|---:|---:|
| `CC0` (m) | 1.50 | 0.47 | 1.00 | 1.20 | 2.00 |
| `CC1` (s) | 0.90 | 0.43 | 1.20 | 0.81 | 0.94 |

At 10 m/s the two-wheeler pair gives `0.47 + 0.43·10 = 4.77 m` in the published spacing expression. That does not determine whether two vehicles fit side by side; width, clearance, overtaking permission and stop-line discharge must be tested independently. Chennai intersection work examines sensitivity and automatic calibration. Match class mix, speed distributions and lateral gaps before transferring fitted parameters. **[L]**

### 10.5 What was actually verified here

The browser tests verify internal consistency, determinism, conservation, boundary limits and collision avoidance. They do not compare simulated counts with a field survey. The exact test results are in section 14 and in [Implementation-Report.md](Implementation-Report.md). The calibration and validation protocol, including GEH/MAE/RMSE acceptance criteria and a data-collection plan, is in [Calibration-and-Validation.md](Calibration-and-Validation.md). **[O]**

## 11. Evaluation, outputs and experiment management

Vissim's evaluation objects can collect detector counts, travel times, queues, delays and node/movement results over user-defined intervals. The tutorial configures an evaluation area around an intersection, begins collection after a warm-up and runs to a horizon, then inspects movement results. The exact interval values are exercise settings, not universal recommendations. **[D]**

| Measure | Vissim object/workflow (documented) | Browser implementation (observed) |
|---|---|---|
| Volume/throughput | Detector counts, link exits | Admitted/completed counts, entry/exit rates |
| Average speed | Evaluation of traffic speed | Active arithmetic mean and time-mean speed |
| Travel time | Travel-time sections | Completed trip time from entry to exit |
| Delay | Travel time minus reference | Trip time minus per-vehicle free-flow estimate |
| Queue length | Queue counters/tails | Longest contiguous stopped platoon in metres |
| Waiting time | Stopped duration | Per-vehicle stopped time |
| Occupancy | Detector/link occupancy | Area occupancy: vehicle area / road area |
| Congestion | Performance by segment | Signal congestion time, queue, heat layers |
| Comparison | Scenario manager, paired runs | Lane-vs-mixed comparison on identical inputs |
| Export | Measurement/report export | CSV metrics and JSON scenario |

The browser reports both `maxQueue` (vehicles, every tick) and `queueM` (metres, on 1 s history snapshots). It also reports `queueMean` (mean longest queue per occupied road), `clearance` (time from green to queue clearance), `congestion` (seconds with at least three stopped vehicles), `space` (mean spacing), `temporal` (mean temporal headway at road exits), `ttc` (minimum time-to-collision proxy) and `crossings` (junction connector crossings). These definitions are implemented in `mixed.js` and should be read before comparing numbers with Vissim outputs. **[O]**

### 11.1 Replication and uncertainty

Stochastic microsimulation should be run with multiple seeds. Report the number of replications, the seed list, the estimator and a confidence interval. A paired design is appropriate when comparing alternatives on identical demand: use the same seeds for both alternatives and analyse the differences. Do not select a single “best” run. The browser comparison uses the same seed and arrival schedule for both modes, but it runs one replication; it is a diagnostic, not a statistical test. **[L/I]**

```text
paired difference: d_j = Y_j(A) − Y_j(B), j = 1..n
mean difference:   d̄ = (1/n) Σ d_j
standard error:    SE = s_d / √n
95% interval:      d̄ ± t_{0.975,n−1} · SE
```

## 12. Runtime, performance and interoperability

Vissim supports microscopic, mesoscopic and hybrid execution, COM automation, driving-simulator coupling and network exchange (including OpenDRIVE/ANM according to public material). The COM course describes Python automation and modification of supported objects before and during runs. Controller interfaces and network exchange serve different roles from COM. **[D]**

The browser workbench runs entirely in the page with classic scripts and no build step. It uses a 0.1 s fixed step, a uniform 16 m spatial grid, a candidate loop of at most three poses per vehicle per tick, and a 1 s metrics history. A density stress test at doubled demand reached 104 active vehicles at 140.7 s, processed 459 ticks/s and completed a 150 s run in about 3.3 s on the test machine. These numbers are machine-specific. **[O]**

| Runtime concern | Browser approach | Limitation |
|---|---|---|
| Fixed step | 0.1 s, deterministic | No adaptive step or event scheduling |
| Spatial index | 16 m uniform grid | Rebuilt every tick; no quadtree |
| Neighbour search | Radius based on speed | Candidate cap is heuristic |
| Rendering | Canvas 2D, device-pixel-ratio aware | Main thread; no worker |
| Long runs | 40 steps per animation frame | Browser tab throttling can slow wall-clock time |
| Comparison | Two full runs in 100-tick chunks | One seed, no replication |
| Persistence | localStorage + JSON | One local slot; no revision history |

## 13. Evidence from the REA investigation

The REA toolkit was used on public PTV pages and a locally rendered tutorial transcript, not on a running Vissim desktop instance. The captures are preserved under `REA-evidence/`. **[O]**

| Capture | Result | Evidence boundary |
|---|---|---|
| PTV product page | 1,617 accessibility nodes; evidence ID prefix `ev_0f7d2cc1798a` | Public web page structure, not the desktop solver |
| PTV FAQ | 1,988 nodes; Wiedemann, priority, OpenDRIVE, fixed-time and actuated control matches; prefix `ev_a50d5b7eb31f` | Vendor statements in a public page |
| 79-page tutorial transcript | 581 nodes; connector, demand, signal, lateral and evaluation pages; prefix `ev_a5ab9c435395` | Documented workflow; PDF text only |
| Prototype static analysis | Exit 1, `capability_unavailable`, Windows Application Control blocked the native provider | No semantic graph produced |
| Desktop Vissim | Not available / not inspected | All internals remain unverified |

The tutorial stdout SHA-256 is `de4ed3b6e08ab970a347e1a564b6a8d557b32238ca1b5185ddcad9d8c7adc1b1`. The static-analysis failure is a limitation, not a finding about Vissim. The REA reports are [REA-VISSIM-Reverse-Engineering.md](REA-VISSIM-Reverse-Engineering.md) and [REA-Reverse-Engineering-Report.md](REA-Reverse-Engineering-Report.md). **[O]**

## 14. The browser implementation in this workspace

### 14.1 Architecture

```mermaid
flowchart TD
  A[Scenario JSON] --> B[Traffic.validate]
  B --> C[Mixed.normalize]
  C --> D[Geometry and movement compilation]
  D --> E[Seeded demand streams]
  E --> F[Entry backlog and footprint admission]
  F --> G[Grid neighbours and obstacles]
  G --> H[Gap scoring and IDM acceleration]
  H --> I[Lateral step and junction admission]
  I --> J[Swept SAT collision guard]
  J --> K[Commit safe pose or fallback]
  K --> L[Metrics, history, events]
  L --> M[Canvas, chart, tables, CSV]
  K --> G
```

The code is split into four classic scripts:

| File | Responsibility |
|---|---|
| `engine.js` | Legacy lane engine: validation, fixed-step `Simulation`, signal aspect, lane movement, base metrics |
| `mixed.js` | Continuous-space `Model` extending `Simulation`: geometry, fleet, demand, lateral logic, junctions, obstacles, analytics |
| `view.js` | Canvas network renderer, road/obstacle/fleet inspectors, class table, comparison table |
| `app.js` | Scenario state, editing, run controls, metrics panel, chart, save/load/import/export, example library |

The UI loads the scripts in that order with `defer`; no module server or install step is required. **[O]**

### 14.2 Step pipeline

For each 0.1 s tick:

1. Clear and rebuild the spatial grid with obstacles and vehicles.
2. Advance each vehicle in insertion order (in-place, deterministic).
3. For each vehicle, compute neighbours, local width limits, gap target, IDM acceleration and lateral step.
4. If approaching a junction, apply the signal decision and `entryStatus`.
5. Test the proposed pose and swept footprint against nearby bodies and obstacles.
6. Commit the pose or hold the last safe pose and count a fallback.
7. Handle road transitions, junction occupancy, crossings and exits.
8. Rebuild the grid, spawn from demand streams, increment the tick, update road item lists and queue metrics.
9. Record a history snapshot every 10 ticks (1 s).

The update is sequential, not a frozen two-pass scheme. Insertion order is deterministic for a given scenario and seed, but it can create a first-mover advantage at a conflict. This is a known limitation. **[O/I]**

### 14.3 Junction admission rules

The final `entryStatus` policy is:

| Situation | Rule |
|---|---|
| Downstream exit blocked | Block with reason `exit` |
| Same movement | Allow side-by-side only if the movement is straight; otherwise follow until the leader's rear is at least `gap + 0.3` m past the line |
| Same origin | Side-by-side allowed only if no turning path cuts across; a turning companion blocks `origin` until its rear clears the connector length plus 0.3 m |
| Same destination | Block `merge` until the occupant's rear clears connector length plus gap plus 0.3 m |
| Crossing conflict | Block `conflict` until the occupant's rear clears its conflict end fraction plus gap plus 0.35 m |
| Unsignalised priority | Higher road priority wins; equal priority uses distance to line, then vehicle ID; yield if `otherDist / max(other.speed, 2.5) < accept + 0.8` |
| Signal | Red stops at the line; amber uses the stopping-distance dilemma; green proceeds subject to the rules above |

These rules are transparent and testable, but they are not a general conflict-area solver. They assume a single junction node and do not model lane-specific connectors or multi-leg roundabouts. **[O/I]**

### 14.4 Verified comparison results

All ten runs use the same geometry, demand, composition, fleet, dimensions, signals, seed and arrival schedule; only `mode` changes. Duration 240 s. **[O]**

| # | Scenario | Mode | Completed | Active | Admitted | Pending | Mean delay s | Peak stopped | Peak queue m | Lateral SD m | Distinct offsets | Guards | Overtake samples |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | Mixed urban road | mixed | 194 | 29 | 223 | 0 | 5.67 | 2 | 12.00 | 1.65 | 122 | 0 | 1,072 |
| 0 | Mixed urban road | lane | 167 | 56 | 223 | 0 | 17.30 | 2 | 12.00 | 1.30 | 2 | 0 | 0 |
| 1 | Signalised crossing | mixed | 131 | 35 | 166 | 0 | 16.49 | 13 | 15.79 | 1.70 | 122 | 0 | 775 |
| 1 | Signalised crossing | lane | 129 | 37 | 166 | 0 | 24.97 | 17 | 32.97 | 0.88 | 2 | 6 | 0 |
| 2 | Peak hour | mixed | 197 | 16 | 213 | 0 | 14.19 | 4 | 12.00 | 1.34 | 97 | 0 | 3,996 |
| 2 | Peak hour | lane | 158 | 55 | 213 | 0 | 24.01 | 7 | 24.57 | 1.30 | 16 | 0 | 0 |
| 3 | Roadside works | mixed | 82 | 38 | 120 | 0 | 21.11 | 13 | 42.40 | 1.59 | 122 | 0 | 1,061 |
| 3 | Roadside works | lane | 42 | 71 | 113 | 7 | 7.78 (42 completions; 71 active or queued) | 53 | 161.35 | 1.29 | 11 | 0 | 0 |
| 4 | Mode comparison | mixed | 196 | 47 | 243 | 17 | 15.59 | 4 | 12.08 | 1.85 | 127 | 3 | 6,051 |
| 4 | Mode comparison | lane | 147 | 50 | 197 | 63 | 27.83 | 2 | 12.05 | 1.75 | 2 | 0 | 0 |

All runs: collisions 0, boundary violations 0, non-finite states 0, red stop-line violations 0, `maxSpeedRatio = 1.000`. The signalised example produced 143 mixed / 138 lane junction crossings, 274 / 267 events, 2,182 concurrent-movement ticks and 8 distinct movements in both modes. Events by aspect in mixed mode were green 128, amber 8, red 7 and null 131; the “red” entries are legal earlier entries whose record boundary fell after the phase changed. **[O]**

### 14.5 Tests and smoke test

```text
node --test engine.test.js mixed.test.js
tests 25, pass 25, fail 0, skipped 0, duration ≈ 37.6 s (latest run)
Node v24.20.0, Windows
```

The original six lane-engine tests are untouched. The 19 mixed-engine tests cover fleet/normalize compatibility, determinism, class generation, continuous lateral offsets, side-by-side movement, gap options, motorcycle filtering, obstacle avoidance, zero overlap/boundary/non-finite checks, conservation, signal compliance, junction structure and concurrency, queues, `entryStatus`, unsignalised priority, import/export, analytics and density performance. **[O]**

The headless Chrome smoke test passed 45/45 checks with zero console errors. It covers the initial layout, run/pause/resume to exactly 240 s and 194 completed trips, painted canvas, final analytics and chart, CSV shape, comparison numbers, example 2 with a 16-movement junction, lane-mode run, all inspectors, draw-road tool, persistence, import/export, blank-scenario refusal and editing guards. **[O]**

### 14.6 Differences from Vissim

| Dimension | Vissim | Browser implementation |
|---|---|---|
| Longitudinal model | Wiedemann 74/99 (documented) | IDM-style acceleration |
| Lateral model | Lane changes, lateral offsets, class clearances | Continuous candidate scoring and rate-limited motion |
| Network | Links, lane connectors, arbitrary junctions | Directed roads, per-node movements, one connector per pair |
| Routing | Decisions, weights, partial routes | Explicit road sequences |
| Signals | Groups, programs, intergreens, heads, actuation | One fixed-time two-group signal per node |
| Priority | Conflict areas and priority rules | Road priority, FCFS, gap threshold |
| Pedestrians/PT | Viswalk, stops, schedules | Not modelled |
| Calibration | Site-specific, supported workflow | No field calibration |
| Outputs | Rich evaluation objects | Network/class metrics, CSV, JSON |
| Evidence | Proprietary implementation | Transparent source and tests |

## 15. Limitations and open questions

1. No licensed Vissim desktop run was available, so no behavioural or numerical comparison with Vissim was possible. **[O]**
2. Static analysis of the prototype was blocked by Windows Application Control; no semantic graph was produced. **[O]**
3. The browser model is not calibrated or validated against field data. All parameter values are synthetic defaults. **[O]**
4. The junction model is movement-level and node-based; it does not implement general conflict areas, lane-specific connectors or roundabout circulation. **[O]**
5. The lane-bound mode is a comparison fixture, not a full lane-change model; it pins vehicles to lane centres and does not implement MOBIL. **[O]**
6. Demand is deterministic rate-proportional, not Poisson; time-varying demand is limited to an optional cutoff. **[O]**
7. The browser comparison uses one seed; it does not report confidence intervals across replications. **[O]**
8. The IDM and lateral parameters are not statistically fitted; the Mumbai `CC0/CC1` values belong to a different model and site. **[L/O]**
9. The engine's guard fallback is a safety intervention, not a formal proof of collision-free motion for arbitrary geometry. **[O/I]**
10. Vissim's internal scheduler, data schema, random generator and exact coefficients remain unknown. **[I]**

## 16. References

Public PTV material:

1. PTV Group. *PTV Vissim* product page. https://www.ptvgroup.com/en-us/products/ptv-vissim
2. PTV Group. *Step-by-Step Tutorial for Simulating Signalized Urban Intersections* (79 pp.). https://lp.ptvgroup.com/sites/default/files/2025-08/PTV%20Vissim%20-%20Step-by-Step%20Tutorial%20for%20Simulating%20Signalized%20Urban%20Intersections%201.pdf
3. PTV Group. *Vissim 4.10 Manual* (public copy). https://www.dot.ny.gov/main/roundabouts/files/manual_vissim_410.pdf
4. PTV Group. *Vissim FAQ*. https://www.ptvgroup.com/en/products/ptv-vissim/faqs
5. PTV Group. *PTV Vissim/Viswalk 2025 — What's New*. https://www.ptvgroup.com/en/ptv-vissim-viswalk-2025-whats-new-en.pdf?inline=
6. PTV Group. *Mesoscopic and hybrid simulations in PTV Vissim* (blog). https://blog.ptvgroup.com/en/technologyplus/mesoscopic-and-hybrid-simulations-in-ptv-vissim/
7. PTV Group. *PTV Vissim — Manual de Primeiros Passos 2025*. https://www.ptvgroup.com/sites/default/files/2025-02/PTV%20Vissim%20-%20Manual%20de%20Primeiros%20Passos%202025.pdf
8. PTV Group. *Smart mobility solutions* e-guide. https://www.ptvgroup.com/sites/default/files/2025-02/eguide_smart_mobility_solutions_document.pdf
9. PTV Group. *COM training TR-T0205*. https://training.ptvgroup.com/en/courses/tr-t0205
10. PTV Group. *Learning and support*. https://www.ptvgroup.com/en-us/products/ptv-vissim/downloads-learning-support

Independent research, standards and guidance:

11. Manjunatha, P., Mathew, T. V., & Vortisch, P. (2013). *Methodology for the Calibration of VISSIM in Mixed Traffic*. Transportation Research Board. https://www.researchgate.net/publication/281290567_Methodology_for_the_Calibration_of_VISSIM_in_Mixed_Traffic
12. Siddharth, S. M. P., & Ramadurai, G. (2013). *Calibration of VISSIM for Indian Heterogeneous Traffic Conditions*. Procedia — Social and Behavioral Sciences. https://doi.org/10.1016/j.sbspro.2013.11.131
13. Chennai trajectory data study. https://toledo.net.technion.ac.il/files/2014/10/TRB_TrajectoryData_010814.pdf
14. *Motorized two-wheeler filtering manoeuvres* (ScienceDirect). https://www.sciencedirect.com/science/article/pii/S0386111223000250
15. Kanagaraj, V., & Treiber, M. (2018). *Self-driven particle model for mixed traffic*. Physica A. https://www.sciencedirect.com/science/article/pii/S0378437118306356
16. Mukhopadhyay et al. *Signalised road intersection modelling* (IISc). https://ece.iisc.ac.in/~anurag/papers/anurag/mukhopadhyay-etal16signalised-road-intersection-modeling_ieee-tr-its_accepted_03Feb2017.pdf
17. *Occupancy-time based passenger car equivalents at unsignalised intersections in India*. https://www.researchgate.net/publication/324125334_Occupancy_Time-Based_Passenger_Car_Equivalents_at_Unsignalized_Intersections_in_India
18. CSIR-CRRI. *Indo-HCM*. https://crridom.gov.in/en/indian-highway-capacity-manual
19. Indian Roads Congress. *IRC 106 — Urban capacity*. https://law.resource.org/pub/in/bis/irc/irc.gov.in.106.1990.pdf
20. Indian Roads Congress. *IRC 86 — Urban geometry*. https://law.resource.org/pub/in/bis/irc/irc.gov.in.086.2018.pdf
21. MoRTH. *GSR 414(E) — Vehicle dimensions*. https://morth.nic.in/sites/default/files/notifications_document/GSR%20414%28E%29-dated-26th-June-2020-regardind-dimension-of-vehicles-new.pdf
22. Treiber, M., & Kesting, A. *IDM* and *MOBIL* descriptions. https://traffic-simulation.de/info/info_IDM.html · https://traffic-simulation.de/info/info_MOBIL.html
23. WSDOT. *Traffic Operations VISSIM Protocol*. https://wsdot.wa.gov/sites/default/files/2021-03/TrafficOps-VISSIM-Protocol.pdf
24. FHWA. *Traffic simulation calibration guidance*. https://highways.dot.gov/media/88726

Local evidence:

25. [REA-VISSIM-Reverse-Engineering.md](REA-VISSIM-Reverse-Engineering.md) and [REA-Reverse-Engineering-Report.md](REA-Reverse-Engineering-Report.md).
26. [REA-evidence/results/index.json](REA-evidence/results/index.json), [tutorial.stdout](REA-evidence/results/tutorial.stdout), [faq.stdout](REA-evidence/results/faq.stdout), [product.stdout](REA-evidence/results/product.stdout), [prototype.stdout](REA-evidence/results/prototype.stdout).
27. [PROGRESS.md](PROGRESS.md), [Implementation-Report.md](Implementation-Report.md), [Calibration-and-Validation.md](Calibration-and-Validation.md).

## Appendix A — Public tutorial page map used in this report

| Pages | Documented content | Used for |
|---|---|---|
| 3–8 | Interface, links, network editing | Object model and workflow |
| 13–14 | Connectors and turning paths | Movement geometry |
| 16–18 | Inputs, random arrivals, routing weights | Demand and routing |
| 19–22 | Junction layout and evaluation preview | Junction workflow |
| 25–29 | Signal controllers, groups, heads | Signal control |
| 30–31 | Priority, conflict areas, lateral settings | Unsignalised interaction |
| 61–70 | Time-dependent routes and schedules | Routing intervals |
| 71–75 | Evaluation area and movement results | Evaluation |

The page map is a reading aid. It does not imply that the tutorial is a complete specification of Vissim. **[D]**

## Appendix B — Equation summary

| Quantity | Expression | Use here |
|---|---|---|
| Wiedemann 74 distance | `d = ax + (bx_add + bx_mult·z)√v` | Documented comparison |
| Wiedemann 99 distance | `d = CC0 + CC1·v` | Documented comparison |
| IDM desired gap | `s* = s0 + max(0, vT + vΔv/(2√(ab)))` | Browser acceleration |
| IDM acceleration | `a = a_max[1 − (v/v0)^4 − (s*/s)²]` | Browser acceleration |
| Signal cycle | `C = g_A + g_B + 2Y + 2AR` | Browser signal |
| Amber stopping distance | `d_stop = vT_r + v²/(2b)` | Browser amber decision |
| MOBIL safety | `ã_n ≥ −b_safe` | Literature comparison |
| MOBIL incentive | `Δa_c = (ã_c − a_c) + p(…)` | Literature comparison |
| GEH | `√(2(M−C)²/(M+C))` | Calibration screening |
| MAE | `(1/n)Σ abs(M_i−C_i)` | Calibration error |
| RMSE | `√((1/n)Σ(M_i−C_i)²)` | Calibration error |
| PCU flow | `q_PCU = Σq_i p_i` | Indian mixed traffic |
| Area occupancy | `100·ΣA_vehicle/A_road` | Browser metric |
| TTC proxy | `gap_closing / closing_speed` | Browser metric |
| Density | `active / km` | Browser metric |

All equations are presented for explanation. The browser implementation uses the specific forms in `mixed.js`; the Vissim equations are public descriptions that may vary by version and parameterisation. **[D/O]**
