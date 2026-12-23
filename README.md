# AIZEN — Autonomous Code Reliability Engineer

WeMakeDevs Night Shift Hackathon 2026 · Phase 2A

AIZEN's goal is overnight investigation, delegated repairs, independent verification and a morning engineering report. `inspect` remains a deterministic Omega inspection. The separate [intelligence pilot](docs/intelligence.md) adds live public SonarQube evidence and optional supervised Tirion reasoning. It never applies a repair.

## Local setup

Use Node 24.13+ and npm from the project root. PowerShell 5.1:

```powershell
npm.cmd ci
npm.cmd run doctor
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd run inspect
```

Run `npm.cmd run dashboard` and open **Recovery Lab** to replay published evidence without a provider. See [dashboard setup and external evidence](dashboard/README.md) and [provider setup and your own night shift](docs/intelligence.md).

No environment file or provider key is needed. Scripts use native TypeScript stripping; the build emits ESM in `dist/`. Tests run serially. Doctor checks the installed libraries and CLI launcher, not provider access.

Inspect counts selected source/config files and verifies line-leading TODO/FIXME comments. Zero findings means no verified markers in scope, not a clean bill of health. Public JSONL goes to `runs/`; review it before sharing. Never publish `.aizen/`: private SQLite checkpoints include paths. Use a trusted local checkout and normal directories for both storage locations.

## Investigation pilot

```powershell
npm.cmd run preflight
npm.cmd run sonar
npm.cmd run investigate
npm.cmd run tasks
```

These commands do not send code to a model. To opt into one investigation and plan, see [standalone provider preflight and data boundaries](docs/intelligence.md). SonarQube Cloud checks use the public `Tarun160706_Aizen` main branch, not a scan of your working directory.

## Recovery verification

```powershell
npm.cmd run demo:recovery
npm.cmd run demo:recovery -- --manual
```

Each command runs two isolated tests: forced termination before an artifact write, then after the write but before its receipt. The first must resume, the second must stop for reconciliation. Manual mode pauses at each test barrier for Enter. Evidence is in `runs/recovery/`; the temporary databases are removed. No external service is required.

For ordinary Phase 1D inspection IDs, substitute the actual UUID printed by inspect:

```powershell
npm.cmd run status -- --run-id <uuid>
npm.cmd run resume -- --run-id <uuid>
```

Replace `<uuid>` before executing; PowerShell does not accept the literal angle brackets. Completed runs return their stored summary. Older Phase 1C databases are not migrated. See [recovery and limitations](docs/recovery.md), [architecture](docs/architecture.md) and [verification](docs/verification.md).
