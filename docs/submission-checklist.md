# AIZEN · submission checklist

**WeMakeDevs Night Shift Hackathon 2026 · Tarun R**

## Before collecting evidence

- [ ] Leave the original workflow alone until its owner exits. Record the actual engine revision, run UUID, start, deadline and terminal event in UTC. Never substitute the dashboard commit for the engine revision.
- [ ] Follow the [evidence guide](evidence-guide.md) for `c25f2a8c-3fdd-4323-8731-56c837f258d2`. Stop if incomplete or inconsistent. Explain downtime, skipped work, budget exhaustion and provider failures; report reservations separately from confirmed model responses.
- [ ] Retain private originals and hashes. Review all three copies offline. Keep model text, databases, credentials, machine paths and unrelated logs out of the submission unless the text is explicitly cleared for publication.
- [ ] Confirm dashboard ingestion, event count and final report agreement. Inspect exports before recording. Commit only the reviewed JSONL, JSON and Markdown at the expected paths. Never publish the review folder.

## Reproduce the submission

- [ ] Follow the [judge quick start](../README.md) in a clean checkout. Record the tested commit, Node/npm versions, test counts and build result. Phase 4's 54 passing tests are historical, not CI for a later revision.
- [ ] Start the dashboard without environment overrides. Check Recovery Lab, the selected report, filters, presentation mode, narration fallback and exports. If multiple reports exist, document the selected ID using [dashboard setup](../dashboard/README.md).
- [ ] Demonstrate both [recovery outcomes](recovery.md) on isolated fixtures. Do not conflate these process-kill trials with the six-hour shift or claim a source repair.
- [ ] Verify the public repository and demo links while signed out. Remove notifications, personal paths, account information and private terminal output from recordings.

## Publication gate

- [ ] Check `git status --short --branch`, `git diff --stat main...HEAD`, `git diff --check main...HEAD` and the complete staged file list. Check author and committer no-reply identities. Review all commits, not just the tip.
- [ ] Historical commit `4f5ee2d` used a local Windows drive and project folder plus a shift UUID. `2c07c3d` removed the runtime dependency. The old path reveals a machine layout but no username; the UUID is a correlation identifier, not a credential. Together they can link a submission to private records. Confirm that disclosure is acceptable. Do not rewrite history as part of this checklist.
- [ ] After the original run is safe and the integration owner approves, refresh branch information and confirm `git merge-base --is-ancestor main feature/dashboard` exits 0. If not, stop and review divergence. Integrate only with explicit approval and recheck the final tree before publishing.
- [ ] Compare [SonarQube Cloud](https://sonarcloud.io/summary/overall?id=Tarun160706_Aizen&branch=main) with the exact published SHA. Keep the gate and `typescript:S8786` marked pending until a matching analysis confirms the result.
- [ ] Submit the [repository](https://github.com/Tarun160706/Aizen), reviewed demo and evidence links. State limitations and any missing evidence explicitly.
