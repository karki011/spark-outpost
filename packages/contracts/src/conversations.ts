import { z } from 'zod';
import { aboutMeNoteSchema } from './about-me.ts';
import { memoryNoteSchema } from './spark-memory.ts';
import { campMoveOfferSchema, campMoveSchema } from './camp-moves.ts';
import { promptCacheSchema } from './prompt-cache.ts';
import { quickAnswerSchema } from './quick-answer.ts';
import { browserShotSchema } from './browser.ts';
import { chatFileSchema } from './chat-files.ts';
import { artifactPageSchema } from './artifact-pages.ts';
import { commandRunSchema } from './command-runs.ts';
import { adviceSummarySchema } from './advice.ts';
import { ANNOTATIONS_PER_MESSAGE, annotationInputSchema } from './annotations.ts';
import { approvalSchema } from './approvals.ts';
import { assistantTopicSchema } from './assistant-history.ts';
import { ATTACHMENTS_PER_MESSAGE, attachmentSchema } from './attachments.ts';
import { categorySchema, titleSourceSchema } from './categories.ts';
import { chatSettingsSchema } from './chat-settings.ts';
import { compactionSchema, continuationSchema } from './compaction.ts';
import { memberMessageSchema, queuedMessageSchema } from './crew-messages.ts';
import { orchestrationSchema } from './orchestration.ts';
import { conversationPlansSchema, planPhaseSchema } from './plans.ts';
import { teammateTagSchema } from './teammates.ts';
import { chatRefSchema } from './chat-ref.ts';
import {
  chatAskSchema,
  formerParentSchema,
  threadLinkSchema,
  threadsStartSchema,
} from './threads.ts';
import {
  interruptionChoiceSchema,
  interruptionSchema,
  messageSourceSchema,
  runSchema,
  runStatusSchema,
} from './runs.ts';
import { taskOverviewSchema } from './tasks.ts';
import { railFlagSchema } from './rail-flags.ts';
import { stepDiffSchema } from './run-events.ts';
import { conversationUsageSchema } from './usage.ts';
import { backgroundWaitSchema, subagentRowSchema } from './subagents.ts';
import { backgroundTaskSchema } from './background-tasks.ts';
import {
  nativeTerminalProviderSchema,
  nativeTerminalSessionSchema,
  sessionTypeSchema,
} from './native-terminal.ts';

export const TITLE_MAX_LENGTH = 40;
export const UNTITLED_CONVERSATION = 'New chat';

export function shownChatTitle(title: string): string {
  return title.trim() || UNTITLED_CONVERSATION;
}

export const CHAT_LIST_PAGE = 500;

export const messageSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  runId: z.uuid().nullable(),
  createdAt: z.string(),
  attachments: z.array(attachmentSchema),
});
export type Message = z.infer<typeof messageSchema>;

export const attentionKindSchema = z.enum([
  'permission',
  'input',
  'plan',
  'review',
  'stuck',
  'flag',
]);
export type AttentionKind = z.infer<typeof attentionKindSchema>;

export const conversationAttentionSchema = z.object({
  kind: attentionKindSchema,
  title: z.string(),
  agentName: z.string().nullable(),
  provider: z.string().nullable(),
  approvalId: z.uuid().nullable(),
  prFeedback: z.boolean().optional(),
  subagent: z.string().optional(),
  quick: quickAnswerSchema.optional(),
});
export type ConversationAttention = z.infer<typeof conversationAttentionSchema>;

export const planProgressSchema = z.object({
  done: z.number().int().nonnegative(),
  active: z.number().int().nonnegative(),
  total: z.number().int().positive(),
});
export type PlanProgress = z.infer<typeof planProgressSchema>;

export const snippetPartSchema = z.object({ text: z.string(), match: z.boolean() });
export type SnippetPart = z.infer<typeof snippetPartSchema>;

export const searchMatchSchema = z.object({
  messageId: z.uuid(),
  runId: z.uuid().nullable(),
  parts: z.array(snippetPartSchema),
});
export type SearchMatch = z.infer<typeof searchMatchSchema>;

