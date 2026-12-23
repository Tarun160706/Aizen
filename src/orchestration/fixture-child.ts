import { appendFileSync } from 'node:fs';
import { inspect } from './inspection.ts';

// Entry point only for the isolated demo supervisor, never a production tool.
const [mode, runId] = process.argv.slice(2);
if (!process.send || !['before','after','resume'].includes(mode ?? '')) throw new Error('Supervisor required');
async function barrier() {
  process.send?.('investigator-ready');
  await new Promise<void>((_, reject) => {
    const timeout = setTimeout(() => reject(new Error('Barrier expired')), 120_000);
    process.once('disconnect', () => { clearTimeout(timeout); reject(new Error('Supervisor disconnected')); });
  });
}
try {
  const result = await inspect(process.cwd(), undefined, runId, {
    async before(stage) {
      if (stage === 'investigator' && mode === 'before') await barrier();
    },
    async write(stage) {
      appendFileSync('effects.txt', stage + '\n', { flush: true });
      if (stage === 'investigator' && mode === 'after') await barrier();
      return stage;
    },
  });
  process.send({ runId: result.runId, summary: result.summary });
} catch (error) {
  if (error instanceof Error && error.message === 'Reconciliation required') process.exitCode = 2;
  else process.exitCode = 1;
}
