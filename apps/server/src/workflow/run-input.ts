import {
  UNSET_RUN_LEVEL,
  type AgentRole,
  type ChatAskKind,
  type ConfigValues,
  type Attachment,
  type InvolvementLevel,
  type ModelSwitch,
  type RunMode,
  type StartAs,
  AGENT_DEFAULT_MODEL,
} from '@spark-outpost/contracts';
import {
  attachmentFilesForMessages,
  attachmentsForMessages,
  type AttachmentFile,
} from '../persistence/attachments.ts';
import { usableDefault } from '../model-cards/cards.ts';
import { modelLifecycle, storedModelFacts } from '../model-cards/model-facts.ts';
import { resolveEffort } from '../providers/efforts.ts';
import type { Db } from '../persistence/db.ts';
import { latestSparkSeed } from '../persistence/compactions.ts';
import type { AgentSettings, ConversationTurn, TurnAttachment } from '../providers/provider.ts';
import { askTurnFacts } from '../threads/asks.ts';
import { askHistoryLabel, type AskPromptFacts } from '../threads/message-prompt.ts';
import type { RunIdentity } from './run-events.ts';
import { withInterruptionNote } from './continue-note.ts';
import { usableSettings } from './model-guard.ts';
import { roundPlace, stepRoots, type RunPlace } from './run-places.ts';
import { WORKFLOW_START_COLUMN, withWorkflowStart } from '../crew-flows/workflow-origin.ts';

export interface RunInput {
  identity: RunIdentity;
  workspaceId: string;
  prompt: string;
  attachments: TurnAttachment[];
  provider: string;
  acpAgentId?: string | null;
  history: ConversationTurn[];
  settings: AgentSettings;
  projectRoots: string[];
  chatFolder?: boolean;
  mode: RunMode | null;
  level: InvolvementLevel;
  agentMode: string | null;
  parentRunId: string | null;
  userRequest: string;
  role: AgentRole | null;
  askTitle: boolean;
  userTitle?: string | null;
  previousMessageId?: string | null;
  resumeKey?: string | null;
  followUp?: string | null;
  preamble?: string | null;
  startAs?: StartAs | null;
  planning?: boolean;
  plansFirst?: boolean;
  projectMove?: ProjectMove | null;
  chatWorktree?: boolean;
  assistant?: boolean;
  pilot?: boolean;
  seed?: ChatSeed | null;
  continuesRunId?: string | null;
  modelSwitch?: ModelSwitch | null;
  followUpRound?: boolean;
  followUpLane?: boolean;
  roundFolder?: string;
  workflowLane?: boolean;
  sparkRuleRetry?: boolean;
  assistantSent?: boolean;
  workflowStarted?: boolean;
  workflowStep?: boolean;
  testRun?: boolean;
  reviewRun?: boolean;
  unattended?: boolean;
  stepEdits?: boolean;
  stepUpdatesBase?: boolean;
  sparkWork?: boolean;
  chatAsk?: AskPromptFacts | null;
  turnTimes?: TurnTimes | null;
  agentCycle?: boolean;
}

export interface TurnTimes {
  startedAt: string;
  previousStartedAt: string | null;
}

export interface ChatSeed {
  text: string;
  historyFrom: number;
}

export interface ProjectMove {
  from: string;
  to: string;
}

interface RunRow {
  user_message_id: string;
  agent_cycle: boolean;
  conversation_id: string;
  workspace_id: string;
  run_model: string | null;
  run_agent_default: boolean;
  run_effort: string | null;
  provider: string;
  acp_agent_id: string | null;
  content: string;
  method: 'cli' | 'api_key' | null;
  model: string | null;
  effort: string | null;
  model_facts: unknown;
  models: { id: string; label: string }[] | null;
  project_roots: string[];
  step_checkout: RunPlace | null;
  round_place: RunPlace | null;
  run_mode: RunMode | null;
  start_as: StartAs | null;
  run_level: InvolvementLevel | null;
  follow_up_round: boolean | null;
  follow_up_lane: boolean | null;
  workflow_lane: boolean | null;
  spark_rule_retry: boolean | null;
  assistant_sent: boolean | null;
  workflow_started?: boolean | null;
  workflow_step: boolean | null;
  test_run: boolean | null;
  review_run: boolean | null;
  unattended_step: boolean | null;
  step_edits: boolean | null;
  step_updates_base: boolean | null;
  spark_work: boolean | null;
  started_at: Date;
  previous_started_at: Date | null;
  agent_mode: string | null;
  config_values: ConfigValues | null;
  parent_run_id: string | null;
  run_prompt: string | null;
  run_role: AgentRole | null;
  resume_key: string | null;
  follow_up: string | null;
  in_chat_worktree: boolean;
  title_source: string;
  chat_title: string | null;
  assistant: boolean;
  voice_pilot: boolean;
  assistant_history_from: Date | null;
  continues_run_id: string | null;
}

