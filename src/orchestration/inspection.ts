import { AgentWorkflowRunner, createOmega, defineWorkflow, SqliteOmegaDurableTaskJournalStore,
  toolStep, type ToolDefinition } from '@future-agi/omega-core';
import { investigate, revision, scout } from '../agents/repository.ts';
import { openRun } from '../persistence/run.ts';
import { operate, recoverOperations, resultOf, type Stage } from '../persistence/ledger.ts';
import { statSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

type Summary = ReturnType<typeof investigate>;
export type Fixture = { before: (stage: Stage) => Promise<void>; write: (stage: Stage) => Promise<string> };

export async function inspect(root: string, stateDir?: string, resumeId?: string, fixture?: Fixture) {
  if (!root.trim() || !statSync(root).isDirectory()) throw new TypeError('Repository root required');
  const run = openRun(root, stateDir, resumeId, !!fixture);
  const { runId, database, log, db, audit } = run;
  const started = performance.now();
  let stage: Stage | 'workflow' = 'workflow';
  let store: SqliteOmegaDurableTaskJournalStore | undefined;
  let executing = false;
  async function task<T>(type: Stage, input: unknown, work: () => T) {
    stage = type;
    run.step(type, 'started');
    const identity = { runId, taskId: run.tasks[type], revision: run.revision, type, input };
    const reused = () => audit('COMPLETED_OPERATION_REUSED', { stage: type });
    return operate(db, identity, async () => {
      if (fixture) {
        await fixture.before(type);
        await operate(db, { ...identity, type: `${type}.artifact` }, () => fixture.write(type), reused);
      }
      return work();
    }, reused);
  }
  const tools: ToolDefinition[] = [
    { name: 'scout', description: 'Discover repository maintenance markers', inputSchema: { type: 'object' },
      annotations: { idempotent: true },
      execute() { return task('scout', { runId }, () => scout(root)); } },
    { name: 'investigator', description: 'Verify markers against disk', inputSchema: { type: 'object' },
      annotations: { idempotent: true },
      execute(input) {
        if (input.name !== 'scout' || input.ok !== true) throw new Error('Missing Scout result');
        return task('investigator', input.content, () => investigate(root, input.content));
      } },
  ];
  try {
    const saved = resumeId ? run.latest() : undefined;
    if (saved) {
      if (run.status === 'COMPLETED' && saved.checkpoint.phase !== 'finished') throw new Error('Inconsistent terminal state');
      if (run.status === 'COMPLETED') {
        const summary = resultOf<Summary>(db, 'investigator');
        audit('COMPLETED_OPERATION_REUSED', { stage: 'investigator' });
        return { runId, database, log, summary, steps: [], reused: true };
      }
      if (run.status !== 'RUNNING') throw new Error('Run requires review');
      audit('RECOVERY_STARTED', { checkpoint: saved.checkpoint.id });
      if (recoverOperations(db) || revision(root) !== run.revision) {
        db.exec("UPDATE run SET status='RECONCILIATION_REQUIRED'");
        audit('RECONCILIATION_REQUIRED');
        throw new Error('Reconciliation required');
      }
      for (const name of ['scout', 'investigator'] as const) {
        if (saved.checkpoint.completedNodeIds.includes(name)) {
          resultOf(db, name);
          audit('COMPLETED_OPERATION_REUSED', { stage: name });
        }
      }
      if (saved.checkpoint.phase === 'finished') {
        // Omega committed the terminal snapshot before the application recorded completion.
        const summary = resultOf<Summary>(db, 'investigator');
        audit('RECOVERY_COMPLETED', { durationMs: performance.now() - started, terminalSnapshot: true });
        run.finish(summary);
        return { runId, database, log, summary, steps: [], reused: true };
      }
    } else run.start();
    store = await SqliteOmegaDurableTaskJournalStore.open(database);
    const graph = defineWorkflow({ name: 'Aizen inspection', steps: tools.map(tool => toolStep(tool.name, tool)) });
    let restored = false;
    const runner = new AgentWorkflowRunner({
      runtime: createOmega({ tools }).runtime,
      journal: { store, runId },
      onCheckpoint: (checkpoint, context) => run.checkpoint(checkpoint, context.workflowRunId),
      onEvent(event) {
        if (saved && !restored && event.kind === 'workflow.started') {
          restored = true;
          audit('CHECKPOINT_RESTORED', { checkpoint: saved.checkpoint.id, omegaId: event.workflowRunId });
        }
        if (event.kind === 'workflow.step.finished' && (event.nodeId === 'scout' || event.nodeId === 'investigator')
          && event.step?.status === 'succeeded') {
          run.step(event.nodeId, 'completed');
          stage = 'workflow';
        }
      },
    });
    executing = true;
    const input = { input: { runId }, sessionId: runId };
    const result = saved ? await runner.resume(graph.workflow, input, saved) : await runner.run(graph.workflow, input);
    const summary = resultOf<Summary>(db, 'investigator');
    if (result.status !== 'succeeded' || !isDeepStrictEqual(result.output, summary)) {
      throw new Error('Omega inspection did not return a verified summary');
    }
    if (saved) audit('RECOVERY_COMPLETED', { durationMs: performance.now() - started });
    run.finish(summary);
    return { runId, log, database, summary, steps: result.steps, reused: false };
  } catch (error) {
    if (executing) run.fail(stage);
    throw error;
  } finally {
    try { store?.close(); } finally { run.close(); }
  }
}
