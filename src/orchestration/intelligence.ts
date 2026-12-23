import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { AgentWorkflowRunner, createOmega, defineWorkflow, SqliteOmegaDurableTaskJournalStore,
  toolStep, type ToolDefinition } from '@future-agi/omega-core';
import { collectContext, discoverTasks, intelligenceRevision, type Candidate } from '../agents/discovery.ts';
import { InvalidOutput, request, validateInvestigation, validatePlan, type Model } from '../agents/reasoning.ts';
import { SonarError, type SonarReport } from '../integrations/sonar/client.ts';
import { evaluate } from '../policies/risk.ts';
import { openQueue, type Queue, type Task } from '../persistence/intelligence.ts';
import { hash, now } from '../persistence/ledger.ts';

import { ProviderFailure } from '../integrations/tirion/reasoner.ts';

export type Options = { root: string; head: string; sonar: (head: string) => Promise<SonarReport>; model?: Model; retry?: boolean;
  reserve?: (task: Task, stage: string) => string | undefined;
  retryTransient?: boolean; freshOnly?: boolean; skip?: (task: Task) => boolean };
type Packet = { runId: string; revision: string; findings?: Candidate[]; sonar?: string; count?: number;
  contextHash?: string; taskId?: string; state?: string; error?: string; risk?: string };

function sonarTasks(report: SonarReport): Candidate[] {
  return report.issues.map(issue => ({ category: 'sonar', severity: issue.severity, confirmed: true,
    evidence: `${issue.file}:${issue.line ?? 1} ${issue.rule} (${issue.key})`, files: [issue.file], confidence: 1,
    verification: 'Reanalyse the changed revision and verify the issue key is resolved.' }));
}

