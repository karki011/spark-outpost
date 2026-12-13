import { z } from 'zod';
import { ASK_SPARK_PLACE_MAX, ASK_SPARK_TEXT_MAX } from '@spark-outpost/contracts';
import { newId } from '../../persistence/ids.ts';
import { HANDOFF_REFUSALS, sparkByName } from '../actions/ask-spark-handoff.ts';
import { ASK_SPARK_REFUSALS } from '../actions/ask-spark-limits.ts';
import { proposeAction } from '../actions/confirm.ts';
import { sparkTool, SparkToolError, type SparkToolContext } from '../tool.ts';
import { ACTS_NOTE, action, brief, summary, targetChat } from './ask-spark-tools.ts';
import { chatIdInput } from './chat-tools.ts';
import { findProject } from './project-tools.ts';

export const HAND_TO_SPARK_TOOL = 'spark_hand_to_spark';

interface Place {
  kind: 'chat' | 'camp';
  name: string;
  conversationId: string | null;
  projectId: string | null;
}

async function placeOf(
  context: SparkToolContext,
  args: { chat?: string | undefined; project?: string | undefined },
): Promise<Place> {
  if ((args.chat === undefined) === (args.project === undefined)) {
    throw new SparkToolError(HANDOFF_REFUSALS.place);
  }
  if (args.chat !== undefined) {
    const chat = await targetChat(context, args.chat);
    if (chat.archived) throw new SparkToolError(ASK_SPARK_REFUSALS.archived);
    return { kind: 'chat', name: chat.title, conversationId: chat.id, projectId: null };
  }
  const project = await findProject(context, args.project);
  return { kind: 'camp', name: project.name, conversationId: null, projectId: project.id };
}

export const handToSparkTool = sparkTool({
  name: HAND_TO_SPARK_TOOL,
  title: 'Hand a job to a Spark',
  acts: true,
  assistantOnly: true,
  description: `Hand one read-only job to one Spark (spark_sparks). It runs in a chat the user named (chat) or in a new chat in a camp (project), and its reply stays in the run (Sparks → Runs): that chat’s agent gets no report; the result gives you the run’s link for the user. The Spark gets the request and that chat’s linked tickets, never your earlier replies, so write the request to stand alone. It is never the user’s message, runs no workflow and starts no threads. ${ACTS_NOTE}`,
  input: {
    spark: z.string().trim().min(1).max(100).describe('The Spark’s name.'),
    request: z.string().trim().min(1).max(ASK_SPARK_TEXT_MAX).describe('The job, in full.'),
    chat: chatIdInput.describe('Chat id or link the job runs in. Not with project.'),
    project: z.string().max(200).optional().describe('Camp name or id for a new chat.'),
  },
  run: async (args, context) => {
    const spark = await sparkByName(context.deps.db, context.scope.workspaceId, args.spark);
    const place = await placeOf(context, args);
    const where = place.kind === 'chat' ? `“${place.name}”` : `a new chat in ${place.name}`;
    return proposeAction(
      context,
      action({
        op: 'hand_to_spark',
        summary: summary(`Hand a job to ${spark.name} in ${where}: ${brief(args.request)}`),
        conversationId: place.conversationId,
        projectId: place.projectId,
        text: args.request,
        handoff: {
          sparkId: spark.id,
          sparkName: spark.name,
          messageId: newId(),
          place: { kind: place.kind, name: place.name.slice(0, ASK_SPARK_PLACE_MAX) },
        },
      }),
    );
  },
});
