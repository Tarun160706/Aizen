import { status } from '../persistence/run.ts';
import { inspect } from '../orchestration/inspection.ts';

const [action, flag, id, ...extra] = process.argv.slice(2);
try {
  if (action === 'status' && !flag) {
    const { showShift } = await import('./shift.ts');
    showShift(process.cwd(), false);
  } else if (flag !== '--run-id' || !id || extra.length || !['status','resume'].includes(action ?? '')) {
    throw new Error('Invalid arguments');
  }
  if (action === 'resume') {
    const result = await inspect(process.cwd(), undefined, id);
    console.log(result.reused ? 'Already completed · stored result' : 'Recovered through Omega', result.summary);
  }
  if (id) console.log(status('.aizen', id));
} catch {
  console.error('Cannot open or resume run. Check --run-id, ownership, checkpoint compatibility and reconciliation status.');
  process.exitCode = 1;
}