interface HistoryRow {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: Date;
  ask_kind: ChatAskKind | null;
  ask_from: string | null;
  from_chat: boolean;
  workflow_start: unknown;
}

const RESENT_ATTACHMENT_TURNS = 3;

const toTurnAttachment = ({ name, mediaType, kind, data }: AttachmentFile): TurnAttachment => ({
  name,
  mediaType,
  kind,
  data,
});

function asStored(row: HistoryRow): string {
  if (!row.from_chat) return withWorkflowStart(row.content, row.workflow_start);
  const ask = { id: row.id, kind: row.ask_kind ?? 'message', fromTitle: row.ask_from ?? '' };
  return askHistoryLabel(ask, row.content);
}

function withEarlierMentions(content: string, attachments: readonly Attachment[]): string {
  if (attachments.length === 0) return content;
  const mentions = attachments.map((attachment) => `[Earlier attachment: ${attachment.name}]`);
  return [content, ...mentions].join('\n');
}

function resentMessageIds(rows: readonly HistoryRow[]): Set<string> {
  return new Set(
    rows
      .filter((row) => row.role === 'user')
      .slice(-RESENT_ATTACHMENT_TURNS)
      .map((row) => row.id),
  );
}

async function loadHistory(
  db: Db,
  rows: readonly HistoryRow[],
  currentMessageId: string,
): Promise<{ history: ConversationTurn[]; attachments: TurnAttachment[] }> {
  const resent = resentMessageIds(rows);
  const earlierIds = rows.filter((row) => !resent.has(row.id)).map((row) => row.id);
  const [files, earlier] = await Promise.all([
    attachmentFilesForMessages(db, [currentMessageId, ...resent]),
    attachmentsForMessages(db, earlierIds),
  ]);
  const history = rows.map((row): ConversationTurn => {
    const resentFiles = resent.has(row.id) ? files.get(row.id) : undefined;
    if (resentFiles) {
      return {
        role: row.role,
        content: asStored(row),
        attachments: resentFiles.map(toTurnAttachment),
      };
    }
    return {
      role: row.role,
      content: withEarlierMentions(asStored(row), earlier.get(row.id) ?? []),
    };
  });
  return { history, attachments: (files.get(currentMessageId) ?? []).map(toTurnAttachment) };
}

