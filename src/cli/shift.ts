import { nightshift } from '../orchestration/nightshift.ts';
import { latest, ownership, summary } from '../persistence/shift.ts';
import { tirion } from '../integrations/tirion/reasoner.ts';
import { sonar } from '../integrations/sonar/client.ts';

export function showShift(root: string, details: boolean) {
  const state = latest(root);
  if (!state) return console.log('No night shift recorded.');
  console.log(summary(state));
  let active = false;
  try { ownership(root).close(); } catch { active = true; }
  if (!active && state.status !== 'COMPLETED') console.log('Not running · npm.cmd run nightshift -- --resume');
  console.log(`reports/nightshift/${state.id}.{md,json} · proposals only, no repairs applied`);
  if (details) {
    for (const task of Object.values(state.results)) {
      console.log(JSON.stringify({ id: task.id, state: task.state, evidence: task.finding.evidence,
        decision: task.decision, proposed: task.plan?.summary, error: task.error }));
    }
  }
}

export async function launch(root: string, flags: string[], head: () => string) {
  const resume = flags.length === 1 && flags[0] === '--resume';
  if (!resume && (flags[0] !== '--hours' || ![2,4].includes(flags.length) ||
    (flags.length === 4 && flags[2] !== '--max-requests'))) {
    throw new Error('INVALID_SHIFT_OPTIONS');
  }
  const stop = new AbortController();
  const pause = () => {
    console.log('Pausing after the current bounded operation…');
    stop.abort();
  };
  process.on('SIGINT', pause);
  process.on('SIGTERM', pause);
  try {
    console.log('Night shift · Ctrl+C to pause · npm.cmd run status in a separate terminal');
    const state = await nightshift({ root, head, sonar, model: tirion, signal: stop.signal, resume,
      duration: (resume ? 6 : Number(flags[1])) * 3_600_000, limit: Number(flags[3] ?? 12) });
    console.log(summary(state));
  } catch (error) {
    if (error instanceof Error && ['SHIFT_ACTIVE','RESUME_REQUIRED','NO_RESUMABLE_SHIFT','INVALID_SHIFT_OPTIONS'].includes(error.message)) {
      console.error(error.message, '· use --hours 6 [--max-requests 12] or --resume');
      process.exitCode = 2;
    } else throw error;
  } finally {
    process.off('SIGINT', pause);
    process.off('SIGTERM', pause);
  }
}