export const chatPullRequestStateSchema = z.enum(['open', 'draft', 'merged', 'closed']);
export type ChatPullRequestState = z.infer<typeof chatPullRequestStateSchema>;

export const conversationSummarySchema = z.object({
  id: z.uuid(),
  sessionType: sessionTypeSchema.optional(),
  terminal: nativeTerminalSessionSchema.nullable().optional(),
  title: z.string(),
  updatedAt: z.string(),
  projectIds: z.array(z.uuid()),
  latestRun: z
    .object({
      id: z.uuid(),
      status: runStatusSchema,
      error: z.string().nullable(),
      step: z.string().nullable(),
      provider: z.string().nullable().default(null),
      agentMode: z.string().nullable().optional(),
      progress: planProgressSchema.nullable().default(null),
      doing: z.string().nullable().optional(),
      interruptionChoice: interruptionChoiceSchema.nullable().optional(),
      needsYou: z.string().nullable().optional(),
      waitingOn: z.number().int().positive().optional(),
      background: backgroundWaitSchema.optional(),
      finishedAt: z.string().nullable().optional(),
      usageWaitUntil: z.string().optional(),
    })
    .nullable(),
  archivedAt: z.string().nullable(),
  autoArchivedDays: z.number().int().positive().optional(),
  pinnedAt: z.string().nullable(),
  pinnedOrder: z.number().int().nullable().default(null),
  projectOrder: z.number().int().nullable().default(null),
  unread: z.boolean(),
  assistant: z.boolean().optional(),
  runChat: z.boolean().optional(),
  needsInput: z.boolean(),
  seenAt: z.string().nullable().optional(),
  waitingSince: z.string().nullable().optional(),
  attention: conversationAttentionSchema.nullable().default(null),
  planPhase: planPhaseSchema.nullable().optional(),
  shellAlert: z.string().max(200).optional(),
  titleSource: titleSourceSchema.default('message'),
  category: categorySchema.nullable().default(null),
  branch: z.string().nullable().optional(),
  teammate: teammateTagSchema.nullable().optional(),
  pullRequest: chatPullRequestStateSchema.nullable().optional(),
  parent: chatRefSchema.optional(),
  formerParent: formerParentSchema.optional(),
  thread: threadLinkSchema.optional(),
  threadCount: z.number().int().positive().optional(),
  match: searchMatchSchema.optional(),
});
export type ConversationSummary = z.infer<typeof conversationSummarySchema>;

export function archivedInactiveLine(days: number): string {
  return `Archived after ${days} ${days === 1 ? 'day' : 'days'} without activity`;
}

export const RENAMED_TITLE_MAX_LENGTH = 100;
export const CONVERSATION_SEARCH_MAX_LENGTH = 200;

export const updateConversationRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(RENAMED_TITLE_MAX_LENGTH).optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
    autoTitle: z.boolean().optional(),
  })
  .refine((update) => Object.values(update).some((value) => value !== undefined), {
    message: 'Change the title, pin, archive, or auto-title state.',
  });
export type UpdateConversationRequest = z.infer<typeof updateConversationRequestSchema>;

export const conversationOrderRequestSchema = z.object({
  conversationIds: z.array(z.uuid()).min(1).max(500),
});
export type ConversationOrderRequest = z.infer<typeof conversationOrderRequestSchema>;

export const activityStepSchema = z.object({
  name: z.string(),
  done: z.boolean(),
  toolCallId: z.string().optional(),
  reasoningId: z.string().optional(),
  subagent: z.boolean().optional(),
  textOffset: z.number().int().nonnegative().optional(),
  textBefore: z.string().optional(),
  textHeld: z.number().int().nonnegative().optional(),
  startedAt: z.number().optional(),
  finishedAt: z.number().optional(),
  toolKind: z.string().optional(),
  toolName: z.string().optional(),
  target: z.string().optional(),
  diffs: z.array(stepDiffSchema).optional(),
});
export type ActivityStep = z.infer<typeof activityStepSchema>;