export async function loadRunInput(
  db: Db,
  runId: string,
  historyScope: 'prior' | 'completed' = 'prior',
): Promise<RunInput> {
  const { rows } = await db.query<RunRow>(
    `SELECT r.user_message_id, r.conversation_id, c.workspace_id, r.provider,
            COALESCE(r.acp_agent_id, (SELECT p.acp_agent_id FROM runs p WHERE p.id = r.parent_run_id),
              c.acp_agent_id) AS acp_agent_id,
            COALESCE(m.content, '') AS content, r.source = 'agent_cycle' AS agent_cycle,
            COALESCE((SELECT p.source FROM runs p WHERE p.id = r.parent_run_id), r.source)
              = 'pr_follow_up' AS follow_up_round,
            (r.parent_run_id IS NULL AND r.source = 'pr_follow_up') AS follow_up_lane,
            COALESCE((SELECT p.source FROM runs p WHERE p.id = r.parent_run_id), r.source)
              = 'spark_rule' AS spark_rule_retry,
            (COALESCE((SELECT p.source FROM runs p WHERE p.id = r.parent_run_id), r.source)
              IN ('assistant', 'workflow', 'chat', 'hosted_agent') OR COALESCE(r.role = 'spark', false)
              OR COALESCE((r.route->'spark') ? 'step', false)) AS assistant_sent,
            (r.parent_run_id IS NULL AND r.source = 'workflow') AS workflow_started,
            (r.parent_run_id IS NULL AND COALESCE(r.route ? 'workflowLane', false)) AS workflow_lane,
            COALESCE((r.route->'spark') ? 'step', false) AS workflow_step,
            COALESCE((r.route->'spark'->>'test')::boolean, false) AS test_run,
            COALESCE((r.route->'spark'->>'edits')::boolean, false) AS step_edits,
            COALESCE((r.route->'spark'->>'updateBase')::boolean, false) AS step_updates_base,
            COALESCE((r.route->'spark'->>'work')::boolean, false) AS spark_work,
            COALESCE((r.route->'spark'->>'review')::boolean, false) AS review_run,
            COALESCE((r.route->'spark'->>'unattended')::boolean, false) AS unattended_step,
            r.created_at AS started_at,
            (SELECT max(p.created_at) FROM runs p
             WHERE p.conversation_id = r.conversation_id AND p.parent_run_id IS NULL
               AND p.id <> r.id AND p.created_at <= r.created_at) AS previous_started_at,
            r.model AS run_model, r.agent_default AS run_agent_default, r.effort AS run_effort,
            r.mode AS run_mode, r.start_as, r.level AS run_level, r.agent_mode, r.config_values,
            r.parent_run_id, r.prompt AS run_prompt, r.role AS run_role,
            r.route->>'resumeKey' AS resume_key, r.route->>'followUp' AS follow_up,
            c.title_source, c.title AS chat_title,
            COALESCE(r.continues_run_id, (
              SELECT p.continues_run_id FROM runs p WHERE p.id = r.parent_run_id
            )) AS continues_run_id,
            EXISTS (
              SELECT 1 FROM profiles pf
              WHERE pf.workspace_id = c.workspace_id AND pf.assistant_conversation_id = c.id
            ) AS assistant, r.voice_pilot,
            (SELECT pf.assistant_history_from FROM profiles pf
             WHERE pf.workspace_id = c.workspace_id AND pf.assistant_conversation_id = c.id
            ) AS assistant_history_from,
            pc.method, pc.model, pc.effort, pc.models,
            (SELECT to_jsonb(cap)->'model_facts' FROM provider_capabilities cap
             WHERE cap.workspace_id = c.workspace_id AND cap.provider = r.provider) AS model_facts,
            ARRAY(
              SELECT COALESCE(cw.path, p.root_path) FROM conversation_projects cp
              JOIN projects p ON p.id = cp.project_id
              LEFT JOIN chat_worktrees cw ON cw.conversation_id = cp.conversation_id
               AND cw.project_id = cp.project_id AND cw.removed_at IS NULL AND NOT cw.in_place
              WHERE cp.conversation_id = c.id ORDER BY cp.position, cp.created_at
            ) AS project_roots,
            (SELECT jsonb_build_object('path', w.checkout_path, 'root', w.checkout_root)
             FROM workflow_runs w
             WHERE w.run_id = r.parent_run_id AND w.checkout_path IS NOT NULL
               AND COALESCE((r.route->'spark') ? 'step', false)
            ) AS step_checkout,
            (SELECT jsonb_build_object('path', w.work_path, 'root', w.work_root)
             FROM pr_watches w
             JOIN runs lane ON lane.id = COALESCE(r.parent_run_id, r.id)
             WHERE lane.source = 'pr_follow_up' AND w.conversation_id = c.id
               AND w.work_path IS NOT NULL
               AND lane.route->>'resumeKey' = 'pr-follow-up:' || w.id
            ) AS round_place,
            EXISTS (
              SELECT 1 FROM chat_worktrees cw
              WHERE cw.conversation_id = c.id AND cw.removed_at IS NULL AND NOT cw.in_place
                AND cw.project_id = (
                  SELECT cp.project_id FROM conversation_projects cp WHERE cp.conversation_id = c.id
                  ORDER BY cp.position, cp.created_at LIMIT 1)
            ) AS in_chat_worktree
     FROM runs r
     LEFT JOIN messages m ON m.id = r.user_message_id
     JOIN conversations c ON c.id = r.conversation_id
     LEFT JOIN provider_connections pc
       ON pc.workspace_id = c.workspace_id AND pc.provider = r.provider
      AND pc.disconnected_at IS NULL
     WHERE r.id = $1`,
    [runId],
  );
  const row = rows[0];
  if (!row) throw new Error(`Run ${runId} was not found.`);
  if (row.parent_run_id) return withUsableModel(db, childInput(runId, row));
  if (row.agent_cycle && historyScope === 'prior')
    return withUsableModel(db, agentCycleInput(runId, row));
  const history = await db.query<HistoryRow>(
    `SELECT m.id, m.role, m.content, m.created_at,
            ask.kind AS ask_kind, COALESCE(ac.title, ask.from_title) AS ask_from,
            m.role = 'user' AND (ask.id IS NOT NULL OR EXISTS (
              SELECT 1 FROM runs hr
              WHERE hr.user_message_id = m.id AND hr.parent_run_id IS NULL
                AND hr.source = 'chat'
            )) AS from_chat, ${WORKFLOW_START_COLUMN}
     FROM messages m
     LEFT JOIN chat_asks ask ON ask.id = m.id AND m.role = 'user'
     LEFT JOIN conversations ac ON ac.id = ask.from_conversation_id
     WHERE m.conversation_id = $1
       AND ($3 OR m.created_at < (SELECT created_at FROM messages WHERE id = $2))
     ORDER BY m.created_at, m.id`,
    [row.conversation_id, row.user_message_id, historyScope === 'completed'],
  );
  const seed = row.assistant_history_from
    ? null
    : await chatSeed(db, row.conversation_id, history.rows);
  const visible = since(history.rows, row.assistant_history_from);
  if (row.agent_cycle) {
    const turns = visible.map((m) => ({ role: m.role, content: asStored(m) }));
    return { ...agentCycleInput(runId, row), history: turns, seed };
  }
  const turns = await loadHistory(db, visible, row.user_message_id);
  const input: RunInput = {
    identity: { runId, threadId: row.conversation_id },
    workspaceId: row.workspace_id,
    prompt: row.content,
    attachments: turns.attachments,
    provider: row.provider,
    ...agentOf(row),
    history: row.voice_pilot ? [] : turns.history,
    settings: settingsOf(row),
    projectRoots: stepRoots(row),
    mode: row.run_mode,
    level: row.run_level ?? UNSET_RUN_LEVEL,
    agentMode: row.agent_mode,
    parentRunId: null,
    userRequest: row.content,
    followUpRound: row.follow_up_round === true,
    followUpLane: row.follow_up_lane === true,
    ...(row.follow_up_lane === true ? { resumeKey: row.resume_key } : {}),
    ...(roundPlace(row) ? { roundFolder: roundPlace(row)!.path } : {}),
    sparkRuleRetry: row.spark_rule_retry === true,
    assistantSent: row.assistant_sent === true,
    workflowStarted: row.workflow_started === true,
    workflowLane: row.workflow_lane === true,
    reviewRun: row.review_run === true,
    chatAsk: await askTurnFacts(db, row.user_message_id),
    turnTimes: {
      startedAt: row.started_at.toISOString(),
      previousStartedAt: row.previous_started_at?.toISOString() ?? null,
    },
    role: row.run_role,
    askTitle: row.title_source !== 'user',
    userTitle: row.title_source === 'user' ? row.chat_title : null,
    assistant: row.assistant || row.voice_pilot,
    pilot: row.voice_pilot,
    previousMessageId: history.rows.at(-1)?.id ?? null,
    startAs: row.start_as,
    chatWorktree: row.in_chat_worktree,
    seed: row.voice_pilot ? null : seed,
    continuesRunId: row.continues_run_id,
  };
  const usable = await withUsableModel(db, input);
  return row.continues_run_id ? withInterruptionNote(db, usable, row.continues_run_id) : usable;
}

