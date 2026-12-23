# AIZEN — Autonomous Code Reliability Engineer

WeMakeDevs Night Shift Hackathon 2026 · Phase 1C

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

See [architecture](docs/architecture.md) and [verification](docs/verification.md).
