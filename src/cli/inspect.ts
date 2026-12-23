import { inspect } from '../orchestration/inspection.ts';

console.log('AIZEN | Omega · deterministic repository inspection');
try {
  const { runId, log, summary, steps } = await inspect(process.cwd());
  for (const step of steps) console.log(`${step.nodeId.toUpperCase()}  ${step.status}`);
  console.log(`${summary.sources} source · ${summary.configurations} configuration · ${summary.findings.length} verified findings`);
  for (const { severity, evidence } of summary.findings) {
    console.log(`${severity} maintenance: ${evidence.marker} at ${evidence.fileId}:${evidence.line}`);
  }
  console.log(`Completed ${runId}\nEvidence: ${log}`);
} catch {
  console.error('Inspection failed. Check repository access and private checkpoint storage.');
  process.exitCode = 1;
}
