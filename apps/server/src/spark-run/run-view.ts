import {
  runStatusSchema,
  sparkRunStatus,
  subChatPullStateSchema,
  tagSchema,
  type SparkRun,
  type SparkRunPullRequest,
  type SparkRunStatus,
  type SparkRunTag,
  type SparkRunWay,
  type SubChatFacts,
  type Tag,
} from '@spark-outpost/contracts';

export interface RunRow {
  id: string;
  conversation_id: string;
  chat_title: string;
  chat_archived: boolean;
  terminal: boolean;
  status: string;
  error: string | null;
  source: string | null;
  provider: string;
  model: string | null;
  effort: string | null;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
  project_ids: string[];
  branch: string | null;
  work_item_id: string | null;
  latest: boolean;
  needs_input: boolean;
  card_id: string | null;
  card_kind: string | null;
  card_title: string | null;
  pull_url: string | null;
  pull_number: number | null;
  pull_state: string | null;
  chat_pull_state: string | null;
  chat_kept_changes: boolean;
  queued_ms: string | null;
  working_ms: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cached_read_tokens: number | null;
  cached_write_tokens: number | null;
  thought_tokens: number | null;
  total_tokens: number | null;
  subagent_tokens: string | null;
  cost_usd: number | null;
  cost_source: 'reported' | 'estimated' | null;
  tool_call_count: number | null;
  cards_asked: number;
  card_wait_ms: string;
  files_changed: number | null;
  opened_pull_request: boolean;
  user_tags: unknown;
}

export interface ChatState {
  started: boolean;
  archived: boolean;
  needsInput: boolean;
  taskQueued: boolean;
  pullState: string | null;
  keptChanges: boolean;
}

function numberOrNull(value: string | number | null): number | null {
  return value === null ? null : Math.max(0, Number(value));
}

export function userTagsOf(value: unknown): Tag[] {
  return Array.isArray(value) ? value.flatMap((tag) => tagSchema.safeParse(tag).data ?? []) : [];
}

export function statusOf(runStatus: string | null, chat: ChatState): SparkRunStatus {
  const facts: SubChatFacts = {
    started: chat.started,
    archived: chat.archived,
    needsInput: chat.needsInput,
    runStatus: runStatusSchema.safeParse(runStatus).data ?? null,
    taskQueued: chat.taskQueued,
    pullRequest: subChatPullStateSchema.safeParse(chat.pullState).data ?? null,
    keptChanges: chat.keptChanges,
  };
  return sparkRunStatus(facts);
}

export function wayOf(workItemId: string | null): SparkRunWay {
  return workItemId === null ? 'plain' : 'tracked';
}

interface DerivedFacts {
  provider: string | null;
  model: string | null;
  source: string | null;
  way: SparkRunWay;
  outcome: SparkRunStatus;
}

export function runTags(userTags: Tag[], derived: DerivedFacts): SparkRunTag[] {
  const pairs: [string, string | null][] = [
    ['provider', derived.provider],
    ['model', derived.model],
    ['source', derived.source],
    ['way', derived.way],
    ['outcome', derived.outcome],
  ];
  const spark = pairs.flatMap(([key, value]) =>
    value === null ? [] : [{ key, value, derived: true }],
  );
  return [...userTags.map((tag) => ({ ...tag, derived: false })), ...spark];
}

function pullRequestOf(row: RunRow): SparkRunPullRequest | null {
  const state = subChatPullStateSchema.safeParse(row.pull_state).data;
  if (row.pull_url === null || row.pull_number === null || !state) return null;
  return { url: row.pull_url, number: row.pull_number, state };
}

function runChatState(row: RunRow): ChatState {
  return {
    started: true,
    archived: row.chat_archived,
    needsInput: row.needs_input,
    taskQueued: false,
    pullState: row.latest ? row.chat_pull_state : null,
    keptChanges: row.latest && row.chat_kept_changes,
  };
}

function measuresOf(row: RunRow): SparkRun['measures'] {
  return {
    queuedMs: numberOrNull(row.queued_ms),
    workingMs: numberOrNull(row.working_ms),
    tokens: {
      input: row.input_tokens,
      output: row.output_tokens,
      cachedRead: row.cached_read_tokens,
      cachedWrite: row.cached_write_tokens,
      thought: row.thought_tokens,
      total: row.total_tokens,
      subagent: numberOrNull(row.subagent_tokens),
    },
    costUsd: row.cost_usd,
    costSource: row.cost_source,
    toolCalls: row.tool_call_count,
    cardsAsked: row.cards_asked,
    cardWaitMs: numberOrNull(row.card_wait_ms) ?? 0,
    filesChanged: row.files_changed,
    openedPullRequest: row.opened_pull_request,
  };
}

export function toSparkRun(row: RunRow): SparkRun {
  const runStatus = runStatusSchema.parse(row.status);
  const status = statusOf(row.status, runChatState(row));
  const way = wayOf(row.work_item_id);
  return {
    id: row.id,
    conversationId: row.conversation_id,
    chatTitle: row.chat_title,
    chatArchived: row.chat_archived,
    terminal: row.terminal,
    status,
    runStatus,
    error: row.error,
    way,
    source: row.source,
    provider: row.provider,
    model: row.model,
    effort: row.effort,
    projectIds: row.project_ids,
    branch: row.branch,
    pullRequest: pullRequestOf(row),
    waitingCard:
      row.card_id === null
        ? null
        : { id: row.card_id, kind: row.card_kind ?? '', title: row.card_title ?? '' },
    workItemId: row.work_item_id,
    tags: runTags(userTagsOf(row.user_tags), {
      provider: row.provider,
      model: row.model,
      source: row.source,
      way,
      outcome: status,
    }),
    createdAt: row.created_at.toISOString(),
    startedAt: row.started_at?.toISOString() ?? null,
    finishedAt: row.finished_at?.toISOString() ?? null,
    measures: measuresOf(row),
  };
}