export const conversationDetailSchema = z.object({
  conversation: conversationSummarySchema,
  messages: z.array(messageSchema),
  runs: z.array(runSchema),
  activity: z.record(z.string(), z.array(activityStepSchema)),
  settings: chatSettingsSchema,
  usageTotals: conversationUsageSchema,
  tasks: z.array(taskOverviewSchema),
  approvals: z.array(approvalSchema),
  advice: z.record(z.string(), adviceSummarySchema).optional(),
  orchestrations: z.record(z.string(), orchestrationSchema).optional(),
  plans: conversationPlansSchema.optional(),
  compactions: z.array(compactionSchema).optional(),
  continuedIn: z.array(continuationSchema).optional(),
  topics: z.array(assistantTopicSchema).optional(),
  queue: z.array(queuedMessageSchema).optional(),
  memberMessages: z.array(memberMessageSchema).optional(),
  railFlags: z.array(railFlagSchema).optional(),
  browserShots: z.array(browserShotSchema).optional(),
  chatFiles: z.array(chatFileSchema).optional(),
  artifactPages: z.array(artifactPageSchema).optional(),
  commands: z.array(commandRunSchema).optional(),
  interruption: interruptionSchema.nullable().optional(),
  subagents: z.record(z.string(), z.array(subagentRowSchema)).optional(),
  backgroundTasks: z.record(z.string(), z.array(backgroundTaskSchema)).optional(),
  promptCache: promptCacheSchema.optional(),
  asks: z.array(chatAskSchema).optional(),
  threadStarts: z.array(threadsStartSchema).optional(),
  aboutMeNotes: z.array(aboutMeNoteSchema).optional(),
  memoryNotes: z.array(memoryNoteSchema).optional(),
  campMoveOffer: campMoveOfferSchema.optional(),
  campMoves: z.array(campMoveSchema).optional(),
});
export type ConversationDetail = z.infer<typeof conversationDetailSchema>;

export const conversationRunsSchema = z.object({
  runs: z.array(runSchema),
  usageTotals: conversationUsageSchema,
  promptCache: promptCacheSchema.optional(),
});
export type ConversationRuns = z.infer<typeof conversationRunsSchema>;

export const createConversationRequestSchema = z.object({
  id: z.uuid(),
  sessionType: sessionTypeSchema.optional(),
  terminalProvider: nativeTerminalProviderSchema.optional(),
  projectIds: z.array(z.uuid()).max(20).optional(),
  title: z.string().trim().min(1).max(100).optional(),
});
export type CreateConversationRequest = z.infer<typeof createConversationRequestSchema>;

export const sendMessageRequestSchema = z
  .object({
    id: z.uuid(),
    content: z.string().trim(),
    attachmentIds: z.array(z.uuid()).max(ATTACHMENTS_PER_MESSAGE).default([]),
    annotations: z.array(annotationInputSchema).max(ANNOTATIONS_PER_MESSAGE).default([]),
    source: messageSourceSchema.optional(),
  })
  .refine((request) => request.content.length > 0 || request.attachmentIds.length > 0, {
    message: 'Write a message or attach a file.',
    path: ['content'],
  });
export type SendMessageRequest = z.infer<typeof sendMessageRequestSchema>;

export const sendMessageResponseSchema = z.object({
  message: messageSchema,
  run: runSchema,
});
export type SendMessageResponse = z.infer<typeof sendMessageResponseSchema>;

export function clipAtWord(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  const space = trimmed.slice(0, max).lastIndexOf(' ');
  const words = space > max / 2 ? trimmed.slice(0, space) : trimmed.slice(0, max - 1);
  return `${words.trimEnd()}…`;
}

export function titleFromMessage(content: string): string {
  const firstLine = content.trim().split('\n')[0] ?? '';
  return clipAtWord(firstLine, TITLE_MAX_LENGTH) || UNTITLED_CONVERSATION;
}
