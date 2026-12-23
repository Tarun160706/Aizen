import { demonstration } from '../orchestration/demo.ts';

console.log('AIZEN | Phase 1D — Recovery Verification');
const manual = process.argv.includes('--manual');
for (const mode of ['before', 'after'] as const) {
  const r = await demonstration(process.cwd(), mode, manual);
  console.log(`\nControlled test barrier · ${mode} Investigator artifact
  Original run     ${r.runId}
  Processes        ${r.originalPid} → ${r.restartedPid}
  Completed        ${r.completed.join(', ')}
  Interrupted      ${r.interrupted}
  Checkpoint       ${r.checkpoint} (${mode === 'before' ? 'restored' : 'held for review'})
  Resumed          ${r.resumed.join(', ') || 'none'}
  Duplicate writes ${r.duplicates}
  Recovery time    ${r.durationMs.toFixed(1)} ms (includes process startup)
  Verified         ${r.outcome}
  Evidence         runs/recovery/${r.runId}.jsonl`);
}
