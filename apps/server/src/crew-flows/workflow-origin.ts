import { z } from 'zod';
import { workflowRunSourceSchema, type WorkflowRunSource } from '@spark-outpost/contracts';

const STARTED_BY: Record<WorkflowRunSource, string> = {
  manual: 'the user started it with Run on the Sparks page',
  mention: 'the user started it with @ in a message they sent',
  schedule: 'its schedule started it',
  catch_up: 'its schedule started it to catch up on a missed time',
  trigger: 'one of its triggers started it',
  agent: 'a chat’s agent started it with spark_workflow',
  assistant: 'Ask Spark started it, as a workflow run or a job for one Spark',
  github_page: 'the user started it as a review from the Reviews page',
  github_auto: 'an automatic review from the Reviews page started it',
};

export function workflowOriginLine(source: WorkflowRunSource): string {
  const started = STARTED_BY[source];
  const line = `${started.charAt(0).toUpperCase()}${started.slice(1)}`;
  return source === 'mention' ? `${line}.` : `${line}, not a message the user sent.`;
}

export const WORKFLOW_START_COLUMN = `(SELECT jsonb_build_object('source', w.source, 'name', w.workflow_name, 'id', w.workflow_id)
  FROM runs wr JOIN workflow_runs w ON w.run_id = wr.id
  WHERE wr.user_message_id = m.id AND wr.parent_run_id IS NULL AND w.source <> 'mention'
  LIMIT 1) AS workflow_start`;

const workflowStartSchema = z.object({
  source: workflowRunSourceSchema,
  name: z.string(),
  id: z.string(),
});

export function withWorkflowStart(content: string, start: unknown): string {
  const parsed = workflowStartSchema.safeParse(start);
  if (!parsed.success) return content;
  const { source, name, id } = parsed.data;
  const workflow = `the workflow "${name.replace(/\s+/g, ' ')}"`;
  const trigger = `@${id}`;
  if (source === 'manual' && content.startsWith(`${trigger} `)) {
    return `[Spark added "${trigger}" to start ${workflow}: ${STARTED_BY[source]}. The text after it is what the user typed for the run.]\n${content}`;
  }
  return `[Spark wrote this to start ${workflow}: ${STARTED_BY[source]}. The user did not type it.]\n${content}`;
}
