import { spawnSync } from 'node:child_process';
import { freemem } from 'node:os';
import { statfsSync } from 'node:fs';
import { dirname } from 'node:path';
import { AgentWorkflowRunner } from '@future-agi/omega-core';
import { resolveExecutable } from './executables.ts';
import { intelligenceRevision } from '../agents/discovery.ts';
import { probe } from '../agents/reasoning.ts';
import { ProviderFailure, readiness, tirion } from '../integrations/tirion/reasoner.ts';
import { sonar, SonarError } from '../integrations/sonar/client.ts';
import { openQueue } from '../persistence/intelligence.ts';
import { launch, showShift } from './shift.ts';
import { pilot } from '../orchestration/intelligence.ts';

function git(args: string[]) {
  const command = resolveExecutable('git');
  if (!command) return undefined;
  const result = spawnSync(command, args, { shell: false, timeout: 5000, maxBuffer: 65536,
    env: { PATH: dirname(command) }, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : undefined;
}
const root = process.cwd();
const [action, ...flags] = process.argv.slice(2);
const model = flags.includes('--model') || action === 'pilot';
function checkout() {
  const head = git(['rev-parse','HEAD']);
  const clean = git(['--no-optional-locks','-c','core.fsmonitor=false','status','--porcelain','--untracked-files=normal']) === '';
  return { head, comparable: clean && head && /^[a-f0-9]{40}$/.test(head) ? head : '' };
}
const { head, comparable } = checkout();

function tasks() {
  const queue = openQueue(root);
  try {
    const revision = intelligenceRevision(root);
    const rows = queue.active();
    const last = queue.db.prepare("SELECT runId,event,details FROM history WHERE event IN ('RUN_STARTED','RUN_FINISHED','RUN_FAILED') ORDER BY seq DESC LIMIT 1").get();
    if (last) {
      const result = JSON.parse(String(last.details));
      console.log(`Last workflow ${last.runId} · ${last.event} · ${result.error ?? result.state ?? 'check progress'}`);
    }
    console.log(`Queue · ${rows.length} last observed task(s)`);
    for (const task of rows) {
      const stale = revision !== task.revision;
      console.log(`${task.id.slice(0, 12)}  ${stale ? 'STALE' : task.state}  ${stale ? 'rescan required' : task.decision?.level ?? 'unrated'}  ${task.finding.confirmed ? 'fact' : 'hypothesis'} · ${task.finding.category}`);
      console.log(`  ${JSON.stringify(task.finding.evidence)} · ${task.finding.severity} · confidence ${task.finding.confidence}`);
      if (!stale) console.log(`  ${task.error ?? ''} ${task.decision?.reasons.join('; ') ?? ''}`);
      if (!stale && flags.includes('--details')) console.log(JSON.stringify({ finding: task.finding, revision, investigation: task.investigation, plan: task.plan }, null, 2));
    }
  } finally { queue.close(); }
}

async function remote() {
  const report = await sonar(comparable);
  console.log(`SonarQube Cloud · Tarun160706_Aizen/main · ${report.date}\nAnalysed ${report.revision} · gate ${report.gate} · ${report.issues.length} unresolved`);
  console.log(JSON.stringify(report.metrics));
  if (action === 'sonar') for (const issue of report.issues) {
    console.log(JSON.stringify({ rule: issue.rule, severity: issue.severity, file: issue.file, line: issue.line }));
  }
}

async function preflight() {
  const fs = statfsSync(root);
  console.log(`Omega runner: ${typeof AgentWorkflowRunner === 'function' ? 'available' : 'missing'} · Tirion: ${resolveExecutable('tirion') ? 'installed' : 'missing'}`);
  console.log(`Free RAM ${Math.floor(freemem() / 2 ** 20)} MiB · disk ${Math.floor(fs.bavail * fs.bsize / 2 ** 20)} MiB`);
  const queue = openQueue(root);
  queue.close();
  console.log('SQLite queue: ready');
  console.log(`Subscription: ${readiness()}`);
  if (model) {
    try {
      const { output } = await tirion(probe);
      if (JSON.stringify(output) !== '{"status":"READY"}') throw new Error();
      console.log('Tirion structured model probe: READY');
    } catch (error) {
      console.log('Tirion structured model probe:', error instanceof ProviderFailure ? error.reason : 'INVALID_PROBE_RESPONSE');
      process.exitCode = 2;
    }
  }
  await remote();
}

async function main() {
  console.log(`AIZEN · ${action} · HEAD ${head ?? 'unknown'} · ${comparable ? 'clean' : 'unverified working tree'}`);
  if (action === 'tasks') return tasks();
  if (action === 'sonar') return remote();
  if (action === 'preflight') return preflight();
  if (action === 'nightshift') return launch(root, flags, () => checkout().comparable);
  if (action === 'report') return showShift(root, true);
  if (action !== 'investigate' && action !== 'pilot') throw new Error();
  const result = await pilot({ root, head: comparable, sonar, ...(model ? { model: tirion } : {}),
    freshOnly: action === 'pilot', retry: flags.includes('--retry') });
  if (action === 'pilot' && !result.taskId) {
    console.log('No fresh eligible finding; no model calls made.');
    process.exitCode = 2;
  }
  console.log(`Omega ${result.runId} · ${result.steps.join(' → ')}`);
  console.log(`Sonar: ${result.sonar} · ${result.count} findings · ${result.state} ${result.error ?? ''}`);
  if (!model) console.log('Model disabled. Use --model in an independent terminal.');
  if ((model && result.error) || result.sonar?.startsWith('SONAR_')) process.exitCode = 2;
  tasks();
}
main().catch(error => {
  console.error(error instanceof SonarError ? error.code : 'INTELLIGENCE_FAILED · check repository, queue ownership and storage');
  process.exitCode = 1;
});
