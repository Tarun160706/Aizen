# AIZEN — Autonomous Code Reliability Engineer

WeMakeDevs Night Shift Hackathon 2026 · Phase 1D

AIZEN's goal is overnight investigation, delegated repairs, independent verification and a morning engineering report. Today it runs a **read-only, deterministic Omega inspection**. It does not call a model, repair code, start Tirion workers or contact SonarQube.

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

No environment file or provider key is needed. Scripts use native TypeScript stripping; the build emits ESM in `dist/`. Tests run serially. Doctor checks the installed libraries and CLI launcher, not provider access.

Inspect counts selected source/config files and verifies line-leading TODO/FIXME comments. Zero findings means no verified markers in scope, not a clean bill of health. Public JSONL goes to `runs/`; review it before sharing. Never publish `.aizen/`: private SQLite checkpoints include paths. Use a trusted local checkout and normal directories for both storage locations.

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
