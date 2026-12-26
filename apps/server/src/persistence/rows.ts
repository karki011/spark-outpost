import {
  friendlyStep,
  agentRoleSchema,
  categorySchema,
  modelSwitchSchema,
  quietTickSchema,
  needsYouLines,
  faceFromName,
  teammateFaceSchema,
  titleSourceSchema,
  chatPullRequestStateSchema,
  todoListSchema,
  subagentWaitSchema,
  waitingOnLabel,
  agentsWorkingLabel,
  applySubagentEvent,
  emptySubagentRoster,
  parseRunEvent,
  rosterCounts,
  type AgentRole,
  type Attachment,
  type ConversationSummary,
  type CostSource,
  type InterruptionChoice,
  type InvolvementLevel,
  type Message,
  type PlanProgress,
  type Run,
  type RunMode,
  type RunStatus,
  type RunUsage,
  type StartAs,
  type TeammateTag,
  type TokenUsage,
} from '@spark-outpost/contracts';
import { planPhase } from '../plans/plan-phase.ts';
import { WORKFLOW_LANE } from './chat-turns.ts';
import { toAttention, type PendingApprovalRow } from './attention.ts';
import { threadFields, type ThreadSummaryRow } from './thread-facts.ts';

export const MESSAGE_COLUMNS = 'id, conversation_id, role, content, run_id, created_at';

export interface MessageRow {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  run_id: string | null;
  created_at: Date;
}

function onWorkflowLane(row: Pick<RunRow, 'parent_run_id' | 'route'>): boolean {
  const route = row.route;
  return (
    !row.parent_run_id && typeof route === 'object' && route !== null && WORKFLOW_LANE in route
  );
}

export interface RunRow {
  id: string;
  conversation_id: string;
  user_message_id: string | null;
  provider: string;
  voice_pilot?: boolean;
  source?: string | null;
  queued_plan_change?: boolean;
  route?: unknown;
  from_chat?: string | null;
  custom_agent_name?: string | null;
  spark_note?: boolean;
  quiet_tick?: unknown;
  todo?: unknown;
  status: RunStatus;
  error: string | null;
  cancel_requested_at: Date | null;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
  model: string | null;
  effort: string | null;
  context_used: number | null;
  context_size: number | null;
  cost_usd: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
  cached_read_tokens: number | null;
  cached_write_tokens: number | null;
  thought_tokens: number | null;
  subagent_tokens?: number | null;
  cost_source?: CostSource | null;
  mode?: RunMode | null;
  picked_mode?: RunMode | null;
  start_as?: StartAs | null;
  level?: InvolvementLevel | null;
  snapshot_kind?: 'git' | 'files' | null;
  reverted_at?: Date | null;
  parent_run_id?: string | null;
  role?: AgentRole | null;
  step_index?: number | null;
  agent_label?: string | null;
  used_model?: string | null;
  category?: string | null;
  followed_instructions?: string[] | null;
  continues_run_id?: string | null;
  interruption_choice?: InterruptionChoice | null;
  model_switch?: unknown;
  error_details?: string | null;
  usage_wait_until?: Date | null;
}

export interface ConversationSummaryRow extends PendingApprovalRow, ThreadSummaryRow {
  id: string;
  shell_alert?: string | null;
  title: string;
  updated_at: Date;
  project_ids: string[];
  latest_run_id: string | null;
  latest_run_status: RunStatus | null;
  latest_run_error: string | null;
  latest_run_step: string | null;
  latest_run_wait?: unknown;
  latest_run_agents?: unknown;
  latest_run_provider: string | null;
  latest_run_agent_mode?: string | null;
  latest_run_mode?: RunMode | null;
  latest_run_request?: string | null;
  ordinary_chat?: boolean | null;
  latest_run_interruption_choice?: InterruptionChoice | null;
  latest_run_asking_reply?: string | null;
  latest_run_progress: {
    done: number;
    active: number;
    total: number;
    doing?: string | null;
  } | null;
  archived_at: Date | null;
  auto_archived_days?: number | null;
  pinned_at: Date | null;
  pinned_order: number | null;
  project_order: number | null;
  unread: boolean;
  assistant?: boolean;
  run_chat?: boolean;
  seen_at?: Date | null;
  latest_run_finished_at?: Date | null;
  latest_run_usage_wait_until?: Date | null;
  waiting_since?: Date | null;
  needs_input: boolean;
  pull_request?: string | null;
  title_source: string;
  category: string | null;
  teammate_id: string | null;
  teammate_name: string | null;
  teammate_role: string | null;
  teammate_shape: string | null;
  teammate_color: string | null;
}

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

export function toMessage(row: MessageRow, attachments: Attachment[] = []): Message {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    runId: row.run_id,
    createdAt: row.created_at.toISOString(),
    attachments,
  };
}

