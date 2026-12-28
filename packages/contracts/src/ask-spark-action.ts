import { z } from 'zod';
import { gatedProviderIdSchema } from './provider-ids.ts';
import { ticketSourceIdSchema } from './tickets.ts';

export const ASK_SPARK_TEXT_MAX = 4_000;
export const ASK_SPARK_SUMMARY_MAX = 300;

export const askSparkOpSchema = z.enum([
  'start_chat',
  'send_message',
  'stop_turn',
  'archive_chat',
  'answer_card',
  'pause_spark',
  'resume_spark',
  'start_ticket',
  'clear_finished',
  'set_aside',
  'snooze_meeting',
  'dismiss_meeting',
  'join_meeting',
  'hand_to_spark',
]);
export type AskSparkOp = z.infer<typeof askSparkOpSchema>;

export const askSparkAnswerSchema = z.enum(['allow_once', 'deny']);
export type AskSparkAnswer = z.infer<typeof askSparkAnswerSchema>;

export const ASK_SPARK_PLACE_MAX = 300;

export const askSparkHandoffSchema = z.object({
  sparkId: z.uuid(),
  sparkName: z.string().min(1).max(200),
  messageId: z.uuid(),
  place: z.object({
    kind: z.enum(['chat', 'camp']),
    name: z.string().max(ASK_SPARK_PLACE_MAX),
  }),
});
export type AskSparkHandoff = z.infer<typeof askSparkHandoffSchema>;

export const askSparkActionSchema = z.object({
  action: z.literal('ask_spark'),
  op: askSparkOpSchema,
  summary: z.string().min(1).max(ASK_SPARK_SUMMARY_MAX),
  conversationId: z.uuid().nullable(),
  projectId: z.uuid().nullable(),
  approvalId: z.uuid().nullable(),
  answer: askSparkAnswerSchema.nullable(),
  ticket: z.object({ source: ticketSourceIdSchema, key: z.string().max(100) }).nullable(),
  text: z.string().max(ASK_SPARK_TEXT_MAX).nullable(),
  meeting: z
    .object({ eventKey: z.string().max(600), end: z.iso.datetime({ offset: true }) })
    .nullable()
    .default(null),
  handoff: askSparkHandoffSchema.nullable().default(null),
});
export type AskSparkAction = z.infer<typeof askSparkActionSchema>;

export const HANDOFF_READ_ONLY = 'Read-only job';
export const HANDOFF_NO_CAMP = 'A new chat with no camp';

export const homeHandoffRequestSchema = z.object({
  sparkId: z.uuid(),
  spark: z.string().min(1).max(100),
  request: z.string().trim().min(1).max(ASK_SPARK_TEXT_MAX),
  projectId: z.uuid().nullable(),
  messageId: z.uuid(),
  spoken: z.boolean().default(false),
});
export type HomeHandoffRequest = z.infer<typeof homeHandoffRequestSchema>;

export const homeHandoffResultSchema = z.object({
  sparkName: z.string(),
  conversationId: z.uuid().nullable(),
  workflowRunId: z.uuid(),
});
export type HomeHandoffResult = z.infer<typeof homeHandoffResultSchema>;

export function handoffRunsIn(handoff: AskSparkHandoff): string {
  return handoff.place.kind === 'chat'
    ? `The chat “${handoff.place.name}”`
    : handoff.place.name
      ? `A new chat in ${handoff.place.name}`
      : HANDOFF_NO_CAMP;
}

export const HANDOFF_RESULT_STAYS = 'The run, under Sparks → Runs';

export function askSparkAuditFacts(action: AskSparkAction): unknown {
  if (action.op !== 'hand_to_spark') return action;
  return {
    action: action.action,
    op: action.op,
    sparkId: action.handoff?.sparkId ?? null,
    spark: action.handoff?.sparkName ?? null,
    conversationId: action.conversationId,
    projectId: action.projectId,
    place: action.handoff?.place.kind ?? null,
  };
}

export const askSparkLabels = {
  ask_spark: {
    question: 'Ask Spark wants to:',
    confirm: 'Do it',
    doing: 'Doing it…',
  },
};

export const assistantActsSchema = z.enum(['manual', 'act']);
export type AssistantActs = z.infer<typeof assistantActsSchema>;

export const ISLAND_REQUEST_KINDS = ['snooze_meeting', 'join_meeting'] as const;
export const islandRequestKindSchema = z.enum(ISLAND_REQUEST_KINDS);
export type IslandRequestKind = z.infer<typeof islandRequestKindSchema>;

export const islandRequestSchema = z.object({
  id: z.uuid(),
  kind: islandRequestKindSchema,
  target: z.string().max(600),
});
export type IslandRequest = z.infer<typeof islandRequestSchema>;

export const islandRequestsSchema = z.object({ requests: z.array(islandRequestSchema).max(50) });
export type IslandRequests = z.infer<typeof islandRequestsSchema>;

export const pilotRequestSchema = z.strictObject({
  wakeLaunch: z.literal(true).optional(),
  followUp: z.union([z.literal('ready'), z.uuid()]).optional(),
  jevRouting: z.literal(true).optional(),
  id: z.uuid(),
  content: z.string().trim().min(1).max(ASK_SPARK_TEXT_MAX),
});
export type PilotRequest = z.infer<typeof pilotRequestSchema>;

export const pilotResponseSchema = z.strictObject({
  routing: z
    .strictObject({
      decision: z.enum(['local', 'jev', 'assistant', 'fallback']),
      provider: gatedProviderIdSchema.nullable(),
      elapsedMs: z.number().int().nonnegative(),
    })
    .optional(),
  readyUntil: z.number().int().positive().optional(),
  conversationId: z.uuid(),
  runId: z.uuid(),
});
export type PilotResponse = z.infer<typeof pilotResponseSchema>;
