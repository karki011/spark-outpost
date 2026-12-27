import { z } from 'zod';
import { reportCheckSchema } from './thread-checks.ts';
import { delegationRouteSchema, delegationTierSchema } from './delegation-tiers.ts';
import { chatRefSchema } from './chat-ref.ts';
import { involvementLevelSchema } from './involvement-levels.ts';
import { prChecksSchema } from './pr-follow-up.ts';
import {
  THREAD_TASK_MAX,
  THREAD_TITLE_MAX,
  threadsStartedActivitySchema,
} from './start-threads-action.ts';
import { threadSettledSchema } from './thread-settle.ts';
import { threadPullStateSchema, threadStatusSchema, type ThreadStatus } from './thread-status.ts';
import { suggestedThreadSchema, threadSuggestionSchema } from './thread-suggestions.ts';

const pieceTitle = z.string().trim().min(1).max(THREAD_TITLE_MAX);
const pieceChoice = z.string().trim().min(1).max(200);

export const threadPieceSchema = z.object({
  title: pieceTitle,
  task: z.string().trim().min(1).max(THREAD_TASK_MAX),
  project: pieceChoice.optional(),
  agent: pieceChoice.optional(),
  model: pieceChoice.optional(),
  tier: delegationTierSchema.optional(),
  purpose: delegationRouteSchema.shape.purpose.optional(),
  effort: pieceChoice.optional(),
  mode: pieceChoice.optional(),
  autonomy: involvementLevelSchema.optional(),
  stackedOn: pieceTitle.optional(),
  startsAfter: z.array(pieceTitle).default([]),
  suggestion: z.uuid().optional(),
});
export type ThreadPiece = z.infer<typeof threadPieceSchema>;

export const threadStartedWithSchema = z.object({
  routing: delegationRouteSchema.optional(),
  provider: z.string(),
  model: z.string().nullable(),
  effort: z.string().nullable(),
  agentMode: z.string().nullable(),
  level: involvementLevelSchema.nullable(),
});
export type ThreadStartedWith = z.infer<typeof threadStartedWithSchema>;

export const chatAgentModelSchema = z.object({
  provider: z.string().nullable(),
  model: z.string().nullable(),
  ranModel: z.string().nullable(),
});
export type ChatAgentModel = z.infer<typeof chatAgentModelSchema>;

export const threadPullRequestSchema = z.object({
  number: z.number().int().positive(),
  url: z.string(),
  state: threadPullStateSchema,
  checks: prChecksSchema,
});
export type ThreadPullRequest = z.infer<typeof threadPullRequestSchema>;

export const threadResultSchema = z.enum(['done', 'partial', 'blocked', 'request_review']);
export type ThreadResult = z.infer<typeof threadResultSchema>;

export const threadReportSchema = z.object({
  status: threadStatusSchema,
  reason: z.string().nullable(),
  result: threadResultSchema.nullable().default(null),
  changed: z.string(),
  proof: z.string().optional(),
  risks: z.string(),
  blockers: z.string(),
  suggested: z.array(suggestedThreadSchema).default([]),
  said: z.string().default(''),
  branch: z.string().nullable(),
  committed: z.boolean(),
  pushed: z.boolean(),
  pullRequest: threadPullRequestSchema.nullable(),
  check: reportCheckSchema.optional(),
});
export type ThreadReport = z.infer<typeof threadReportSchema>;

export const NONE_STATED = 'None stated';
export const REPORTED_BLOCKER = 'It reported a blocker.';

const NOTHING =
  /^(?:none(?: stated)?|nothing(?: changed)?|no (?:changes?|blockers?|files? changed)|n\/a)\.?$/i;

