import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Candidate } from '../agents/discovery.ts';
import type { Investigation, Plan } from '../agents/reasoning.ts';
import type { Decision } from '../policies/risk.ts';
import { hash, now, transaction } from './ledger.ts';

export type State = 'DISCOVERED' | 'INVESTIGATING' | 'INVESTIGATED' | 'PLANNING' | 'PLANNED' |
  'READY_FOR_REPAIR' | 'REVIEW_REQUIRED' | 'BLOCKED' | 'FAILED';
export type Task = {
  id: string; fingerprint: string; revision: string; finding: Candidate; state: State; failures: number;
  previous: Investigation | null; investigation?: Investigation; plan?: Plan; decision?: Decision; error?: string;
};

export function openQueue(root: string) {
  const dir = join(root, '.aizen');
  mkdirSync(dir, { recursive: true });
  const database = join(dir, 'intelligence.sqlite');
  const db = new DatabaseSync(database);
  db.exec(`CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, fingerprint TEXT, revision TEXT, state TEXT,
      current INTEGER NOT NULL, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS history(seq INTEGER PRIMARY KEY, runId TEXT, at TEXT, taskId TEXT, event TEXT, details TEXT);
    CREATE TABLE IF NOT EXISTS snapshots(seq INTEGER PRIMARY KEY, runId TEXT, omegaId TEXT, at TEXT, payload TEXT)`);
  function event(runId: string, name: string, id = '', details: object = {}) {
    db.prepare('INSERT INTO history(runId,at,taskId,event,details) VALUES (?,?,?,?,?)')
      .run(runId, now(), id, name, JSON.stringify(details));
  }
  function load(id: string): Task | undefined {
    const row = db.prepare('SELECT payload FROM tasks WHERE id=?').get(id);
    return row ? JSON.parse(String(row.payload)) : undefined;
  }
  function save(task: Task) {
    db.prepare(`INSERT INTO tasks VALUES (?,?,?,?,1,?) ON CONFLICT(id) DO UPDATE SET
      fingerprint=excluded.fingerprint,revision=excluded.revision,state=excluded.state,current=1,payload=excluded.payload`)
      .run(task.id, task.fingerprint, task.revision, task.state, JSON.stringify(task));
  }
  function transition(runId: string, task: Task, state: State, details: object = {}) {
    task.state = state;
    transaction(db, () => {
      save(task);
      event(runId, state, task.id, { fingerprint: task.fingerprint, ...details });
    });
  }
  function sync(runId: string, revision: string, candidates: Candidate[]) {
    return transaction(db, () => {
      db.exec('UPDATE tasks SET current=0');
      const active = new Map<string, Task>();
      for (const finding of candidates) {
        const id = hash(JSON.stringify([finding.category, finding.files, finding.evidence]));
        if (active.has(id)) continue;
        const fingerprint = hash(JSON.stringify([revision, finding]));
        const old = load(id);
        let task: Task;
        if (old?.fingerprint === fingerprint) {
          task = old;
          if (task.state === 'INVESTIGATING' || task.state === 'PLANNING') {
            task.state = 'FAILED';
            task.error = 'INTERRUPTED';
            task.failures++;
            event(runId, 'INTERRUPTED', id);
          }
        } else {
          task = { id, fingerprint, revision, finding, state: 'DISCOVERED', failures: old?.failures ?? 0,
            previous: old?.investigation ?? old?.previous ?? null };
          event(runId, 'DISCOVERED', id, { fingerprint, revision });
        }
        save(task);
        active.set(id, task);
      }
      return [...active.values()];
    });
  }
  return { db, database, event, transition, sync, load,
    active: () => db.prepare('SELECT payload FROM tasks WHERE current=1 ORDER BY rowid').all()
      .map((row): Task => JSON.parse(String(row.payload))),
    close: () => db.close() };
}
export type Queue = ReturnType<typeof openQueue>;
