import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export type Stage = 'scout' | 'investigator';
export const hash = (text: string) => createHash('sha256').update(text).digest('hex');
export const now = () => new Date().toISOString();

export const schema = `CREATE TABLE operations(
  operationId TEXT PRIMARY KEY, runId TEXT NOT NULL, taskId TEXT NOT NULL,
  operationType TEXT NOT NULL, inputFingerprint TEXT NOT NULL, targetRevision TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('PENDING','RUNNING','COMPLETED','FAILED','INTERRUPTED','RECONCILIATION_REQUIRED')),
  attempt INTEGER NOT NULL DEFAULT 0, startedAt TEXT, completedAt TEXT,
  resultReference TEXT, errorInformation TEXT, result TEXT,
  UNIQUE(runId,operationType)
)`;

export function transaction<T>(db: DatabaseSync, body: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = body();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function resultOf<T>(db: DatabaseSync, type: string): T {
  const row = db.prepare("SELECT * FROM operations WHERE operationType=? AND status='COMPLETED'").get(type);
  if (!row || typeof row.result !== 'string' || hash(row.result) !== row.resultReference) {
    throw new Error('Invalid operation result');
  }
  return JSON.parse(row.result);
}

// An owner must hold the run lock. Only deterministic reads may restart automatically.
export function recoverOperations(db: DatabaseSync) {
  return transaction(db, () => {
    db.exec(`UPDATE operations SET status='INTERRUPTED' WHERE status='RUNNING';
      UPDATE operations SET status='RECONCILIATION_REQUIRED', errorInformation='UNKNOWN_OUTCOME'
      WHERE operationType NOT IN ('scout','investigator') AND status IN ('INTERRUPTED','FAILED')`);
    return !!db.prepare("SELECT 1 FROM operations WHERE status='RECONCILIATION_REQUIRED'").get();
  });
}

export type Identity = { runId: string; taskId: string; type: Stage | `${Stage}.artifact`; revision: string; input: unknown };

export async function operate<T>(db: DatabaseSync, id: Identity, execute: () => Promise<T>, reused: () => void) {
  const fingerprint = hash(JSON.stringify(id.input));
  const key = hash(JSON.stringify([id.runId, id.taskId, id.type, fingerprint, id.revision]));
  const state = transaction(db, () => {
    db.prepare(`INSERT INTO operations(operationId,runId,taskId,operationType,inputFingerprint,targetRevision,status)
      VALUES(?,?,?,?,?,?,'PENDING') ON CONFLICT(operationId) DO NOTHING`)
      .run(key, id.runId, id.taskId, id.type, fingerprint, id.revision);
    return db.prepare('SELECT status FROM operations WHERE operationId=?').get(key)?.status;
  });
  if (state === 'COMPLETED') {
    const result = resultOf<T>(db, id.type);
    reused();
    return result;
  }
  const external = id.type.endsWith('.artifact');
  if (state !== 'PENDING' && (external || state !== 'INTERRUPTED')) throw new Error('Unsafe operation retry');
  const claim = db.prepare(`UPDATE operations SET status='RUNNING',startedAt=?,attempt=attempt+1
    WHERE operationId=? AND status=? AND attempt<3`).run(now(), key, state);
  if (claim.changes !== 1) throw new Error('Operation unavailable');
  try {
    const value = await execute();
    const result = JSON.stringify(value);
    db.prepare(`UPDATE operations SET status='COMPLETED',completedAt=?,resultReference=?,result=? WHERE operationId=?`)
      .run(now(), hash(result), result, key);
    return value;
  } catch (error) {
    db.prepare('UPDATE operations SET status=?,errorInformation=? WHERE operationId=?')
      .run(external ? 'RECONCILIATION_REQUIRED' : 'FAILED', external ? 'UNKNOWN_OUTCOME' : 'TOOL_FAILED', key);
    throw error;
  }
}
