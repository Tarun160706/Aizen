import { AgentWorkflowRunner, createOmega, defineWorkflow, toolStep, type ToolDefinition } from '@future-agi/omega-core';
import { investigate, scout } from '../agents/repository.ts';
import { openRun } from '../persistence/run.ts';
import { statSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

export async function inspect(root: string, stateDir?: string) {
  if (!root.trim() || !statSync(root).isDirectory()) throw new TypeError('Repository root required');
  const run = openRun(root, stateDir);
  let stage: 'scout' | 'investigator' | 'workflow' = 'workflow';
  let summary: ReturnType<typeof investigate> | undefined;
  const tools: ToolDefinition[] = [
    { name: 'scout', description: 'Discover repository maintenance markers', inputSchema: { type: 'object' },
      execute() {
        stage = 'scout';
        run.step(stage, 'started');
        return scout(root);
      } },
    { name: 'investigator', description: 'Verify markers against disk', inputSchema: { type: 'object' },
      execute(input) {
        stage = 'investigator';
        run.step(stage, 'started');
        if (input.name !== 'scout' || input.ok !== true) throw new Error('Missing Scout result');
        summary = investigate(root, input.content);
        return summary;
      } },
  ];
  try {
    run.start();
    const graph = defineWorkflow({ name: 'Aizen inspection', steps: tools.map(tool => toolStep(tool.name, tool)) });
    const runner = new AgentWorkflowRunner({
      runtime: createOmega({ tools }).runtime,
      onCheckpoint: (checkpoint, context) => run.checkpoint(checkpoint, context.workflowRunId),
      onEvent(event) {
        if (event.kind === 'workflow.step.finished' && (event.nodeId === 'scout' || event.nodeId === 'investigator')
          && event.step?.status === 'succeeded') {
          run.step(event.nodeId, 'completed');
          stage = 'workflow';
        }
      },
    });
    const result = await runner.run(graph.workflow, { input: { runId: run.runId } });
    if (result.status !== 'succeeded' || !summary || !isDeepStrictEqual(result.output, summary)) {
      throw new Error('Omega inspection did not return a verified summary');
    }
    run.finish(summary);
    return { runId: run.runId, log: run.log, database: run.database, summary, steps: result.steps };
  } catch (error) {
    run.fail(stage);
    throw error;
  } finally {
    run.close();
  }
}
