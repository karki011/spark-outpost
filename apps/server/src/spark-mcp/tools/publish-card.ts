import { randomUUID } from 'node:crypto';
import { SPARK_COMMAND_OPTIONS, sparkCommandRequest } from '../../approvals/spark-command.ts';
import type { NewApproval } from '../../persistence/approvals.ts';
import type { PublishScope } from '../../ship/agent-push.ts';
import { pickRemote } from '../../ship/git.ts';
import { approvalPayload } from '../../workflow/approval-payload.ts';
import type { SparkToolContext } from '../tool.ts';
import { UNATTENDED_NEVER_WAITS } from '../../workflow/card-waits.ts';
import { raiseCommandCard } from './terminal-run-start.ts';

export const CUSTOM_AGENT_PUBLISH_REASON =
  'Spark asks before every push and pull request in a custom agent’s chat.';

export const NO_CARD_HERE =
  'This session cannot ask the user to confirm, so nothing was published. Leave the change in the working tree and tell the user.';

export const NOT_ALLOWED_ON_CARD =
  'The user did not allow it on the card, so nothing was published. Leave the change in the working tree and tell the user.';

export const UNATTENDED_NO_PUBLISH = `${UNATTENDED_NEVER_WAITS} Nothing was published. Leave the change in the working tree and say so in your result.`;

export type PublishStep = 'push' | 'pull';

export function asksOnCard(publish: PublishScope): boolean {
  return publish.basis === 'card';
}

async function commandFor(publish: PublishScope, step: PublishStep): Promise<string> {
  const { branch } = publish.task;
  if (step === 'pull') return `gh pr create --head ${branch}`;
  const remote = await pickRemote(publish.root, branch).catch(() => null);
  return `git push ${remote?.name ?? 'origin'} ${branch}`;
}

export async function refusalOnCard(
  context: SparkToolContext,
  publish: PublishScope,
  step: PublishStep,
): Promise<string | null> {
  const { runId, actions: hooks, commands } = context.scope;
  if (!runId || !hooks || !commands) return NO_CARD_HERE;
  if (context.scope.unattended) return UNATTENDED_NO_PUBLISH;
  const request = sparkCommandRequest(commands, {
    toolCallId: `spark_publish:${step}:${randomUUID()}`,
    command: await commandFor(publish, step),
    cwd: publish.root,
  });
  const card: NewApproval = {
    runId,
    toolCallId: request.toolCallId,
    rpcId: null,
    kind: 'execute',
    title: request.title,
    payload: approvalPayload(request, {}),
    options: [...SPARK_COMMAND_OPTIONS],
    reason: CUSTOM_AGENT_PUBLISH_REASON,
  };
  const signal = context.signal ? AbortSignal.any([hooks.signal, context.signal]) : hooks.signal;
  const run = { db: context.deps.db, runId, hooks, scope: commands, signal };
  const answer = await raiseCommandCard(run, card, request, () => undefined);
  return answer.outcome === 'selected' && answer.allowed ? null : NOT_ALLOWED_ON_CARD;
}
