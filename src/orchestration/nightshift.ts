import { setTimeout as delay } from 'node:timers/promises';
import { pilot, type Options } from './intelligence.ts';
import { collectContext } from '../agents/discovery.ts';
import { hash } from '../persistence/ledger.ts';
import { openQueue } from '../persistence/intelligence.ts';
import { begin, ownership, report, type Shift } from '../persistence/shift.ts';
import { ProviderFailure } from '../integrations/tirion/reasoner.ts';

const minute = 60_000;
const poll = 10 * minute;
const clock = { time: Date.now, wait: async (ms: number, signal: AbortSignal) => {
  try { await delay(ms, undefined, { signal }); }
  catch (error) { if (!signal.aborted) throw error; }
} };
type Settings = Pick<Options, 'root' | 'sonar'> & {
  head: () => string; model: NonNullable<Options['model']>; duration: number; limit: number;
  resume: boolean; signal: AbortSignal; clock?: typeof clock;
};

export function allowance(state: Shift, at: number, stage: string) {
  const needed = stage === 'investigator' ? 2 : 1;
  if (state.reserved + needed > state.limit) return 'REQUEST_LIMIT';
  if (at < state.cooldown) return state.degraded || 'COOLDOWN';
  if (state.deadline - at < needed * 105_000) return 'DEADLINE_GUARD';
  return undefined;
}

function snapshotTask(root: string, state: Shift, id: string) {
  const queue = openQueue(root);
  try {
    const task = queue.load(id);
    if (task) state.results[task.fingerprint] = task;
  } finally { queue.close(); }
}

function backoff(state: Shift, reason: string, at: number) {
  state.degraded = reason;
  state.failures++;
  const permanent = ['AUTH_REQUIRED','TIRION_NOT_FOUND','NESTED_SESSION'].includes(reason);
  const minutes = reason === 'RATE_LIMITED' ? 60 : 10;
  state.cooldown = permanent || state.failures >= 3 ? state.deadline : at + minutes * minute * 2 ** (state.failures - 1);
}

async function monitor(settings: Settings, shift: ReturnType<typeof begin>) {
  const { state, checkpoint } = shift;
  const { root, signal } = settings;
  const { time } = settings.clock ?? clock;
  checkpoint(time(), 'monitoring', 'SCAN_STARTED');
  let attempted = false;
  let providerError = '';
  delete state.issues;
  delete state.analysed;
  delete state.analysisDate;
  const result = await pilot({ root, head: settings.head(), retryTransient: true,
    skip(task) {
      const prior = state.completedEvidence[task.id];
      return !!prior && prior === hash(JSON.stringify(collectContext(root, task.finding)));
    },
    async sonar(head) {
      const cloud = await settings.sonar(head);
      state.issues = cloud.issues.length;
      state.analysed = cloud.revision;
      state.analysisDate = cloud.date;
      return cloud;
    },
    reserve(task, stage) {
      if (signal.aborted) return 'STOPPING';
      const reason = allowance(state, time(), stage);
      if (reason) return reason;
      // Commit the upper-bound charge BEFORE dispatch, even if the process later dies.
      state.reserved++;
      attempted = true;
      checkpoint(time(), 'processing', 'REQUEST_RESERVED', { task: task.id, stage });
      return undefined;
    },
    async model(request) {
      try { return await settings.model(request); }
      catch (error) {
        providerError = error instanceof ProviderFailure ? error.reason : 'WORKER_FAILED';
        backoff(state, providerError, time());
        checkpoint(time(), 'monitoring', 'MODEL_DEGRADED');
        throw error;
      }
    },
  });
  state.cycles++;
  state.sonar = result.sonar ?? 'UNKNOWN';
  state.revision = result.revision;
  state.count = result.count ?? 0;
  if (attempted && !providerError) {
    state.failures = 0;
    state.cooldown = 0;
    state.degraded = result.error ?? '';
  }
  if (result.taskId) {
    snapshotTask(root, state, result.taskId);
    if (result.contextHash && ['READY_FOR_REPAIR','REVIEW_REQUIRED','BLOCKED'].includes(result.state ?? '')) {
      state.completedEvidence[result.taskId] = result.contextHash;
    }
  }
  if (state.reserved >= state.limit || result.error === 'REQUEST_LIMIT') state.degraded ||= 'REQUEST_LIMIT';
  const limited = state.sonar === 'SONAR_RATE_LIMITED';
  state.next = time() + (attempted && !providerError && !limited ? minute : poll);
  checkpoint(time(), 'idle', 'SCAN_FINISHED', { workflow: result.runId, revision: result.revision,
    task: result.taskId, outcome: result.state, error: result.error, sonar: state.sonar, issues: state.issues,
    analysed: state.analysed, count: state.count, risk: result.risk });
}

export async function nightshift(settings: Settings) {
  const { root, duration, limit, resume, signal } = settings;
  const { time, wait } = settings.clock ?? clock;
  if (!Number.isSafeInteger(duration) || duration <= 0 || duration > 24 * 60 * minute ||
    !Number.isInteger(limit) || limit < 0 || limit > 100) throw new Error('INVALID_SHIFT_OPTIONS');
  const lock = ownership(root);
  let shift: ReturnType<typeof begin> | undefined;
  try {
    shift = begin(root, time(), duration, limit, resume);
    const { state, checkpoint } = shift;
    checkpoint(time(), 'idle', resume ? 'RESUMED' : 'STARTED');
    report(root, state);
    while (!signal.aborted && time() < state.deadline) {
      const sleep = Math.min(state.deadline, state.next) - time();
      if (sleep > 0) {
        await wait(Math.min(sleep, 30_000), signal);
        checkpoint(time(), 'idle', 'HEARTBEAT');
        continue;
      }
      try { await monitor(settings, shift); }
      catch {
        state.next = time() + poll;
        state.sonar = 'SCAN_FAILED';
        checkpoint(time(), 'idle', 'SCAN_FAILED');
      }
      report(root, state);
    }
    state.status = time() >= state.deadline ? 'COMPLETED' : 'PAUSED';
    checkpoint(time(), 'idle', state.status);
    report(root, state);
    return state;
  } finally {
    shift?.close();
    lock.close();
  }
}