function agentOf(row: RunRow): Pick<RunInput, 'acpAgentId'> {
  return row.provider === 'acp' ? { acpAgentId: row.acp_agent_id } : {};
}

function since(rows: HistoryRow[], from: Date | null): HistoryRow[] {
  return from ? rows.filter((row) => row.created_at > from) : rows;
}

async function withUsableModel(db: Db, input: RunInput): Promise<RunInput> {
  const { settings, change } = await usableSettings(
    db,
    input.workspaceId,
    input.provider,
    input.settings,
  );
  return change ? { ...input, settings, modelSwitch: change } : input;
}

async function chatSeed(
  db: Db,
  conversationId: string,
  rows: readonly HistoryRow[],
): Promise<ChatSeed | null> {
  const stored = await latestSparkSeed(db, conversationId);
  if (!stored) return null;
  const covered = stored.lastMessageId
    ? rows.findIndex((row) => row.id === stored.lastMessageId)
    : -1;
  return { text: stored.summary, historyFrom: covered + 1 };
}

function settingsOf(row: RunRow): AgentSettings {
  const model =
    row.run_model ??
    (row.run_agent_default ? AGENT_DEFAULT_MODEL : usableDefault(row.provider, row.model));
  const modelLabel = row.models?.find((option) => option.id === model)?.label ?? null;
  const facts = storedModelFacts(row.model_facts);
  return {
    method: row.method,
    model,
    modelLabel,
    effort: resolveEffort({
      chosen: row.run_effort,
      connection: row.effort,
      model:
        model === null
          ? undefined
          : modelLifecycle({ id: model, label: modelLabel }, row.provider, facts[model]),
    }),
    mode: row.agent_mode,
    options: row.config_values ?? {},
  };
}

