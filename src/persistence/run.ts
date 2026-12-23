import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AgentWorkflowCheckpoint } from '@future-agi/omega-core';
import { revision, type investigate } from '../agents/repository.ts';
import { hash, now, schema, transaction, type Stage } from './ledger.ts';

const version = 'inspection:2:omega-1.9.0';
export function databasePath(dir: string, runId: string) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(runId)) throw new Error('Invalid run ID');
  return join(dir, `${runId}.sqlite`);
}

export function status(dir: string, runId: string) {
  const db = new DatabaseSync(databasePath(dir, runId), { readOnly: true });
  try {
    const run = db.prepare('SELECT runId,status FROM run WHERE runId=?').get(runId);
    if (!run) throw new Error('Unknown run');
    return { runId, status: run.status, operations: db.prepare('SELECT operationType,status,attempt FROM operations').all() };
  } finally { db.close(); }
}

export function openRun(root: string, stateDir = join(root, '.aizen'), resumeId?: string, demo = false) {
  const runId = resumeId ?? randomUUID();
  const start = performance.now();
  const database = databasePath(stateDir, runId);
  if (resumeId && !existsSync(database)) throw new Error('Unknown run');
  const publicDir = join(root, 'runs');
  mkdirSync(publicDir, { recursive: true });
  mkdirSync(stateDir, { recursive: true });
  const log = join(publicDir, `${runId}.jsonl`);
  // Separate SQLite file: the kernel releases its writer lock on process death.
  const lock = new DatabaseSync(`${database}.owner`);
  let connection: DatabaseSync | undefined;
  function close() {
    try { connection?.close(); } finally { lock.close(); }
  }
  try {
    lock.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE');
    const db = connection = new DatabaseSync(database);
    if (!resumeId) transaction(db, () => {
      db.exec(`${schema}; CREATE TABLE events(seq INTEGER PRIMARY KEY, payload TEXT NOT NULL);
        CREATE TABLE audit(seq INTEGER PRIMARY KEY, payload TEXT NOT NULL);
        CREATE TABLE checkpoints(seq INTEGER PRIMARY KEY, omegaId TEXT, payload TEXT NOT NULL, digest TEXT NOT NULL);
        CREATE TABLE run(runId TEXT PRIMARY KEY,version TEXT,revision TEXT,scout TEXT,investigator TEXT,status TEXT,demo INTEGER)`);
      db.prepare("INSERT INTO run VALUES(?,?,?,?,?,'RUNNING',?)")
        .run(runId, version, revision(root), randomUUID(), randomUUID(), Number(demo));
    });
    const meta = db.prepare('SELECT * FROM run WHERE runId=?').get(runId);
    if (!meta || meta.version !== version || meta.demo !== Number(demo)) throw new Error('Incompatible run');
    const tasks = { scout: String(meta.scout), investigator: String(meta.investigator) };
    const prior = db.prepare('SELECT payload FROM events ORDER BY seq DESC LIMIT 1').get();
    const offset = prior ? Number(JSON.parse(String(prior.payload)).elapsedMs) : 0;
    function record(event: object) {
      const payload = JSON.stringify({ runId, at: now(), elapsedMs: offset + performance.now() - start, ...event });
      db.prepare('INSERT INTO events(payload) VALUES (?)').run(payload);
      appendFileSync(log, payload + '\n', { flush: true });
    }
    function audit(event: string, details: object = {}) {
      const payload = JSON.stringify({ runId, at: now(), pid: process.pid, event, ...details });
      db.prepare('INSERT INTO audit(payload) VALUES (?)').run(payload);
      if (!demo && resumeId) appendFileSync(join(publicDir, `${runId}.recovery.jsonl`), payload + '\n', { flush: true });
    }
    function latest() {
      const row = db.prepare('SELECT * FROM checkpoints ORDER BY seq DESC LIMIT 1').get();
      if (!row || typeof row.payload !== 'string' || typeof row.omegaId !== 'string' ||
        row.digest !== hash(JSON.stringify([version, runId, row.omegaId, row.payload]))) throw new Error('Invalid checkpoint');
      const checkpoint: AgentWorkflowCheckpoint = JSON.parse(row.payload);
      if (!['after_superstep','finished'].includes(checkpoint.phase) || !checkpoint.state || !checkpoint.id ||
        !Array.isArray(checkpoint.nextNodeIds)) throw new Error('Unusable checkpoint');
      return { checkpoint, runId: row.omegaId };
    }
    return {
      runId, database, log, db, tasks, audit, latest, close, revision: String(meta.revision), status: meta.status,
      start: () => { record({ status: 'running' }); audit('RUN_STARTED'); },
      step(stage: Stage, status: 'started' | 'completed') {
        record({ stage, taskId: tasks[stage], status });
        audit(status === 'started' ? 'STEP_STARTED' : 'STEP_COMPLETED', { stage, taskId: tasks[stage] });
      },
      checkpoint(checkpoint: AgentWorkflowCheckpoint, omegaId: string) {
        const payload = JSON.stringify(checkpoint);
        transaction(db, () => {
          db.prepare('INSERT INTO checkpoints(omegaId,payload,digest) VALUES (?,?,?)')
            .run(omegaId, payload, hash(JSON.stringify([version, runId, omegaId, payload])));
          audit('CHECKPOINT_SAVED', { checkpoint: checkpoint.id, superstep: checkpoint.superstep });
        });
      },
      finish(summary: ReturnType<typeof investigate>) {
        record({ status: 'succeeded', summary });
        transaction(db, () => {
          db.exec("UPDATE run SET status='COMPLETED'");
          audit('RUN_COMPLETED', { findings: summary.findings.length });
        });
      },
      fail(stage: Stage | 'workflow') {
        db.exec("UPDATE run SET status='FAILED' WHERE status='RUNNING'");
        record({ status: 'failed', stage, taskId: stage === 'workflow' ? undefined : tasks[stage], error: 'INSPECTION_FAILED' });
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
