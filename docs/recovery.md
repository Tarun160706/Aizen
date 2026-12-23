# Recovery verification

AIZEN protects a small, deterministic, local inspection. It does **not** promise exactly-once execution for arbitrary effects. The only writes performed as external test operations are two lines appended to an isolated fixture file.

```mermaid
sequenceDiagram
  participant P as Supervisor
  participant A as Omega child A
  participant D as SQLite
  participant B as Omega child B
  P->>A: fork isolated inspection
  A->>D: Scout result and checkpoint
  A->>D: Investigator RUNNING
  A->>P: IPC barrier (before or after write)
  P->>A: SIGKILL owned child
  P->>D: record observed exit
  P->>B: fork with original UUID
  B->>D: acquire lock, validate state
  alt safe to repeat read
    B->>B: runner.resume from Scout boundary
    B->>D: commit Investigator and final state
  else write outcome uncertain
    B->>D: RECONCILIATION_REQUIRED; no replay
  end
  P->>D: verify operations, journal and artifact counts
```

## State and ownership

`openRun` stores one private `.aizen/<uuid>.sqlite` per run. `run` binds the workflow version, target revision and task UUIDs. `events` preserves the Phase 1C progress format. `audit` records checkpoint, ownership-process and recovery evidence. `checkpoints` stores the snapshot, originating Omega invocation ID and SHA-256 digest binding the snapshot to the version, invocation and logical run. SQLite commits each checkpoint and its audit event together. A separate `<uuid>.sqlite.owner` connection holds `BEGIN IMMEDIATE` until close. The OS releases this lock on death; the file may remain. No PID guesses or lock-file deletion are needed. Use local disk with working SQLite locks, not network storage.

`defineWorkflow`, `toolStep`, `createOmega` and `AgentWorkflowRunner.run` start the graph. Synchronous `onCheckpoint` stores each superstep; `onEvent` observes successful steps. `AgentWorkflowRunner.resume(graph.workflow, input, { checkpoint, runId })` takes the newest validated snapshot and the previous Omega invocation ID. The logical UUID and session remain stable, but Omega assigns a new invocation ID. A finished snapshot can close the gap before AIZEN's completion record without executing any tool. Completed requests reuse the stored result. An incompatible version, missing snapshot or broken digest blocks recovery rather than rewinding past a possibly executed operation.

## Two distinct records of work

`SqliteOmegaDurableTaskJournalStore.open(database)` supplies the runner's `journal: { store, runId }`. Omega 1.9.0 identifies a tool slot by workflow lineage, node, superstep, attempt and tool within the run/epoch and tenant. A succeeded slot replays its content. The installed `dist/workflow-tool-node-journal.js` explicitly runs repeatable tools again on an existing started/failed record **without rewriting that record**. Consequently the interrupted Investigator slot still says `started` after successful recovery. This is checked, not patched or hidden. The final ledger, Omega output and independent artifact counts establish the outcome. Only ledger-guarded tools are marked idempotent.

`operations` stores SHA-256 identities over run, task, type, input fingerprint and inspected revision. A unique run/type constraint is appropriate for this two-node, one-operation-per-type graph. A transaction commits PENDING intent; a conditional update claims RUNNING and increments the attempt. COMPLETED includes a result and its digest. A matching completed value is checked and reused. A failed read records FAILED. After owner loss, RUNNING becomes INTERRUPTED; reads can restart within a three-attempt ceiling. Uncertain artifact writes are quarantined as RECONCILIATION_REQUIRED before Omega can dispatch. There is no automatic override: review the external target and receipts independently. A changed input revision also blocks continuation. Ordinary inspections never append fixture artifacts.

## Reproduce on Windows PowerShell 5.1

From the checkout, use Node 24.13.0 and the locked dependencies. Run commands one at a time; `$LASTEXITCODE` immediately after each should be 0.

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd run doctor
npm.cmd run inspect
npm.cmd run demo:recovery
npm.cmd run demo:recovery
npm.cmd run demo:recovery
```

Each demo creates fresh `.aizen/trial-*` directories, writes a small marker fixture, waits for IPC readiness with Investigator in progress, checks the real Scout checkpoint and ownership lock, then kills only its forked process. The parent waits for exit before recording the interruption and starting a new process. It reopens SQLite, checks the two artifact lines, ledger attempts, journal and expected summary, exports sanitized `runs/recovery/<uuid>.jsonl`, then removes the isolated workspace. The second case intentionally exits **2** in the recovery child to indicate quarantine; the supervisor exits **0** only if both expected outcomes are verified. `TRIAL_VERIFIED.durationMs` includes fresh-process startup; `RECOVERY_COMPLETED.durationMs` measures in-process work.

### Manual pull-the-plug

```powershell
npm.cmd run demo:recovery -- --manual
```

At the first prompt, note the run ID and owned PID. Press Enter within 120 seconds. The parent force-kills that child, waits for exit and starts a fresh one. Check that only Investigator resumes. At the second prompt the write is already flushed but not acknowledged. Press Enter again and verify quarantine, zero duplicates and no resumed operations. Do not terminate the terminal or any unrelated process. The barrier is test synchronization, not a simulated exception.

For a real inspection, use the UUID from `inspect` or the running JSONL filename, not the deleted demo database:

```powershell
$id = Read-Host 'Inspection UUID'
npm.cmd run status -- --run-id $id
npm.cmd run resume -- --run-id $id
npm.cmd run status -- --run-id $id
```

## Limits

Only the tested local process failures are demonstrated, not power loss, disk corruption recovery, hostile state tampering or multi-host coordination. The revision covers selected paths and sizes plus contents up to 1 MiB; it is not a Git commit or an atomic checkout snapshot. Checksums are not authentication. Databases are unencrypted. JSONL is a separate projection and can lag SQLite. Phase 1C state is not migrated. A hard stop before the first checkpoint needs a new read-only run. An abandoned demo parent can leave its temporary directory. No automatic cleanup of unknown workspaces is attempted.

Worker tests use a separate fixed Node command and argument array, isolated cwd, restricted environment, one active worker, 4 KiB output budget and bounded timeouts. `SubagentSupervisor.start`/`wait` and abort signals are exercised with `CommandSubagentRunner` and `LocalSandbox`. This is not OS-level confinement or validation of a real coding worker. Do not grant write-capable workers access based on these tests alone.