function agentCycleInput(runId: string, row: RunRow): RunInput {
  return {
    identity: { runId, threadId: row.conversation_id },
    workspaceId: row.workspace_id,
    prompt: '',
    attachments: [],
    provider: row.provider,
    ...agentOf(row),
    history: [],
    settings: settingsOf(row),
    projectRoots: row.project_roots,
    mode: row.run_mode,
    level: row.run_level ?? UNSET_RUN_LEVEL,
    agentMode: row.agent_mode,
    parentRunId: null,
    userRequest: '',
    followUpRound: false,
    role: null,
    askTitle: false,
    assistant: row.assistant,
    previousMessageId: null,
    chatWorktree: row.in_chat_worktree,
    agentCycle: true,
  };
}

function childInput(runId: string, row: RunRow): RunInput {
  return {
    identity: {
      runId,
      threadId: row.conversation_id,
      ...(row.parent_run_id ? { parentRunId: row.parent_run_id } : {}),
    },
    workspaceId: row.workspace_id,
    prompt: row.run_prompt ?? row.content,
    attachments: [],
    provider: row.provider,
    ...agentOf(row),
    history: [],
    settings: settingsOf(row),
    projectRoots: stepRoots(row),
    mode: row.run_mode,
    level: row.run_level ?? UNSET_RUN_LEVEL,
    agentMode: row.agent_mode,
    parentRunId: row.parent_run_id,
    userRequest: row.content,
    followUpRound: row.follow_up_round === true,
    followUpLane: row.follow_up_lane === true,
    ...(roundPlace(row) ? { roundFolder: roundPlace(row)!.path } : {}),
    sparkRuleRetry: row.spark_rule_retry === true,
    assistantSent: row.assistant_sent === true,
    workflowStep: row.workflow_step === true,
    testRun: row.test_run === true,
    reviewRun: row.review_run === true,
    unattended: row.unattended_step === true,
    stepEdits: row.workflow_step === true && row.step_edits === true,
    stepUpdatesBase:
      row.workflow_step === true && row.step_edits === true && row.step_updates_base === true,
    sparkWork: row.run_role === 'spark' && row.run_mode === 'ask' && row.spark_work === true,
    role: row.run_role,
    askTitle: false,
    previousMessageId: null,
    resumeKey: row.resume_key,
    followUp: row.follow_up,
    chatWorktree: row.in_chat_worktree,
    continuesRunId: row.continues_run_id,
  };
}