function stages(options: Options, queue: Queue, runId: string, revision: string) {
  const { root, model } = options;
  const transition = (task: Task, state: Task['state'], details?: object) => queue.transition(runId, task, state, details);
  const checkRevision = () => {
    if (intelligenceRevision(root) !== revision) throw new Error('STALE_REVISION');
  };
  function select(packet: Packet) {
    checkRevision();
    const tasks = queue.sync(runId, revision, packet.findings ?? []);
    for (const task of tasks) {
      if (task.plan && task.investigation) {
        if (task.state === 'READY_FOR_REPAIR' && packet.sonar !== 'OK') {
          task.decision = { level: 'MEDIUM_RISK', reasons: ['Matching passing Sonar analysis unavailable'] };
          transition(task, 'REVIEW_REQUIRED');
        }
        continue;
      }
      if (task.state !== 'DISCOVERED' || task.decision) continue;
      const related = collectContext(root, task.finding);
      task.decision = evaluate(task.finding, related.tests, task.failures);
      transition(task, task.decision.level === 'BLOCKED' ? 'BLOCKED' : 'DISCOVERED');
    }
    const retry = options.retry && tasks.find(item => item.state === 'FAILED' && item.failures < 3);
    const pending = tasks.find(item => (item.state === 'DISCOVERED' && !options.skip?.(item)) ||
      (!options.freshOnly && ['INVESTIGATED','PLANNED'].includes(item.state)));
    const transient = options.retryTransient && tasks.find(item => item.state === 'FAILED' && item.failures < 2 &&
      ['RATE_LIMITED','WORKER_TIMEOUT','WORKER_FAILED','INTERRUPTED'].includes(item.error ?? ''));
    const task = retry || pending || transient;
    return { runId, revision, count: tasks.length, sonar: packet.sonar!, ...(task ? {
      taskId: task.id, contextHash: hash(JSON.stringify(collectContext(root, task.finding))) } : {}) };
  }
  async function reason(packet: Packet, planning: boolean): Promise<Packet> {
    if (!packet.taskId || packet.error) return packet;
    const task = queue.load(packet.taskId)!;
    if (planning ? task.plan : task.investigation) return packet;
    checkRevision();
    const context = collectContext(root, task.finding);
    if (hash(JSON.stringify(context)) !== packet.contextHash) throw new Error('Stale evidence');
    if (!context.code && !context.docs && !context.tests) {
      task.decision = { level: 'BLOCKED', reasons: ['No safe evidence context'] };
      transition(task, 'BLOCKED');
      return { ...packet, error: 'NO_CONTEXT' };
    }
    if (!model) {
      queue.event(runId, 'MODEL_UNAVAILABLE', task.id, { reason: 'NOT_ENABLED' });
      return { ...packet, error: 'MODEL_UNAVAILABLE' };
    }
    const data = { finding: task.finding, context, previous: task.previous };
    if (planning && !task.investigation) throw new Error('Missing investigation');
    const prompt = request(data, planning ? task.investigation : undefined);
    const deferred = options.reserve?.(task, prompt.stage);
    if (deferred) return { ...packet, error: deferred };
    delete task.error;
    transition(task, planning ? 'PLANNING' : 'INVESTIGATING');
    try {
      const answer = await model(prompt);
      queue.event(runId, 'MODEL_RESPONSE', task.id, { stage: prompt.stage, usage: answer.usage ?? {} });
      if (planning) task.plan = validatePlan(answer.output, task.finding);
      else task.investigation = validateInvestigation(answer.output, data);
    } catch (error) {
      task.error = error instanceof ProviderFailure ? error.reason : 'MODEL_UNAVAILABLE';
      if (error instanceof InvalidOutput) task.error = 'INVALID_MODEL_OUTPUT';
      task.failures++;
      transition(task, 'FAILED', { stage: prompt.stage, reason: task.error });
      return { ...packet, error: task.error };
    }
    checkRevision();
    transition(task, planning ? 'PLANNED' : 'INVESTIGATED');
    return { ...packet, state: task.state };
  }
  function assess(packet: Packet) {
    if (!packet.taskId) return packet;
    checkRevision();
    const task = queue.load(packet.taskId)!;
    if (task.state !== 'BLOCKED') {
      const { tests } = collectContext(root, task.finding);
      task.decision = evaluate(task.finding, tests, task.failures, task.investigation, task.plan);
      if (packet.sonar !== 'OK' && task.decision.level === 'LOW_RISK') {
        task.decision = { level: 'MEDIUM_RISK', reasons: ['Matching passing Sonar analysis unavailable'] };
      }
      transition(task, task.state, { decision: task.decision });
    }
    return { ...packet, risk: task.decision!.level };
  }
  function persist(packet: Packet) {
    checkRevision();
    if (!packet.taskId) return { ...packet, state: 'NO_PENDING_TASK' };
    const task = queue.load(packet.taskId)!;
    if (!packet.error) {
      if (!task.plan || !task.investigation || !task.decision) throw new Error('Incomplete plan');
      const state = packet.risk === 'LOW_RISK' ? 'READY_FOR_REPAIR' : 'REVIEW_REQUIRED';
      transition(task, packet.risk === 'BLOCKED' ? 'BLOCKED' : state);
    }
    return { ...packet, state: task.state };
  }
  async function scan(packet: Packet) {
    try {
      const report = await options.sonar(options.head);
      const matched = !!options.head && report.revision === options.head;
      const sonar = matched ? report.gate : 'REVISION_MISMATCH';
      queue.event(runId, 'SONAR_REPORT', '', { revision: report.revision, date: report.date, sonar, issues: report.issues.length });
      return { ...packet, sonar, findings: [...(matched ? sonarTasks(report) : []), ...packet.findings!] };
    } catch (error) {
      const sonar = error instanceof SonarError ? error.code : 'SONAR_UNAVAILABLE';
      queue.event(runId, sonar);
      return { ...packet, sonar };
    }
  }
  const work: Record<string, (packet: Packet) => Packet | Promise<Packet>> = {
    repository_scout: () => ({ runId, revision, findings: discoverTasks(root) }), sonar_scout: scan,
    evidence_collection: select, ai_investigator: packet => reason(packet, false),
    ai_repair_planner: packet => reason(packet, true), risk_evaluation: assess, persistent_queue: persist,
  };
  const names = Object.keys(work);
  return Object.entries(work).map(([name, execute], index): ToolDefinition => ({
    name, description: name, inputSchema: { type: 'object' },
    async execute(input) {
      const packet = (index ? input.content : input) as Packet;
      if ((index && (input.name !== names[index - 1] || input.ok !== true)) || packet.runId !== runId || packet.revision !== revision) {
        throw new Error('Invalid Omega handoff');
      }
      queue.event(runId, 'STAGE_STARTED', packet.taskId, { name });
      return execute(packet);
    },
  }));
}

export async function pilot(options: Options) {
  const queue = openQueue(options.root);
  const lock = new DatabaseSync(`${queue.database}.owner`);
  const runId = randomUUID();
  let store: SqliteOmegaDurableTaskJournalStore | undefined;
  try {
    lock.exec('BEGIN IMMEDIATE');
    const revision = intelligenceRevision(options.root);
    queue.event(runId, 'RUN_STARTED', '', { revision, head: options.head });
    store = await SqliteOmegaDurableTaskJournalStore.open(queue.database);
    const tools = stages(options, queue, runId, revision);
    const graph = defineWorkflow({ name: 'Aizen intelligence', steps: tools.map(tool => toolStep(tool.name, tool)) });
    const runner = new AgentWorkflowRunner({ runtime: createOmega({ tools }).runtime, journal: { store, runId },
      onCheckpoint(snapshot, context) {
        queue.db.prepare('INSERT INTO snapshots(runId,omegaId,at,payload) VALUES (?,?,?,?)')
          .run(runId, context.workflowRunId, now(), JSON.stringify(snapshot));
      },
    });
    const result = await runner.run(graph.workflow, { input: { runId, revision }, sessionId: runId });
    if (result.status !== 'succeeded') throw new Error('INTELLIGENCE_FAILED');
    const output = result.output as Packet;
    queue.event(runId, 'RUN_FINISHED', output.taskId, output);
    return { ...output, steps: result.steps.map(step => step.nodeId) };
  } catch (error) {
    queue.event(runId, 'RUN_FAILED');
    throw error;
  } finally {
    store?.close();
    queue.close();
    lock.close();
  }
}
