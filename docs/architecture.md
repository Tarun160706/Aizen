# Phase 1D architecture

`src/cli/inspect.ts` calls `inspect(root, stateDir?)`. The orchestration module registers two local tools with `createOmega`, builds ordered `toolStep` nodes with `defineWorkflow`, and passes the resulting graph and runtime to `AgentWorkflowRunner.run`. Omega supplies input and final nodes. No custom scheduler or provider is involved.

Scout walks regular files, skipping symlinks, hidden paths, known output trees, credential name patterns and common generated artifacts. It counts selected JS/TS, Python, Go, Rust, Java and config files. Marker scanning is limited to source files up to 1 MiB. Comments must begin with `//` or `#` followed by TODO or FIXME. This is a heuristic, not syntax analysis or a secret scanner.

Investigator checks the incoming Omega tool result's name and success flag, then independently rescans the checkout. Only matching file, line and marker tuples survive. TODO is low severity and FIXME medium; both are maintenance indicators, not proven defects. The public reference is SHA-256 of the slash-separated relative path plus a separate line number and marker. Match the digest against paths in the private Scout output. Digests are not encryption.

`openRun` owns a UUID-named SQLite database under `.aizen/` (overridable separately from the checkout). Ordered events describe state; the latest event is the last recorded transition. `onCheckpoint` synchronously stores each Omega snapshot and runtime run ID. Task completions use Omega's successful step-finished events. JSONL is a separate flushed projection, not an atomic transaction with SQLite. Only fixed event fields, counts and verified references are published; raw exceptions, file contents, provider output and environment values are not logged. SQLite is local, unencrypted and ignored by Git.

Phase 1D adds a `run` row as the authoritative lifecycle state, stable task IDs, an `audit` stream, versioned checkpoint digests, an operation ledger and Omega's own SQLite tool journal. A separate SQLite writer lock excludes concurrent owners. `resume` reconstructs the same graph; Omega, not the ledger, determines the next node. See [recovery](recovery.md) for crash windows and limitations.

`src/integrations/omega/worker.ts` supervises a fixed Node fixture worker with Omega `LocalSandbox`, `CommandSubagentRunner` and `SubagentSupervisor`. The recovery supervisor uses direct Node IPC instead, so it can terminate precisely its own workflow child. There is no automatic repair, real Tirion worker, model, scheduling, semantic memory or connected SonarQube integration.
