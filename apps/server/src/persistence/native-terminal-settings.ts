import {
  DEFAULT_INVOLVEMENT_LEVEL,
  defaultModeFor,
  permissionFor,
  type TrackedTerminalProvider,
  type InvolvementLevel,
} from '@spark-outpost/contracts';
import { connectionDefaults } from './chat-connection-defaults.ts';
import type { RunTarget } from './conversations.ts';
import type { Queryable } from './db.ts';

const AGENT_DEFAULT_MODEL = 'default';

function chosenModel(model: string | null | undefined): string | null {
  return model && model !== AGENT_DEFAULT_MODEL ? model : null;
}

async function lastUsedModel(
  db: Queryable,
  conversationId: string,
  provider: TrackedTerminalProvider,
): Promise<string | null> {
  const { rows } = await db.query<{ model: string }>(
    `SELECT used_model AS model FROM runs
     WHERE conversation_id = $1 AND provider = $2 AND parent_run_id IS NULL AND used_model IS NOT NULL
     ORDER BY created_at DESC LIMIT 1`,
    [conversationId, provider],
  );
  return rows[0]?.model ?? null;
}

export async function terminalModel(
  db: Queryable,
  conversationId: string,
  provider: TrackedTerminalProvider,
): Promise<string | null> {
  const { rows } = await db.query<{
    workspace_id: string;
    overrides: Record<string, { model?: string }>;
  }>('SELECT workspace_id, overrides FROM conversations WHERE id = $1', [conversationId]);
  const row = rows[0];
  if (!row) return null;
  const picked = row.overrides[provider]?.model;
  if (picked === AGENT_DEFAULT_MODEL) return null;
  const saved = chosenModel(picked);
  if (saved) return saved;
  const used = await lastUsedModel(db, conversationId, provider);
  if (used) return used;
  const defaults = await connectionDefaults(db, row.workspace_id);
  return chosenModel(defaults.get(provider)?.model);
}

export async function terminalLaunchModel(
  db: Queryable,
  conversationId: string,
  provider: TrackedTerminalProvider,
  runId: string | null,
): Promise<string | null> {
  if (!runId) return terminalModel(db, conversationId, provider);
  const { rows } = await db.query<{ model: string | null }>(
    'SELECT model FROM runs WHERE id = $1',
    [runId],
  );
  return chosenModel(rows[0]?.model);
}

export async function recordTerminalLaunch(
  db: Queryable,
  session: { id: string; generation: number },
  observation: string,
  model: string | null,
): Promise<void> {
  await db.query(
    `UPDATE native_terminal_sessions SET observation = $3, launch_model = $4, launched_at = now()
     WHERE id = $1 AND generation = $2`,
    [session.id, session.generation, observation, model],
  );
}

export async function nativeTerminalTarget(
  db: Queryable,
  conversationId: string,
  provider: TrackedTerminalProvider,
  plan = false,
): Promise<RunTarget> {
  const { rows } = await db.query<{
    overrides: Record<string, { agentMode?: string; level?: InvolvementLevel }>;
    default_level: InvolvementLevel | null;
  }>(
    `SELECT c.overrides, p.default_level FROM conversations c
      LEFT JOIN profiles p ON p.workspace_id = c.workspace_id WHERE c.id = $1`,
    [conversationId],
  );
  const saved = rows[0]?.overrides[provider];
  const agentMode = plan
    ? provider === 'claude'
      ? 'plan'
      : 'read-only'
    : (saved?.agentMode ?? defaultModeFor(provider));
  return {
    provider,
    model: await terminalModel(db, conversationId, provider),
    agentMode,
    permission: permissionFor(provider, agentMode),
    level: saved?.level ?? rows[0]?.default_level ?? DEFAULT_INVOLVEMENT_LEVEL,
  };
}

export interface TerminalLaunchSettings {
  recordLikeChat: boolean;
  compactIdle: boolean;
}

export async function terminalLaunchSettings(
  db: Queryable,
  conversationId: string,
): Promise<TerminalLaunchSettings> {
  const { rows } = await db.query<{ recording: boolean; compact_idle: boolean }>(
    `SELECT p.terminal_record_like_chat AS recording, p.compact_idle_conversations AS compact_idle
      FROM conversations c JOIN profiles p ON p.workspace_id = c.workspace_id WHERE c.id = $1`,
    [conversationId],
  );
  return {
    recordLikeChat: rows[0]?.recording === true,
    compactIdle: rows[0]?.compact_idle === true,
  };
}

export async function recordsTerminalLikeChat(
  db: Queryable,
  conversationId: string,
): Promise<boolean> {
  return (await terminalLaunchSettings(db, conversationId)).recordLikeChat;
}
