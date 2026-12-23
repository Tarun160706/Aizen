import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AgentWorkflowCheckpoint } from '@future-agi/omega-core';
import type { investigate } from '../agents/repository.ts';

export function openRun(root: string, stateDir = join(root, '.aizen')) {
  const runId = randomUUID();
  const start = performance.now();
  const publicDir = join(root, 'runs');
  mkdirSync(publicDir, { recursive: true });
  mkdirSync(stateDir, { recursive: true });
  const log = join(publicDir, `${runId}.jsonl`);
  const database = join(stateDir, `${runId}.sqlite`);
  const db = new DatabaseSync(database);
  db.exec(`CREATE TABLE events(seq INTEGER PRIMARY KEY, payload TEXT NOT NULL);
    CREATE TABLE checkpoints(seq INTEGER PRIMARY KEY, omegaId TEXT, payload TEXT NOT NULL)`);
  const tasks = { scout: randomUUID(), investigator: randomUUID() };
  function record(event: object) {
    const payload = JSON.stringify({ runId, at: new Date().toISOString(), elapsedMs: performance.now() - start, ...event });
    db.prepare('INSERT INTO events(payload) VALUES (?)').run(payload);
    appendFileSync(log, payload + '\n', { flush: true });
  }
  return {
    runId, database, log,
    start: () => record({ status: 'running' }),
    step(stage: keyof typeof tasks, status: 'started' | 'completed') {
      record({ stage, taskId: tasks[stage], status });
    },
    checkpoint(checkpoint: AgentWorkflowCheckpoint, omegaId: string) {
      db.prepare('INSERT INTO checkpoints(omegaId,payload) VALUES (?,?)').run(omegaId, JSON.stringify(checkpoint));
    },
    finish: (summary: ReturnType<typeof investigate>) => record({ status: 'succeeded', summary }),
    fail: (stage: keyof typeof tasks | 'workflow') => record({ status: 'failed', stage,
      taskId: stage === 'workflow' ? undefined : tasks[stage], error: 'INSPECTION_FAILED' }),
    close: () => db.close(),
  };
}
