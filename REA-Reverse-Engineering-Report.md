# REA reverse engineering report

**Verification date — 20 December 2026**  
**Scope — D:/rea-main, public PTV materials and a snapshot of D:/VSSIM**

## 1. Did the original work meet the assignment?

**No.** The previous assessment used file searches, source reading, public research, an independent implementation and prototype tests. The recorded operations show no REA analysis command, MCP tool call, REA evidence ID or REA-generated trace. Running Node on engine.js exercised the new simulator. Reading REA's code explained its capabilities. Neither operation executed REA against Vissim.

The distinction matters for attribution. [Assessment.md](Assessment.md) describes the original reasoning, [Feature-matrix.md](Feature-matrix.md) compares features and [REA-inventory.txt](REA-inventory.txt) lists files. The prior inventory came from Node filesystem traversal. These three artifacts predate this verification. The evidence below is a new investigation. It cannot establish that earlier design choices came from REA.

|Previous recorded operation|Result in the conversation record|What it establishes|
|---|---|---|
|`Get-Content AGENTS.md -TotalCount 180`, `Get-Content package.json`, `Get-Content README.md -TotalCount 100` in D:/rea-main|Manifest identified rea-agents 6.10.1 and the CLI launcher|Source identification|
|`rg --files --hidden` and domain term searches|Directory counts, no relevant traffic implementation located|Static inventory and a bounded negative finding|
|Node recursive file enumeration|9,432 paths, 3,834 names containing .test.|File coverage only|
|`node --test engine.test.js` in D:/VSSIM|Six passing tests|Prototype invariants only|
|Direct Playwright Chrome smoke check|Paused with one active vehicle and reopened J settings|Prototype UI behavior only|

The table summarizes the visible prior record. There is no independent historical shell transcript in the original deliverables. Commands for this verification are captured separately.

## 2. What REA can establish

Relative paths in this section start at D:/rea-main. README.md describes a local analysis toolkit. package.json maps rea and rea-agents to scripts/rea.mjs. The launcher selects CLI or MCP and loads compiled files from dist. src/cli.ts createCli and src/main.ts runEntrypoint and runMcpHttpEntrypoint expose adapters. src/server/contractToolBindings.ts registers contracts. src/composition/capabilityServices.ts wires operations to providers. docs/architecture/architecture.mermaid describes inward dependencies through application, provider ports, contracts and domain code. This architecture belongs to REA.

The local mcp.json registers `npx -y rea-agents@6.10.1 mcp`. The checkout pins Node 24.22.1 in .nvmrc and requires strict engine admission in .npmrc. docs/reference/mcp-contracts.md describes structured results, normalized_result, evidence_id, session retention, caller paths and limitations. An MCP tool name typically maps to a hyphenated CLI command. This verification uses the CLI. No MCP client registration or server configuration change was needed.

|Question|Supported operation and evidence boundary|Local reference|
|---|---|---|
|What is visible on a website?|list_browser_targets identifies eligible browser pages. inspect_web_page collects a bounded browser observation including accessibility text when requested. capture_web_screenshot captures pixels.|docs/guides/web/browser-observation.md|
|Which code ran?|observe_web_execution samples V8 execution coverage during a bounded action window. Instrumentation affects timing. An idle observation cannot establish a multi-step workflow.|docs/guides/web/web-runtime.md|
|Can a workflow be reconstructed?|Browser scenarios specify actions and compare observed states. A human supplies meaningful steps and checks what changed. A document describing an action proves only the documented procedure.|docs/guides/web/browser-scenario-contract.md|
|Can it reconstruct architecture?|analyze_javascript_application produces structural and semantic evidence from supplied artifacts. inspect_analysis_view projects retained results. trace_application_feature follows supported graph relations. Missing relationships require independent validation.|docs/guides/javascript/javascript-application-workflows.md and javascript-application-graph.md|
|Can it inspect desktop applications?|Provider-backed inspection can recover functions, references, instructions and resources from suitable authorized artifacts. Electron and .NET have distinct paths. Provider support depends on platform, installation and target format.|docs/guides/native/native-investigation.md, docs/guides/javascript/electron-observation.md, README.md|
|What does an example use?|examples/github-actions/rea-analysis.yml creates an isolated report directory and runs analyze-javascript-application with JSON and full output on a local artifact. The same pattern applies to the copied browser prototype.|examples/github-actions/rea-analysis.yml|