function saysNothing(text: string): boolean {
  const plain = text
    .trim()
    .replace(/^(?:[-*+]|\d+[.)])\s+/, '')
    .replace(/[*_`]/g, '')
    .trim();
  return NOTHING.test(plain);
}

export function reportBlocked(
  report: Pick<ThreadReport, 'result' | 'changed' | 'blockers'>,
): boolean {
  if (report.result !== null) return report.result === 'blocked';
  return saysNothing(report.changed) && !saysNothing(report.blockers);
}

export function reportAsksForReview(stored: Pick<ThreadReport, 'reason' | 'result'>): boolean {
  return stored.reason === null && stored.result === 'request_review';
}

export function reportStatus(
  report: Pick<ThreadReport, 'status' | 'reason' | 'result' | 'changed' | 'blockers'>,
): ThreadStatus {
  return report.reason === null && reportBlocked(report) ? 'needs_you' : report.status;
}
export const ALSO_SAID = 'Also said';
export const REPORT_FOR = "For this chat's agent · not your message";
export const REPORT_FOOTER =
  "Written by the thread's agent, not checked by Spark. The branch and pull request line is Spark's own record.";

export const threadRowSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  position: z.number().int().nonnegative(),
  status: threadStatusSchema,
  why: z.string().nullable(),
  task: z.string(),
  branch: z.string().nullable(),
  pullRequest: threadPullRequestSchema.nullable(),
  startedWith: threadStartedWithSchema,
  ranModel: z.string().nullable().default(null),
  agent: chatAgentModelSchema.default({ provider: null, model: null, ranModel: null }),
  startedByYou: z.boolean().optional(),
  stackedOn: chatRefSchema.nullable(),
  startsAfter: z.array(chatRefSchema),
  startedAt: z.string().nullable(),
  report: threadReportSchema.nullable(),
  reportedAt: z.string().nullable(),
  checkRunning: z.boolean().optional(),
  settled: threadSettledSchema.optional(),
});
export type ThreadRow = z.infer<typeof threadRowSchema>;

export const threadsResponseSchema = z.object({ threads: z.array(threadRowSchema) });
export type ThreadsResponse = z.infer<typeof threadsResponseSchema>;

export const settleThreadResponseSchema = z.object({
  parentId: z.uuid().nullable(),
  thread: threadRowSchema,
});
export type SettleThreadResponse = z.infer<typeof settleThreadResponseSchema>;

export const threadsStartSchema = threadsStartedActivitySchema.extend({ runId: z.uuid() });
export type ThreadsStart = z.infer<typeof threadsStartSchema>;

export const threadLinkSchema = z.object({
  position: z.number().int().nonnegative(),
  status: threadStatusSchema,
  stage: z.string().optional(),
  checkRunning: z.boolean().optional(),
  settled: threadSettledSchema.optional(),
});

export const formerParentSchema = z.object({ title: z.string() });

export const chatAskKindSchema = z.enum([
  'task',
  'message',
  'reply',
  'report',
  'wrap_up',
  'suggestion',
]);
export type ChatAskKind = z.infer<typeof chatAskKindSchema>;

export const chatAskStateSchema = z.enum(['waiting', 'replied', 'no_reply']);
export type ChatAskState = z.infer<typeof chatAskStateSchema>;

export const chatAskDeliverySchema = z.enum(['turn', 'steer']);
export type ChatAskDelivery = z.infer<typeof chatAskDeliverySchema>;

export const chatAskSteerSchema = z.object({
  time: z.string(),
  textOffset: z.number().int().nonnegative().nullable(),
  textBefore: z.string().nullable(),
  textHeld: z.number().int().nonnegative().nullable(),
});
export type ChatAskSteer = z.infer<typeof chatAskSteerSchema>;

export const chatAskSchema = z.object({
  id: z.uuid(),
  kind: chatAskKindSchema,
  from: z.object({ id: z.uuid().nullable(), title: z.string() }),
  fromRunId: z.uuid().nullable(),
  to: chatRefSchema,
  body: z.string(),
  replyTo: z.uuid().nullable(),
  state: chatAskStateSchema.nullable(),
  deliveredAs: chatAskDeliverySchema.nullable(),
  runId: z.uuid().nullable(),
  noReplyReason: z.string().nullable(),
  report: threadReportSchema.nullable(),
  suggestions: z.array(threadSuggestionSchema).default([]),
  steeredAt: chatAskSteerSchema.nullable().optional(),
  createdAt: z.string(),
  settledAt: z.string().nullable(),
});
export type ChatAsk = z.infer<typeof chatAskSchema>;

const ASK_STATE_WORDS: Record<ChatAskState, string> = {
  waiting: 'Waiting',
  replied: 'Replied',
  no_reply: 'No reply',
};

const FIRST_LINE_MAX = 120;

function firstLine(text: string): string {
  const line = (text.trim().split('\n')[0] ?? '').trim();
  return line.length <= FIRST_LINE_MAX ? line : `${line.slice(0, FIRST_LINE_MAX - 1).trimEnd()}…`;
}

export function startedThreadsLabel(count: number): string {
  return `Started ${count} ${count === 1 ? 'thread' : 'threads'}`;
}

export function startedThreadsLine(titles: readonly string[]): string {
  return `${startedThreadsLabel(titles.length)}: ${titles.join(', ')}`;
}

export function sentToChatLine(chat: string, body: string, state: ChatAskState | null): string {
  if (state === null) return `Sent to ${chat}: ${firstLine(body)}`;
  return `Asked ${chat}: ${firstLine(body)} · ${ASK_STATE_WORDS[state]}`;
}

export const SPARK_WRITTEN_MARK = '[Written by Spark, not by the user.]';

export const SPARK_NOTE_LINE = 'Note from Spark';

export function withoutSparkMark(body: string): string {
  return body.replaceAll(SPARK_WRITTEN_MARK, '');
}

export function fromChatLine(chat: string, body: string): string {
  return `From ${chat}: ${firstLine(body)}`;
}

export function exchangesLine(count: number, chat: string): string {
  return `${count} ${count === 1 ? 'exchange' : 'exchanges'} with ${chat}`;
}
