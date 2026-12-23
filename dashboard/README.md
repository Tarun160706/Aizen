# AIZEN dashboard

Run `npm run dashboard` from the dashboard worktree (Windows PowerShell: `npm.cmd run dashboard`). Open http://127.0.0.1:4173. Node 24.13+ runs the server and the existing Sonar client directly; no install or build is needed for this view.

Defaults: `AIZEN_EVIDENCE_ROOT=E:\Aizen`, `AIZEN_RUN_ID=c25f2a8c-3fdd-4323-8731-56c837f258d2`. Set these in the dashboard shell before startup to change the trusted checkout or shift. Never point the root at untrusted Git repositories. The server reads `reports/nightshift/<id>.json`, `runs/nightshift/<id>.jsonl` and up to 64 UUID-named logs in `runs/recovery` (8 MiB per file). It generates exports from allowlisted fields rather than serving raw Markdown or JSON. Review free-form model text before sharing; pattern redaction cannot guarantee detection of arbitrary secrets.

Read-only Git checks use the evidence checkout, not dashboard HEAD. Cloud measures for Tarun160706_Aizen/main refresh at most every five minutes while polled. Missing or dirty checkout evidence cannot verify a passing gate. The dashboard never opens the runtime databases. A recorded RUNNING state is not a process health check. Wall time uses the browser clock; activity totals end at the report checkpoint. Reservations are not confirmed billable calls.

Use 1–7 to navigate, F for fullscreen, P for the guided tour, arrows to advance and Escape to exit. The recovery log selector includes both completed and quarantined runs. Print from Morning Briefing to save as PDF.

Focused checks: `node --test tests/integration/dashboard.test.js tests/unit/sonar.test.ts`.
