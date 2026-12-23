# Verification record

## SonarQube Cloud remediation — local verification

Reported baseline: `Tarun160706_Aizen`, `main`, `119068344c242443a6b1e0e74f9f47eb2588219b`. **Remote reanalysis pending**; no updated rating, issue closure or quality gate is claimed.

- `typescript:S2871` (two critical bugs): `src/agents/repository.ts` and `src/integrations/omega/inspect-worker.ts` used implicit UTF-16 sorting for filenames and environment names. Both now use the shared `en-US` locale comparator with explicit case handling and a code-unit tie-break for distinct equivalent strings. Revision hashing separately retains the exact Phase 1D code-unit order. Existing revision and checkpoint guards remain active.
- `typescript:S4036` (minor vulnerability): `src/cli/doctor.ts` resolved Git and lookup helpers through inherited PATH. `src/cli/executables.ts` checks fixed absolute candidates, rejects noncanonical, nonregular and working-tree targets, and checks POSIX ownership and write permissions. Git runs shell-free with fixed arguments, restricted environment and a five-second timeout. Optional Tirion is detected without executing it. Windows assumes protected standard install directories; this is not binary signature or ACL verification.

Windows Node 24.13.0: typecheck, build, tests, doctor, inspect and recovery demo exited 0. All 18 prior tests and four new tests passed (22 total, zero failures/skips). Coverage includes mixed case, Unicode ties, legacy revision bytes, worker environment order, unexpected and relative paths, missing candidates and PATH independence. [Inspection](../runs/23474e36-b8e1-4847-879a-895af07aac03.jsonl) persisted five checkpoints and two succeeded journal slots. [Pre-write recovery](../runs/recovery/a535c80d-0b46-4a0a-8411-1bb4976a57c6.jsonl) resumed only Investigator; [post-write recovery](../runs/recovery/a5f90bfb-129f-465a-97c0-cbe7beb72553.jsonl) quarantined the uncertain effect. Both recorded zero duplicate writes. Linux CI was not run locally.

## Phase 1D — Windows process recovery

The separate `npm.cmd run typecheck`, `npm.cmd run build`, `npm.cmd test`, `npm.cmd run doctor`, `npm.cmd run inspect` and three `npm.cmd run demo:recovery` commands each exited 0. Tests: 18 passed, none skipped or failed. The seven baseline tests remain unchanged. The six worker tests verified restricted environment and cwd, file-size output, failure, timeout, cancellation, malformed output and overflow. Tests checked child disappearance; no trial Node PIDs or temporary fixture directories remained at verification.

[Inspection](../runs/81647e0b-9a40-4173-87b7-4c8989e272e1.jsonl): 17 source files, 2 configurations, zero candidates. Read-only SQLite inspection showed five checkpoints, two succeeded journal slots, one attempt per operation and `integrity_check` = `ok`. Both status and [completed resume](../runs/81647e0b-9a40-4173-87b7-4c8989e272e1.recovery.jsonl) exited 0 without extra attempts.

| Trial | Before write: recovered | After write: quarantined | Duplicate writes |
|---|---|---|---:|
| 1 | [8618.8 ms](../runs/recovery/d86573c2-5ef2-4752-a0df-933272705500.jsonl) | [10208.3 ms](../runs/recovery/045cd0ed-45a2-4ee8-a97a-4bae2e99d7ea.jsonl) | 0 |
| 2 | [11281.8 ms](../runs/recovery/2f5b57f7-87a9-451d-a2e6-49e953170f7b.jsonl) | [8037.4 ms](../runs/recovery/8aaecab9-4bfb-4c40-b302-70fb878907e6.jsonl) | 0 |
| 3 | [8467.2 ms](../runs/recovery/d4e8378c-7641-4b70-82f5-896b6d538005.jsonl) | [9148.3 ms](../runs/recovery/68eeb01e-8b0c-4942-8769-31f929d2195f.jsonl) | 0 |

Each duration includes fresh Node startup. Each trial used two separate owned-child terminations. Before-write recovery resumed only Investigator. After-write recovery exited 2 by design and dispatched nothing. The earlier development pilot (`c3d5e7c4…`, `366c760b…`) is separate from these three final trials. An initial development assertion expected two succeeded Omega slots after restart; installed 1.9.0 intentionally retains the interrupted slot as started. See [recovery semantics](recovery.md). The missing-journal warning no longer occurs; the experimental SQLite warning remains. No power-loss, real repair worker or connected SonarQube analysis is claimed.

## Phase 1C — historical baseline

Windows, Node 24.13.0, npm 11.6.2, Git 2.53.0.windows.1. All four Omega packages resolve to 1.9.0. PowerShell 5.1 rejects `&&` in command text; run README commands individually. The `@future-agi/omega` package has a bin launcher (`omega-launch.cjs`), not an importable root (`ERR_MODULE_NOT_FOUND`). Doctor imports core, SDK and memory and checks the CLI separately. Tirion was found on PATH; `tirion doctor` exited 0. This is a machine check, not code review or connected analysis.

Typecheck and build succeeded. Seven Node tests passed, including real tool handoff equality, stale candidate rejection, public evidence filtering and reopened SQLite checks. The run [586843e7-2bc0-49d5-ab8e-4dbe5cc1dd1c](../runs/586843e7-2bc0-49d5-ab8e-4dbe5cc1dd1c.jsonl) inspected eight source and two configuration files, with no candidates. Its six JSONL events show two distinct task IDs. The private database contained six events and five checkpoint callbacks: next nodes Scout, Investigator, final, then two empty frontiers at superstep 3. These are not five distinct steps.

Installed `omega-core/dist/framework.d.ts`, `workflow.d.ts`, `types.d.ts` and `subagents.d.ts` and a local runtime probe informed the integration. The probe confirmed the previous tool's result envelope is passed to the next tool and final output is unwrapped. `AgentWorkflowRunner.resume` is declared; `FileMemoryStore`, `CommandSubagentRunner` and `SubagentSupervisor` are exported. Supervisor supports start, wait and cancel. These capabilities were investigated, not exercised as recovery, model memory or Windows child-process integrations.

Official [Omega](https://github.com/future-agi/omega) cookbook references (v1.0.1, not the installed version): [39: checkpoint and resume](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/39-crash-safe-workflow/index.mjs), [41: scheduling and queue draining](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/41-nightly-scheduled-agent/index.mjs), [52: CLI worker supervision](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/52-supervise-cli-subagents/index.mjs). Local 1.9.0 behavior takes precedence.

Node prints an experimental SQLite warning. Omega warns `OMEGA_WORKFLOW_TOOL_JOURNAL_ABSENT`: tools may rerun on resume. No process-kill test, recovery guarantee, six-hour run or SonarQube result is claimed.