export function toRun(row: RunRow): Run {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    userMessageId: row.user_message_id,
    provider: row.provider,
    status: row.status,
    error: row.error,
    cancelRequested: row.cancel_requested_at !== null,
    createdAt: row.created_at.toISOString(),
    startedAt: iso(row.started_at),
    finishedAt: iso(row.finished_at),
    model: row.model,
    usedModel: row.used_model ?? null,
    effort: row.effort,
    usage: toRunUsage(row),
    mode: row.mode ?? null,
    pickedMode: row.picked_mode ?? null,
    startAs: row.start_as ?? null,
    level: row.level ?? null,
    snapshot: row.snapshot_kind ?? null,
    revertedAt: iso(row.reverted_at ?? null),
    parentRunId: row.parent_run_id ?? null,
    role: agentRoleSchema.safeParse(row.role).data ?? null,
    stepIndex: row.step_index ?? null,
    agentLabel: row.agent_label ?? null,
    ...(row.custom_agent_name ? { agentName: row.custom_agent_name } : {}),
    category: categorySchema.safeParse(row.category).data ?? null,
    following: row.followed_instructions ?? null,
    todo: todoListSchema.safeParse(row.todo).data ?? null,
    continuesRunId: row.continues_run_id ?? null,
    interruptionChoice: row.interruption_choice ?? null,
    modelSwitch: modelSwitchSchema.safeParse(row.model_switch).data ?? null,
    errorDetails: row.error_details ?? null,
    ...(row.status === 'queued' && row.usage_wait_until
      ? { usageWaitUntil: row.usage_wait_until.toISOString() }
      : {}),
    ...(row.voice_pilot ? { pilot: true } : {}),
    ...(row.source === 'agent_cycle' ? { agentCycle: true } : {}),
    ...(row.source === 'pr_follow_up' ? { prFollowUp: true } : {}),
    ...(row.source === 'workflow' ? { workflowStarted: true } : {}),
    ...(onWorkflowLane(row) ? { workflowLane: true } : {}),
    ...quietTickOf(row),
    ...(row.source === 'ui' ? { typedByUser: true } : {}),
    ...(row.queued_plan_change ? { queuedPlanChange: true } : {}),
    ...(row.source === 'chat' ? { fromChat: row.from_chat ?? 'another chat' } : {}),
    ...(row.spark_note ? { sparkNote: true } : {}),
  };
}

export const RUN_AGENT_NAME_COLUMN = `(SELECT agent.name FROM custom_agents agent
  WHERE agent.id = r.acp_agent_id) AS custom_agent_name`;

export const RUN_FROM_CHAT_COLUMN = `(SELECT COALESCE(sender.title, ask.from_title)
  FROM chat_asks ask LEFT JOIN conversations sender ON sender.id = ask.from_conversation_id
  WHERE ask.id = r.user_message_id) AS from_chat`;

export const RUN_QUIET_TICK_COLUMN = `(SELECT jsonb_build_object(
    'workflowId', qw.workflow_id, 'workflowName', qw.workflow_name)
  FROM workflow_runs qw
  JOIN workflow_triggers qt ON qt.workspace_id = qw.workspace_id
    AND qt.workflow_id = qw.workflow_id AND qt.quiet_when_clean
  WHERE qw.run_id = r.id AND qw.report_message_id IS NULL AND r.status = 'succeeded'
    AND r.parent_run_id IS NULL AND COALESCE(r.route ? '${WORKFLOW_LANE}', false)
  LIMIT 1) AS quiet_tick`;

function quietTickOf(row: Pick<RunRow, 'quiet_tick'>): Pick<Run, 'quietTick'> {
  const tick = quietTickSchema.safeParse(row.quiet_tick);
  return tick.success ? { quietTick: tick.data } : {};
}

function toTokenUsage(row: RunRow): TokenUsage | null {
  if (row.input_tokens === null || row.output_tokens === null) return null;
  return {
    input: row.input_tokens,
    output: row.output_tokens,
    total: row.total_tokens ?? row.input_tokens + row.output_tokens,
    cachedRead: row.cached_read_tokens,
    cachedWrite: row.cached_write_tokens,
    thought: row.thought_tokens,
    ...(row.subagent_tokens ? { subagents: Number(row.subagent_tokens) } : {}),
  };
}

function toRunUsage(row: RunRow): RunUsage | null {
  const tokens = toTokenUsage(row);
  const costUsd = row.cost_usd === null ? null : Number(row.cost_usd);
  if (row.context_size === null && tokens === null && costUsd === null) return null;
  return {
    contextUsed: row.context_used,
    contextSize: row.context_size,
    costUsd,
    costSource: row.cost_source ?? null,
    tokens,
  };
}

