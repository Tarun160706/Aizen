# AIZEN dashboard

Run `npm run dashboard` from the dashboard worktree (Windows PowerShell: `npm.cmd run dashboard`). Open http://127.0.0.1:4173. Node 24.13+ runs the server and the existing Sonar client directly; no install or build is needed for this view.

By default `npm.cmd run dashboard` reads this repository. Open **Recovery Lab** (5) for the published recovery recordings. Private shift reports are not bundled. A single UUID-named report is selected automatically and stays selected until restart. With multiple reports, set `AIZEN_RUN_ID` to the filename without `.json`. For another trusted read-only evidence source, set the root to its repository directory, not its `reports` folder:

```powershell
$env:AIZEN_EVIDENCE_ROOT = (Resolve-Path ..\other-checkout).Path
$env:AIZEN_RUN_ID = '<shift-uuid>' # replace with the report UUID
npm.cmd run dashboard
```

Omit either variable when unnecessary. Use a fresh shell to return to defaults. Never point the root at untrusted Git repositories. The server reads `reports/nightshift/<id>.json`, `runs/nightshift/<id>.jsonl` and up to 64 UUID-named logs in `runs/recovery` (8 MiB per file). It generates exports from allowlisted fields rather than serving raw Markdown or JSON. Review free-form model text before sharing; pattern redaction cannot guarantee detection of arbitrary secrets.

Read-only Git checks use the evidence checkout, not dashboard HEAD. Cloud measures for Tarun160706_Aizen/main refresh at most every five minutes while polled. Missing or dirty checkout evidence cannot verify a passing gate. The dashboard never opens the runtime databases. A recorded RUNNING state is not a process health check. Wall time uses the browser clock; activity totals end at the report checkpoint. Reservations are not confirmed billable calls.

Use 1–7 to navigate, F for fullscreen, P for the guided tour, arrows to advance and Escape to exit. The recovery log selector includes both completed and quarantined runs. Print from Morning Briefing to save as PDF.

Focused checks: `node --test tests/integration/dashboard.test.js tests/unit/sonar.test.ts`.
