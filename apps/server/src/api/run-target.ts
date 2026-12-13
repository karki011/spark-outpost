import {
  isGatedProvider,
  needsGatedProvider,
  type CapabilityOption,
  type ChatSettings,
  type ConfigValues,
  type ModelSwitch,
  type ProviderCapabilities,
  type ProviderId,
  unpinnedModel,
} from '@spark-outpost/contracts';
import { agentDefinitions } from '../agents/acp/agents.ts';
import { fastOptionOf } from '../agents/acp/fast-option.ts';
import { cardFor } from '../model-cards/cards.ts';
import type { Db, Queryable } from '../persistence/db.ts';
import type { RunTarget } from '../persistence/conversations.ts';
import {
  ConversationMissingError,
  draftChatSettings,
  gatedChatSettings,
  gatedDraftSettings,
  getCapabilities,
  resolveChatSettings,
} from '../persistence/chat-settings.ts';
import { BadRequestError } from './validation.ts';

const NO_PROVIDER = 'Connect an AI provider before sending a message.';

export interface RunTargetDeps {
  db: Db;
  workspaceId: string;
  fixedRunProvider?: string | undefined;
}

interface SettingsSource {
  chat: (db: Queryable, conversationId: string) => Promise<ChatSettings>;
  draft: (db: Queryable, workspaceId: string) => Promise<ChatSettings>;
}

const CHAT_SETTINGS: SettingsSource = { chat: resolveChatSettings, draft: draftChatSettings };
const GATED_SETTINGS: SettingsSource = { chat: gatedChatSettings, draft: gatedDraftSettings };

async function chatTarget(
  { db, workspaceId, fixedRunProvider }: RunTargetDeps,
  conversationId: string,
  source: SettingsSource,
): Promise<RunTarget | null> {
  const session = await db.query<{ session_type: string }>(
    'SELECT session_type FROM conversations WHERE id = $1',
    [conversationId],
  );
  if (session.rows[0]?.session_type === 'terminal')
    throw new BadRequestError('Use this session’s terminal to continue working.');
  if (fixedRunProvider) return { provider: fixedRunProvider };
  const settings = await source.chat(db, conversationId).catch((error: unknown) => {
    if (error instanceof ConversationMissingError) return source.draft(db, workspaceId);
    throw error;
  });
  return targetOf(db, workspaceId, settings);
}

export async function resolveRunTarget(
  deps: RunTargetDeps,
  conversationId: string,
): Promise<RunTarget> {
  const target = await chatTarget(deps, conversationId, CHAT_SETTINGS);
  if (!target) throw new BadRequestError(NO_PROVIDER);
  return target;
}

export async function gatedChatTarget(
  deps: RunTargetDeps,
  conversationId: string,
  role: string,
): Promise<RunTarget> {
  const target = await chatTarget(deps, conversationId, GATED_SETTINGS);
  if (target) return target;
  throw (
    (await gatedProviderMissing(deps.db, deps.workspaceId, role)) ??
    new BadRequestError(NO_PROVIDER)
  );
}

export async function gatedDefaultTarget(
  db: Queryable,
  workspaceId: string,
): Promise<RunTarget | null> {
  return targetOf(db, workspaceId, await gatedDraftSettings(db, workspaceId));
}

export class GatedProviderMissingError extends BadRequestError {}

async function gatedProviderMissing(
  db: Queryable,
  workspaceId: string,
  role: string,
): Promise<GatedProviderMissingError | null> {
  const draft = await draftChatSettings(db, workspaceId);
  return draft.provider !== null && !isGatedProvider(draft.provider)
    ? new GatedProviderMissingError(needsGatedProvider(role))
    : null;
}

export async function gatedRunTarget(
  { db, workspaceId, fixedRunProvider }: RunTargetDeps,
  role: string,
): Promise<RunTarget> {
  if (fixedRunProvider) return { provider: fixedRunProvider };
  const target = await gatedDefaultTarget(db, workspaceId);
  if (target) return target;
  throw (await gatedProviderMissing(db, workspaceId, role)) ?? new BadRequestError(NO_PROVIDER);
}

async function targetOf(
  db: Queryable,
  workspaceId: string,
  settings: ChatSettings,
): Promise<RunTarget | null> {
  if (!settings.provider) return null;
  const capabilities = await getCapabilities(db, workspaceId, settings.provider);
  const offered =
    settings.model === null || !capabilities
      ? settings.model
      : offeredPin(settings.provider, settings.model, capabilities.models);
  const resolvesNames = agentDefinitions[settings.provider].resolvesModelNames === true;
  const kept = offered ?? (resolvesNames ? settings.model : null);
  const model =
    kept ??
    (settings.model === null ? unpinnedModel(capabilities) : (capabilities?.defaultModel ?? null));
  return {
    provider: settings.provider,
    model,
    modelSwitch: droppedPin(settings.model, kept, model, capabilities),
    effort: settings.effort,
    permission: settings.permission,
    agentMode: settings.agentMode,
    level: settings.level,
    options: withFast(settings),
    ...(settings.provider === 'acp' ? { acpAgentId: settings.acpAgentId ?? null } : {}),
  };
}

function withFast(settings: ChatSettings): ConfigValues {
  const fastOption = settings.provider ? fastOptionOf(settings.provider) : null;
  return fastOption && settings.fast
    ? { ...settings.options, [fastOption]: true }
    : settings.options;
}

function droppedPin(
  pinned: string | null,
  offered: string | null,
  used: string | null,
  capabilities: ProviderCapabilities | null,
): ModelSwitch | null {
  if (pinned === null || offered !== null || used === null || !capabilities?.access) return null;
  const label = capabilities.models.find((option) => option.id === used)?.label ?? used;
  return {
    provider: capabilities.provider,
    signIn: capabilities.access.signIn,
    from: { id: pinned, label: pinned },
    to: { id: used, label },
    learned: false,
  };
}

function offeredPin(
  provider: ProviderId,
  pinned: string,
  models: readonly CapabilityOption[],
): string | null {
  if (models.some((model) => model.id === pinned)) return pinned;
  const card = cardFor({ id: pinned }, provider);
  if (!card) return null;
  return models.find((model) => cardFor({ id: model.id }, provider)?.id === card.id)?.id ?? null;
}
