# REA investigation | Indian traffic extension

The [prior verification](REA-Reverse-Engineering-Report.md) records the original failure to use REA, then the successful public page and tutorial inspections. This extension rechecked the local CLI launcher, configuration, web guide and execution harness and ran fresh captures. The original 9,432-path [inventory](REA-inventory.txt) and [source audit](Assessment.md) document the broader checkout. D:/rea-main remains the source of scripts/rea.mjs and its two helpers. Its .nvmrc pins 24.22.1. The published 6.10.1 runtime supplies dist as detailed in the prior verification. [Current hashes](REA-evidence/india-results/provenance.json)

## Reproduction and results

From D:/VSSIM/REA-evidence run `node india.cjs` using the isolated dependencies described in the prior report. This [runner](REA-evidence/india.cjs) reuses verify.cjs's CLI wrapper and a fresh Chrome profile. Playwright navigated to the two public URLs, both HTTP 200. For each URL the runner invoked the following commands with the selected target ID. Use a fresh port and target from that session for manual repeats.

```powershell
$exe = 'runtime/node_modules/node-win-x64/bin/node.exe'
& $exe local/scripts/rea.mjs list-browser-targets http://127.0.0.1:19461 --json --full-output
& $exe local/scripts/rea.mjs inspect-web-page http://127.0.0.1:19461 F7882679FC8671E06F6FA6C0164FD428 --include-accessibility-text --observation-ms 1000 --json --full-output
```

|Live resource|CLI outputs and command digests|Observed data.normalized_result.accessibility.nodes|
|---|---|---|
|[PTV hybrid article](https://blog.ptvgroup.com/en/technologyplus/mesoscopic-and-hybrid-simulations-in-ptv-vissim/)|[Discovery](REA-evidence/india-results/hybrid-targets.stdout) · [Capture](REA-evidence/india-results/hybrid.stdout) · [Command](REA-evidence/india-results/hybrid.command.json)|168–189 list mesoscopic principles, hybrid comparison, demonstration and limitations. ID starts ev_ff33545569e9.|
|[COM course](https://training.ptvgroup.com/en/courses/tr-t0205)|[Discovery](REA-evidence/india-results/com-targets.stdout) · [Capture](REA-evidence/india-results/com.stdout) · [Command](REA-evidence/india-results/com.command.json)|211–223 identify Python, help and object changes before and during simulation. ID starts ev_d8a37de5c687.|

The corresponding .stderr, .navigation.json and .command.json records retain invocation details. The inspection captures accessible browser structure after attachment. Reading the hybrid article separately supports the event-based description. Course text establishes a public automation capability, without a machine-readable COM type library or a successful COM session.

## Evidence to requirements

Prior [tutorial capture](REA-evidence/results/tutorial.stdout) and [pointer index](REA-evidence/results/index.json) document connector shapes on pp. 13–14, relative demand on p. 18, group and head assignment on pp. 25–29, lateral settings on p. 31 and movement evaluation on pp. 71–75. [FAQ nodes 1099–1100](REA-evidence/results/faq.stdout) describe Wiedemann and priority rules. REA observed a rendered pypdf transcript and live HTML. The relationships below are human inferences.

```mermaid
flowchart LR
 A[Link geometry] --> B[Connector movement]
 C[Input and composition] --> D[Route choice]
 D --> B
 E[Controller] --> F[Group and stop line]
 F --> B
 B --> G[Movement counts and delay]
```

The diagram and schema are analyst reconstructions. Website UI nodes belong to the public pages. REA supplied no desktop component graph, private database, movement algorithm, API signatures or executable trace. The earlier Windows native-control failure for the prototype is recorded in [error output](REA-evidence/results/prototype.stdout). No restrictions were bypassed. The trajectory model, spatial grid and numerical coefficients are independent design decisions informed by the [research review](Indian-Traffic-Research.md).