## 3. Target selection and authority

The [product page](https://www.ptvgroup.com/en-us/products/ptv-vissim) presents product capabilities and links to trial and learning resources. Its HTML, scripts and browser accessibility tree belong to the website. They cannot identify the desktop solver, its data structures, private services, timing loop or language.

The [PTV signalized intersection tutorial](https://lp.ptvgroup.com/sites/default/files/2025-08/PTV%20Vissim%20-%20Step-by-Step%20Tutorial%20for%20Simulating%20Signalized%20Urban%20Intersections%201.pdf) describes a left-hand traffic exercise using the desktop interface. It is the stronger public source for object relationships and operation order. The local copy has 79 pages. The exercise values apply to its particular network. The [PTV learning catalog](https://www.ptvgroup.com/en-us/products/ptv-vissim/downloads-learning-support) provides additional public demonstrations.

No authorized desktop installation, executable, exported Vissim project, measured run or controller trace was supplied as an investigation target. A trial link alone supplies none of those artifacts. The investigation used public reads and local files. There was no sign-in, license interaction, protected download, attachment to a user session or desktop analysis. Full desktop reverse engineering remains unverified.

## 4. Reproduce the investigation

Run from a fresh evidence directory under D:/VSSIM with copies of [unpack.py](REA-evidence/unpack.py), [prepare.py](REA-evidence/prepare.py), [verify.cjs](REA-evidence/verify.cjs) and [index-evidence.cjs](REA-evidence/index-evidence.cjs). The scripts use relative paths for the prototype and D:/rea-main for the source. Keep the original evidence directory for comparison. Prerequisites are Python 3 with pathlib.is_relative_to support, a bootstrap Node executable, curl.exe, Chrome and a free loopback port 19461. The runner creates its own temporary browser profile. The tutorial server selects an ephemeral loopback port.

```powershell
Get-Content D:/rea-main/README.md -TotalCount 100
Get-Content D:/rea-main/mcp.json,D:/rea-main/.npmrc,D:/rea-main/.nvmrc
Get-Content D:/rea-main/examples/github-actions/rea-analysis.yml
Get-Content D:/rea-main/docs/guides/web/browser-observation.md
Get-Content D:/rea-main/docs/reference/mcp-contracts.md -TotalCount 30
curl.exe -fsSL --max-time 35 'https://www.ptvgroup.com/en-us/products/ptv-vissim' -o product.html
curl.exe -fsSL --max-time 40 'https://lp.ptvgroup.com/sites/default/files/2025-08/PTV%20Vissim%20-%20Step-by-Step%20Tutorial%20for%20Simulating%20Signalized%20Urban%20Intersections%201.pdf' -o tutorial.pdf
python -m pip install --target pydeps pypdf==7.4.2 --disable-pip-version-check
python prepare.py
python unpack.py > packages.log
node verify.cjs
node verify.cjs --ui
node index-evidence.cjs
```

**Acquisition and provenance.** An initial npm install attempted from D:/VSSIM failed with EBUSY while processing bundled packages. The system Node 24.20.0 also triggered an engine warning. The [failed install log](REA-evidence/install.log) records both. The actual recovery downloaded node-win-x64 24.22.1 and rea-agents 6.10.1 directly from their npm registry metadata and checked each archive's SHA-512 integrity before extracting regular files. The failed attempt included pdftotextjs, which was never used. [Archive checks](REA-evidence/packages.log)

The runner copies the checkout's scripts/rea.mjs, two imported launch helpers and package.json into local/. Directory junctions there point to the published package's dist and bundled node_modules. The actual CLI runs with the pinned node.exe. The launcher SHA-256 is 029dbe9918c9af46f724915f255c94712b53afb8707a829fea35527a4d6a5576 for all three copies. The published package manifest differs from the checkout manifest. This is a local launcher with a release build. No claim of a byte-identical local TypeScript build follows. [Provenance record](REA-evidence/results/provenance.json)

**Input transformation.** The original PDF SHA-256 is 56bfaea6a58e5ceecbcce04eb7ef333df8fa841b16613cc1e169426b048168ef. Python pypdf extracted text into pages.json. prepare.py collapsed whitespace, escaped HTML and added headings with PDF page numbers. It supplied no workflow labels beyond those headings. REA inspects the resulting accessible text. The PDF extraction itself, screenshots, diagrams and visual layout are outside that observation. The separately saved product.html is a reference snapshot. Live browser navigation can return different content. [Input hashes](REA-evidence/inputs.sha256) · [Page text](REA-evidence/pages.json)

**CLI commands.** verify.cjs passes each argument separately. The examples below show the command forms from the evidence directory. Replace TARGET_ID with the target for that navigation. The runner obtains it from Playwright's CDP session and separately calls REA's discovery command. Dynamic IDs, timestamps, ports and evidence identifiers can differ across runs.

```powershell
$reaNode = '.\runtime\node_modules\node-win-x64\bin\node.exe'
& $reaNode local/scripts/rea.mjs --version
& $reaNode local/scripts/rea.mjs --help
& $reaNode local/scripts/rea.mjs inspect-web-page --help
& $reaNode local/scripts/rea.mjs analyze-javascript-application (Resolve-Path inputs/prototype).Path --json --full-output
& $reaNode local/scripts/rea.mjs list-browser-targets http://127.0.0.1:19461 --json --full-output
& $reaNode local/scripts/rea.mjs inspect-web-page http://127.0.0.1:19461 TARGET_ID --include-accessibility-text --observation-ms 1000 --json --full-output
```

For every CLI invocation the results directory contains the argument array, exit code and stdout digest in *.command.json, with separate *.stdout and *.stderr files. Navigation records come from the browser harness. index-evidence.cjs verifies the output hashes and generates JSON pointers to matching fields. Its string matching is an independent audit aid. Use the raw records to verify context. [Version output](REA-evidence/results/version.stdout) · [Available commands](REA-evidence/results/help.stdout)

## 5. Execution record and evidence quality

**The new run establishes partial fulfillment.** REA inspected two live public PTV pages, a locally rendered transcript of a PTV exercise and two UI states of the copied prototype. It did not inspect a running Vissim instance. These observations support a reconstruction of the documented engineering workflow. They leave the desktop implementation unobserved.

The browser harness recorded HTTP 200 for the [product](REA-evidence/results/product.navigation.json), [FAQ](REA-evidence/results/faq.navigation.json) and [local tutorial](REA-evidence/results/tutorial.navigation.json). One browser tab was reused, so the same target ID appears under different URLs. Confirm the URL in each evidence subject. REA discovery succeeded for [product](REA-evidence/results/product-targets.stdout), [FAQ](REA-evidence/results/faq-targets.stdout) and [tutorial](REA-evidence/results/tutorial-targets.stdout). The separate --ui run served the four copied files on loopback, used port 19462 for CDP and clicked #signals button followed by #routes button. Playwright performed navigation and selection. REA recorded each resulting state passively.

|REA output|Exit|Stdout bytes|Accessibility nodes|Evidence ID prefix|
|---|---:|---:|---:|---|
|[Product](REA-evidence/results/product.stdout)|0|686,347|1,617|ev_0f7d2cc1798a|
|[FAQ](REA-evidence/results/faq.stdout)|0|774,046|1,988|ev_a50d5b7eb31f|
|[Tutorial transcript](REA-evidence/results/tutorial.stdout)|0|169,426|581|ev_a5ab9c435395|
|[Prototype signal form](REA-evidence/results/ui-signal.stdout)|0|89,964|335|ev_424f34431a59|
|[Prototype route form](REA-evidence/results/ui-route.stdout)|0|82,523|302|ev_880749dc43a3|
|[Prototype static analysis](REA-evidence/results/prototype.stdout)|1|86,112|—|No successful graph|

Full IDs and match locations are in the [machine-readable index](REA-evidence/results/index.json). The successful page operations report provider rea-cdp-browser, operation inspect_web_page and completeness policy_filtered. The observed conditions include attach_limited. Counts include structural and repeated nodes. Only the selected accessible text was used to support the findings. Earlier network events, hidden state, script source, undocumented APIs and desktop execution cannot be inferred. For the tutorial, 78 pages matched their complete whitespace-normalized text in the REA result. Page 52 yielded only its number and was excluded by the length check. This measures text transport, not fidelity to screenshots or every visual instruction.

**Static analysis failure.** The [progress stream](REA-evidence/results/prototype.stderr) reaches the first source file, app.js, of three selected files. The [result](REA-evidence/results/prototype.stdout) reports ok=false, error.code=capability_unavailable, category unsupported_provider and provider javascript-static-analysis. Windows Application Control prevented loading the manifest-verified rea-windows-x64.node. The policy remained in force. No successful semantic graph, feature trace or source-to-bundle comparison was produced. The prototype code findings below come from direct reading and the two successful browser observations. Presenting the 86,112-byte error response as a successful reconstruction would misstate its contents.

To inspect a specific observation in PowerShell from the evidence directory, use the following read-only checks. The CLI wraps evidence under data. Node indexes apply to this saved capture only.

```powershell
$faqEvidence = Get-Content results/faq.stdout -Encoding UTF8 -Raw | ConvertFrom-Json
$faqEvidence.data.normalized_result.accessibility.nodes[1099].name
$tutorialEvidence = Get-Content results/tutorial.stdout -Encoding UTF8 -Raw | ConvertFrom-Json
$tutorialEvidence.data.normalized_result.accessibility.nodes[196].name
$failedAnalysis = Get-Content results/prototype.stdout -Encoding UTF8 -Raw | ConvertFrom-Json
$failedAnalysis.error.details.reason
Get-FileHash results/tutorial.stdout -Algorithm SHA256
```

The saved tutorial stdout hash is de4ed3b6e08ab970a347e1a564b6a8d557b32238ca1b5185ddcad9d8c7adc1b1. The [command record](REA-evidence/results/tutorial.command.json) includes the actual executable, endpoint, target ID, flags and exit status.

## 6. Verified workflow and prototype comparison

References P, F and T below mean the product, FAQ and tutorial outputs in section 5. P and F numbers are zero-based accessibility node indexes. T numbers are physical PDF pages, mapped by the index under tutorial.matches. S and R refer to the two prototype UI captures. The [public FAQ](https://www.ptvgroup.com/en/products/ptv-vissim/faqs) is the source of the vendor claims about driving models and control types. A captured vendor claim remains distinct from a measured behavior.

|Evidence|Documented task and relationship|Current prototype and gap|
|---|---|---|
|P 803, 1299 and T 19–22|Evaluate intersections and corridors, switch views and inspect unexpected stops before changing parameters.|[app.js](app.js#L99) paint draws a 2D Canvas. There is no 3D inspection or record of why a vehicle failed a turn.|
|T 6–8, 13–14, 21|Create links with different lane counts, join them with connectors, shape turns and set approach constraints. The exercise relates emergency stopping distance to the lane restriction section.|[app.js](app.js#L200) clickMap creates straight directed roads. [engine.js](engine.js#L126) move maps the lane index to an available downstream index. Explicit lane permissions, turn geometry and lane-change lookahead are absent.|
|T 16, node 192 and R|Set a west entrance input of 1,000 veh/h, model random arrivals in the exercise and retain unmet demand outside the link. Place a routing decision downstream.|[engine.js](engine.js#L167) spawn accrues deterministic credits for each route and queues pending specifications. The route form exposes demand and truck share. It couples entry generation to the destination path.|
|T 17–18, node 196 and R|Draw destinations from one decision and normalize relative left, through and right weights of 1, 3 and 1.|[app.js](app.js#L294) renderProperties takes a list of road names and an absolute rate. Three rates could reproduce expected volumes, but independent periodic streams would change arrival and choice variability.|
|T 25–29 and S|Create a controller, assign signal groups, specify group-to-group intergreens, edit a program, then place heads at stop lines and associate them with groups.|S exposes group A and B green times. [engine.js](engine.js#L115) signal derives two phases from the incoming road and node. It has fixed clearance and no separately positioned head or pairwise intergreen matrix.|
|F 1099–1100, 1139 and T 30–31|PTV describes Wiedemann following, lane changes, conflict areas, priorities and fixed or actuated control. The exercise checks lateral behavior after stopping a run.|[engine.js](engine.js#L79) acceleration is IDM-style. move reserves an entire junction and step visits roads in stored order. Lane changes, gap acceptance by conflicting movement and detector calls are absent.|
|T 61–70|Change routing weights by interval and provide a clearance period for reversible operation.|Constant routes have no effective times. Page 69 contains an inconsistent first endpoint of 1995 alongside a 1195 boundary. Page 70 uses 1195 and 1225. Preserve the discrepancy and confirm the intended schedule before using it as a fixture.|
|T 71–75, node 304 and R/S|Draw an evaluation area around an intersection, configure collection beginning at 200 s at intervals of 600 s, run to 3,800 s and inspect movement results by direction.|[engine.js](engine.js#L238) metrics pools active and completed populations network-wide. [app.js](app.js#L503) exports cumulative snapshots. The app lacks an evaluation polygon, warm-up exclusion, movement cohorts and interval-specific results.|
|F 1137 and T 15, 24|PTV documents OpenDRIVE import and saving a named exercise model.|[app.js](app.js#L475) saves one local scenario or exports independent JSON. No PTV file interoperability was demonstrated.|

**Inferred conceptual architecture.** Links and lane connectors define possible movements. Inputs supply arrivals, routing decisions allocate those arrivals, controllers assign aspects to groups, and heads apply groups at locations. Evaluation nodes collect results for directed movements over configured windows. These are inferred relationships between visible engineering objects. For instance, an evaluation node surrounds an intersection, whereas a prototype node is a geometric endpoint. Reusing the same object for both roles would lose the evaluation boundary. No public observation establishes Vissim's class hierarchy, database schema, solver scheduling, random generator, network protocol or algorithm coefficients.

## 7. Independent design decisions and implementation guidance

Every existing prototype choice predates this execution. Agreement with a public workflow can corroborate a requirement retrospectively. It cannot establish that REA produced the original implementation.

|Independent choice|Source and implication|
|---|---|
|100 ms ticks, a 2 m gap, 0.5 m/s stopped threshold, fixed car and truck lengths, accelerations and headways|engine.js lines 2–8. These are prototype parameters. The public exercise does not validate them.|
|Seed 42, 300 s horizon, west and north rates of 700 and 420, truck shares and 24/18 s greens|engine.js demo. The synthetic example differs from the PTV exercise.|
|Linear congruential generator, uniform speed factor from 0.82 up to 1, periodic demand, lane rotation and IDM-style braking|engine.js random, acceleration and spawn. These need separate behavioral justification and calibration.|
|Whole-node locking, downstream lane clamping, blocking amber, two one-second clearance periods|engine.js signal and move. These simplify crossing capacity and clearance behavior.|
|Canvas, a main-thread animation loop, one browser storage slot, JSON schema and cumulative CSV|app.js paint, frame and file handlers. These are independent web engineering decisions. The prior worker and SUMO proposals are architecture options.|

**Recommended implementation sequence, with evidence-based acceptance checks**

1. Separate Input, RoutingDecision and RouteChoice. Recreate T 16–18 with one 1,000 veh/h stream and 1:3:1 weights. The derived expected split is 200, 600 and 200 veh/h. Check that rescaling all weights leaves probabilities unchanged. Check conservation including external backlog. For stochastic arrivals use replicated seeds and test distributional agreement, not exact per-run counts.
2. Add lane-to-lane connectors and explicit conflicts before comparing capacity. From T 6–14 and F 1100, test a permitted turn, a forbidden turn, two compatible movements and two conflicting movements. Log blocked exits, missed turns and every removal reason. A vehicle should never vanish from accounting.
3. Separate controller, program, signal group, head and intergreen records. From T 25–29, test two heads sharing a group, a connector-specific head, asymmetric clearance and cycle wrap. Compare actual crossing events to permitted windows. Detector actuation needs additional timing evidence.
4. Add EvaluationArea and MovementResult independently of geometric nodes. From T 71–75 derive six 600 s windows after 200 s of warm-up. Test boundary timestamps exactly once, report incomplete trips and reconcile movement counts to crossing logs. Treat half-open intervals as an explicit implementation convention.
5. For direct simulator verification, obtain an authorized desktop session and a redistributable exercise network with settings and exported results. Record version, configuration, seeds, inputs, action sequence and outputs. Use supported observation tools only within the available permissions. Compare a baseline and a single changed parameter across paired runs. Mark any inaccessible internals unknown. Until such a run exists, the evidence supports documented workflow reconstruction and a gap analysis only.

## 8. Preservation and final determination

All verification files are under REA-evidence/ plus this report. The four browser files compared byte-for-byte equal to the captured input copies after inspection. The original REA launcher, helpers and manifest were read from D:/rea-main and copied outward. There was no installation, build or configuration write inside that checkout. The prior deliverables and simulator were preserved.

**Decision for the assignment record.** The original assessment did not use REA. This follow-up demonstrates actual REA use on public PTV content and the copied web prototype. If the grading criterion requires analysis of the Vissim executable or a running simulation, that criterion remains outstanding. The strongest verified output here is the mapping from documented engineering actions to specific missing prototype behaviors, backed by the saved CLI evidence.