function latestWait(row: ConversationSummaryRow) {
  const parsed = subagentWaitSchema.safeParse(row.latest_run_wait);
  return parsed.success && parsed.data.waitingOn > 0 ? parsed.data : null;
}

function latestAgents(row: ConversationSummaryRow): { working: number; total: number } {
  const events = Array.isArray(row.latest_run_agents) ? row.latest_run_agents : [];
  let roster = emptySubagentRoster;
  for (const payload of events) {
    const event = parseRunEvent(payload);
    if (event) roster = applySubagentEvent(roster, event);
  }
  return rosterCounts(roster);
}

function latestProgress(row: ConversationSummaryRow): PlanProgress | null {
  const progress = row.latest_run_progress;
  if (!progress || progress.total <= 0) return null;
  return { done: progress.done, active: progress.active, total: progress.total };
}

function latestDoing(row: ConversationSummaryRow): string | null {
  const doing = row.latest_run_progress?.doing?.replace(/\s+/g, ' ').trim();
  return doing ? doing : null;
}

function latestStep(row: ConversationSummaryRow): string | null {
  if (row.latest_run_status !== 'running') return null;
  const wait = latestWait(row);
  const agents = latestAgents(row);
  if (wait && agents.working > 0 && !wait.background) {
    return agentsWorkingLabel(agents.working, agents.total);
  }
  if (wait) return waitingOnLabel(wait.waitingOn, wait.background);
  return row.latest_run_step === null ? null : friendlyStep(row.latest_run_step);
}

function usageWaitOfLatest(row: ConversationSummaryRow): { usageWaitUntil?: string } {
  const until = row.latest_run_usage_wait_until;
  return row.latest_run_status === 'queued' && until ? { usageWaitUntil: until.toISOString() } : {};
}

export function toConversationSummary(row: ConversationSummaryRow): ConversationSummary {
  return {
    id: row.id,
    title: row.title,
    updatedAt: row.updated_at.toISOString(),
    projectIds: row.project_ids,
    latestRun:
      row.latest_run_id && row.latest_run_status
        ? {
            id: row.latest_run_id,
            status: row.latest_run_status,
            error: row.latest_run_error,
            step: latestStep(row),
            provider: row.latest_run_provider,
            agentMode: row.latest_run_agent_mode ?? null,
            progress: latestProgress(row),
            doing: latestDoing(row),
            interruptionChoice: row.latest_run_interruption_choice ?? null,
            needsYou: needsYouLines(row.latest_run_asking_reply ?? '')[0] ?? null,
            ...latestWait(row),
            finishedAt: iso(row.latest_run_finished_at ?? null),
            ...usageWaitOfLatest(row),
          }
        : null,
    archivedAt: iso(row.archived_at),
    ...(row.archived_at && row.auto_archived_days
      ? { autoArchivedDays: row.auto_archived_days }
      : {}),
    pinnedAt: iso(row.pinned_at),
    pinnedOrder: row.pinned_order,
    projectOrder: row.project_order,
    unread: row.unread,
    ...(row.assistant ? { assistant: true } : {}),
    ...(row.run_chat ? { runChat: true } : {}),
    seenAt: iso(row.seen_at ?? null),
    waitingSince: row.needs_input ? iso(row.waiting_since ?? null) : null,
    needsInput: row.needs_input,
    attention: row.needs_input || row.flag_title ? toAttention(row) : null,
    planPhase: planPhase({
      ordinaryChat: row.ordinary_chat === true && !row.assistant,
      hasProject: row.project_ids.length > 0,
      status: row.latest_run_status,
      provider: row.latest_run_provider,
      runMode: row.latest_run_mode ?? null,
      agentMode: row.latest_run_agent_mode ?? null,
      request: row.latest_run_request ?? null,
      pendingPlan: row.pending_plan === true,
    }),
    ...(row.shell_alert ? { shellAlert: row.shell_alert } : {}),
    titleSource: titleSourceSchema.safeParse(row.title_source).data ?? 'message',
    category: categorySchema.safeParse(row.category).data ?? null,
    teammate: toTeammateTag(row),
    pullRequest: chatPullRequestStateSchema.safeParse(row.pull_request).data ?? null,
    ...threadFields(row, {
      archived: row.archived_at !== null,
      needsInput: row.needs_input,
      runStatus: row.latest_run_status,
    }),
  };
}

function toTeammateTag(row: ConversationSummaryRow): TeammateTag | null {
  if (!row.teammate_id || row.teammate_name === null) return null;
  const face = teammateFaceSchema.safeParse({
    shape: row.teammate_shape,
    color: row.teammate_color,
  });
  return {
    id: row.teammate_id,
    name: row.teammate_name,
    role: row.teammate_role ?? '',
    face: face.data ?? faceFromName(row.teammate_name),
  };
}
