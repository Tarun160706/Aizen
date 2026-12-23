# AIZEN — Autonomous Code Reliability Engineer

**You sleep. AIZEN investigates, evaluates and prepares your engineering handover.**

`Node.js ≥24.13.0` `TypeScript 7.1.2` `Omega 1.9.0` `SQLite` `Tirion` `SonarQube Cloud`

AIZEN turns repository findings into an evidence-backed review queue. It runs bounded investigation cycles, records what happened and prepares a morning report. **It proposes repairs; it does not edit source, merge changes or certify its own proposals.**

[Repository](https://github.com/Tarun160706/Aizen) · [SonarQube Cloud: main](https://sonarcloud.io/summary/overall?id=Tarun160706_Aizen&branch=main) · [Evidence guide](docs/evidence-guide.md) · [Submission checklist](docs/submission-checklist.md)

## Judge quick start · installation

Use a trusted checkout, Git, Node.js 24.13+ and npm. Run from the repository root in Windows PowerShell 5.1. Elsewhere use `npm` instead of `npm.cmd`. Run one command at a time and check its exit status.

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd run dashboard
```

Installation needs registry access or a populated cache. The remaining checks need no model credentials. Open **http://127.0.0.1:4173** and press **5** for Recovery Lab. Select a published recording and compare restoration with reconciliation. A fresh clone may have no shift report; that is not a failed run. Stop the dashboard with Ctrl+C or use a second terminal.

| Evaluate | PowerShell command | Requirements and effect |
| --- | --- | --- |
| Local runtime | `npm.cmd run doctor` | Checks installation, not model access |
| Deterministic inspection | `npm.cmd run inspect` | Local files; writes a private checkpoint and JSONL |
| Automatic interruption demo | `npm.cmd run demo:recovery` | Local isolated fixtures; writes new recovery logs |
| Manual interruption demo | `npm.cmd run demo:recovery -- --manual` | Same barriers, prompted by Enter |
| Public quality analysis | `npm.cmd run sonar` | Network; reads public main analysis, not a local scan |
| Environment preflight | `npm.cmd run preflight` | Local diagnostics and public Sonar network check; no model call |
| Collect findings | `npm.cmd run investigate` | Sonar network access; reasoning disabled |
| Test the configured model | `npm.cmd run preflight -- --model` | Authenticated Tirion, network, consumes capacity |
| Investigate and propose | `npm.cmd run investigate -- --model` | Opt-in model access and eligible evidence |
| Inspect queue | `npm.cmd run tasks -- --details` | Local task state; may contain private text |
| Start a new shift | `npm.cmd run nightshift -- --hours 6 --max-requests 12` | Own checkout, network and configured model; not needed for replay |
| Check latest shift | `npm.cmd run status` | Local SQLite state, not a downloaded report |
| Read morning handover | `npm.cmd run report` | Displays latest stored shift details; the shift writes Markdown and JSON automatically |

## The problem and why AIZEN exists

A marker, a static-analysis issue and a model hypothesis are different kinds of evidence. A developer returning to a long-running job needs to know which findings were investigated, what was interrupted and what still requires judgment. AIZEN keeps those distinctions in the handover instead of treating every suggestion as a completed fix.

## How AIZEN works · capabilities and system architecture

The shift scheduler runs one Omega workflow at a time. The seven named stages are ordered tools, not seven independent language models. Reporting happens outside the tool graph.

```mermaid
flowchart TD
  S[Shift scheduler] --> O[Omega orchestration]
  O --> R[Repository Scout] --> Q[SonarQube Scout]
  Q --> E[Evidence collection] --> I[AI Investigator]
  I --> P[AI Repair Planner] --> V[Risk evaluation]
  V --> T[(Persistent task queue)]
  T --> H[Shift snapshot and morning reporting]
```

### Agent responsibilities

| Stage | Responsibility |
| --- | --- |
| Repository Scout | Identify local maintenance candidates, including documentation gaps and explicit markers. A review hypothesis is not a verified defect. |
| SonarQube Scout | Fetch public issues and measures; retain analysis revision and failures. |
| Evidence collection | Select eligible work, fingerprint it and bound the source, test and documentation excerpts. |
| AI Investigator | When enabled, request a structured explanation, supporting evidence and uncertainty. |
| AI Repair Planner | Use a validated investigation to propose scope, regression checks and rollback. |
| Risk evaluation | Apply deterministic policy, including review and blocking decisions, independently of model confidence. |
| Persistent queue | Store outcomes and history; reuse matching work instead of manufacturing new tasks. |

### Omega integration

[The intelligence workflow](src/orchestration/intelligence.ts) registers tools with `createOmega`, validates handoffs and runs `defineWorkflow` through `AgentWorkflowRunner`. SQLite stores the Omega task journal and checkpoint snapshots. The separate [deterministic inspection](docs/architecture.md) verifies TODO/FIXME markers without a model. Zero matching markers is not proof that the code is defect-free.

### Tirion integration and model provider configuration

For live reasoning, install a compatible Tirion CLI on PATH and sign in with your own supported account. Select the intended provider and model in **user-level** Tirion settings; the isolated worker may not see workspace settings. The tested route uses the ChatGPT profile. AIZEN does not extract OAuth tokens or require a separate paid API key for local evaluation.

In an independent PowerShell window outside Tirion, run the model preflight above. Proceed only after a successful structured response, not just a sign-in diagnostic. The model receives selected, filtered excerpts; filtering is not a confidentiality guarantee. Review [provider setup, data limits and retries](docs/intelligence.md) before enabling investigation.

### SonarQube Cloud integration

The client reads `Tarun160706_Aizen/main`. Compare the returned analysis SHA with a clean checkout before relying on its gate. Offline, stale or mismatched results are not passes. [Historical verification](docs/verification.md) records an earlier baseline. Phase 4 changed the email redaction expression for `typescript:S8786` locally; closure and the gate for newer commits require a matching remote analysis.

## Durable execution and recovery

```mermaid
flowchart TD
  W[Inspection workflow] --> C[(SQLite checkpoint and tool journal)]
  C --> K[Owned child interrupted at a barrier]
  K --> F[Fresh process with original run ID]
  F --> R[Validate and restore checkpoint]
  R --> U[Reuse completed Scout work]
  U --> D{Safe to repeat remaining work?}
  D -->|Yes| A[Resume inspection]
  D -->|Uncertain write| B[Quarantine for reconciliation]
```

### Reproduce the pull-the-plug demonstration

Run either recovery command above. In manual mode, press Enter at each barrier; the supervisor terminates **its own fixture child**. Do not kill a production process. Before the write, recovery reuses completed work and resumes. After a write but before its receipt, the operation ledger cannot prove the effect is safe to repeat. Expect `RECONCILIATION_REQUIRED`, not a second write. Inspect `runs/recovery/` or replay the logs in Recovery Lab. This tests process interruption, not power loss or arbitrary exactly-once effects. [Recovery protocol](docs/recovery.md)

## Autonomous maintenance · running a genuine night shift

After preflight, use the six-hour command above in your own idle checkout. Keep the machine awake. The default budget is 12 model reservations; `--max-requests 0` selects monitoring only. Reservations precede dispatch and need not equal successful calls. Monitoring continues after exhaustion or provider backoff. Scans need not select every candidate; repeated fingerprints can update existing records.

Use `status` from another terminal. Ctrl+C requests a pause after the bounded operation. `npm.cmd run nightshift -- --resume` resumes an unfinished window using its original deadline and budget. Offline time counts as downtime. This resumes **shift state**, not a partially completed model request. The deadline is wall time, not six hours of continuous inference.

## Dashboard walkthrough

```mermaid
flowchart LR
  J[Shift JSON and JSONL] --> S[Read-only loopback server]
  R[Recovery JSONL] --> S
  Q[Git revision and public Sonar analysis] --> S
  S --> D[Dashboard interface]
  D --> X[Markdown and sanitized JSON exports]
  D --> Y[Print or save as PDF]
```

| Key | View | What to check |
| --- | --- | --- |
| 1 | Mission Control | Wall time, activity distribution and request budget |
| 2 | Agent Network | Select a component to follow the architecture, not a live execution trace |
| 3 | Intelligence | Filter risk and status; expand evidence and proposed changes |
| 4 | Quality Centre | Compare commit IDs, gate, ratings and outstanding issues |
| 5 | Recovery Lab | Replay actual checkpoints, interruption and quarantine |
| 6 | Event Timeline | Inspect cycles and collapse heartbeats |
| 7 | Morning Briefing | Review priorities, use local narration if available, print or export |

Press **P** for presentation mode, arrows to advance, **F** for fullscreen and **Escape** to exit. The server defaults to this repository. Set `AIZEN_EVIDENCE_ROOT` for a trusted external checkout and `AIZEN_RUN_ID` to disambiguate reports. [Dashboard configuration](dashboard/README.md)

## Morning engineering report

The [shift writer](src/persistence/shift.ts) refreshes `reports/nightshift/<id>.json` and `.md` at checkpoints. Compare the final status, activity totals, reservations, quality revision and outstanding reviews with `runs/nightshift/<id>.jsonl`. Treat proposals as untrusted input. A human must review, implement and test any change. Dashboard exports are projections, not replacements for the original evidence.

## Testing, evidence and reproducibility

Phase 4 at `2c07c3d`: **54 passed, 0 failed** (49 engine, 5 dashboard), with serial tests, typecheck and build passing. This is a recorded local result, not live CI. Tests use fixtures rather than a paid model. The build emits ESM in `dist/`.

[Published recovery recordings](runs/recovery/) are separate from the six-hour run. **Completion of that run is not claimed here.** Follow the [evidence guide](docs/evidence-guide.md) to validate a terminal checkpoint and prepare reviewed copies.

## Safety and limitations

- Keep `.aizen/`, credentials, raw model text and unreviewed shift files private. SQLite and JSONL are separate writes, not a single atomic transaction.
- A recorded `RUNNING` state is not a liveness check. Gaps, downtime and degraded scans belong in the report.
- Never run suggested commands without review. A plan is not an applied patch or evidence of passing tests.

## Future improvements

Add independently verified patch trials in disposable worktrees, stronger evidence provenance and broader recovery fault tests before considering any automated write path.

## Author and hackathon

[Tarun R](https://github.com/Tarun160706) · **WeMakeDevs Night Shift Hackathon 2026**

## AI Tools Used

- **Tirion** - Primary AI coding environment for implementation, debugging, testing and dashboard development.
- **OpenAI models through Tirion** - Structured investigations and repair planning during autonomous execution.
- **ChatGPT** - Architecture planning, technical guidance, troubleshooting, documentation review and presentation preparation.
- **OpenAI Codex** - Initial environment assessment and development assistance.

All autonomous execution evidence was generated by actual AIZEN workflows. Repair proposals require human review.
