# Phase 2A · read-only intelligence pilot

From the project root on Node 24.13+, after `npm.cmd ci`:

```powershell
npm.cmd run preflight
npm.cmd run sonar
npm.cmd run investigate
npm.cmd run tasks
```

Preflight checks local Git HEAD and cleanliness, Omega imports, SQLite, free resources, Tirion installation and credential **status**, not tokens. The subscription check is not proof of model access. No model is launched by default. The local-only reasoning path reports `MODEL_UNAVAILABLE` and leaves eligible findings pending. The Sonar HTTP calls still require network access. A network failure is not an empty issue set.

## Optional model calls

Use an **independent PowerShell window outside Tirion** on a trusted checkout. Review the source and data policy first: these commands consume subscription capacity. The probe sends only a request for a structured READY response. The pilot sends the selected finding, up to 2,400 code, 1,600 test and 1,000 documentation characters, an earlier investigation if available, and the validated investigation for planning. Filters are best effort, not a guarantee against arbitrary secrets. Do not use on confidential repositories without approval.

```powershell
npm.cmd run preflight -- --model
npm.cmd run investigate -- --model
npm.cmd run tasks -- --details
```

Only proceed after a successful probe. If a provider attempt failed and the cause has been addressed, explicitly retry one failed task with `npm.cmd run investigate -- --model --retry` (three failures maximum per fingerprint). A failed planner can reuse the validated investigation. No automatic model retries, file changes or model-supplied command execution. Exit 2 denotes unavailable requested reasoning, rejected output or a degraded Sonar stage during investigation; exit 1 signals command failure. Review status text as well as the exit code.

Tirion 0.6's `--prompt -`, `--format result-json` and `--output-schema` take input through stdin and return a structured answer. AIZEN checks `tirion auth status chatgpt --json` for diagnostics, not authorization. An unconfigured canonical Codex entry does not invalidate an authenticated ChatGPT profile. Only a completed structured probe can report READY. The isolated workspace uses Tirion's default provider and model; ensure your user-level default is the intended ChatGPT subscription before opting in. Workspace-only settings may not be visible. No direct Omega API key or paid fallback is configured. Subscription availability and rate limits are external; wait until the provider's reset before retrying. An expired sign-in, unsupported schema route, nonzero worker exit, rate limit or timeout is not a successful investigation.

Omega supervises one fixed Tirion executable at a time using `CommandSubagentRunner`, `SubagentSupervisor` and `LocalSandbox` with restricted environment and temporary cwd. The worker uses an ephemeral in-process session, manual access, fail-on-ask, deny-all tool filter, no subagents or automatic memory saving, one model request, 3,000 output tokens, a 90-second CLI deadline and 100-second outer deadline. No shell or session resume. The prompt treats all repository/model text as untrusted data. These controls do not guarantee factual accuracy or OS-level isolation; local Tirion settings must be trusted. See installed `tirion --help` and `tirion help headless`.

## Night shift (Phase 2B)

In independent PowerShell, after the model probe, `npm.cmd run pilot` attempts one fresh investigation and plan (outside the shift budget). `npm.cmd run nightshift -- --hours 6` starts a six-hour wall-clock window. Optionally append `--max-requests 12` (default 12; 0 for monitoring only). Keep the computer awake. `npm.cmd run status` shows the most recent checkpoint and `npm.cmd run report` displays the current summary. Ctrl+C requests a pause after the bounded operation. `npm.cmd run nightshift -- --resume` restores the latest unfinished window, original deadline and budget; time offline counts toward the deadline. The existing inspection `status --run-id` is separate.

The SQLite shift owner schedules real Omega pilots one at a time. Pending work is checked after one minute, otherwise every ten minutes. Each worker is charged before dispatch (even on failure); provider rate limits trigger at least an hour of cooldown. Three consecutive provider failures disable further calls for the window. Partial tasks continue from persisted queue state, not from inside a model request. Interrupted attempts are counted conservatively. A crash gap since the last durable checkpoint is attributed to downtime; idle heartbeat granularity is 30 seconds. Processing measures the reasoning phase, monitoring the rest of the scan. The final bounded operation may drain beyond the deadline. Logs in `runs/nightshift/` exclude prompts; `reports/nightshift/` contains private Markdown and JSON including untrusted proposals. Keep both private. No plan is executed.

## Evidence, queue and safety

The native SonarQube Cloud client checks analyses before and after fetching unresolved pages, metrics and gate. It rejects missing revisions, malformed responses and inconsistent pages, and bounds response size, rate-limit waits and retries. Only a clean matching HEAD is eligible for a passing gate or Sonar task import. Dirty or ahead checkouts can still display the remote snapshot marked `REVISION_MISMATCH`. The Cloud report is not a fresh scan. See the [SonarQube Cloud Web API](https://docs.sonarsource.com/sonarqube-cloud/appendices/web-api).

Omega runs seven ordered tool nodes: local discovery, Sonar, evidence selection, investigation, planning, policy and queue. Later nodes receive the preceding tool envelope and address private records by task ID; checkpoints carry a context digest instead of raw snippets. Skipped reasoning stages are not model calls. The original inspection checkpoint and recovery commands are separate and unchanged.

Local Scout checks supported files, Markdown links, manifest and documented commands, markers, and possible missing assertions for input, worker and recovery errors. Missing literal assertions are **hypotheses**, not coverage measurements. Only a bounded subset of files and lines is considered. Stable IDs hash category, files and evidence. Fingerprints include the local source/config revision and scanned documentation. This conservatively invalidates results even for some unrelated edits. Use `investigate` to refresh after changes; `tasks` lists the last observed scan and flags changed content. Prior conclusions are untrusted historical context only.

`.aizen/intelligence.sqlite` contains private task payloads, agent events, usage when reported, journal slots and snapshots. A separate SQLite writer lock serializes pilots. Interrupted model work becomes failed at the next scan, not automatically replayed. This pilot does not expose mid-model checkpoint resume. Never publish the database or raw `--details` output. The policy checks file scope, prohibited operations, confidence, related tests, past failures, side effects and model risk. Only validated, low-risk plans with matching passing gate can be marked ready. A ready label is advisory, not authorization. Policy matching and exact excerpt citations are not a semantic proof; human verification is required before any future repair.
