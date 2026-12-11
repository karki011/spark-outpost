import {
  DEFAULT_INVOLVEMENT_LEVEL,
  defaultModeFor,
  isGatedProvider,
  permissionFor,
  type AgentModeOption,
  type CapabilityOption,
  type ConfigOptionInfo,
  type ConfigValues,
  type InvolvementLevel,
  type ChatSettings,
  type ProviderCapabilities,
  type ProviderId,
  type UpdateChatSettingsRequest,
} from '@spark-outpost/contracts';
import {
  cardFor,
  effectiveDefaultModel,
  retirementOf,
  usableDefault,
} from '../model-cards/cards.ts';
import {
  modelLifecycle,
  storedModelFacts,
  type ModelLifecycle,
} from '../model-cards/model-facts.ts';
import { agentDefinitions } from '../agents/acp/agents.ts';
import { fastOptionOf } from '../agents/acp/fast-option.ts';
import { catalogEntry } from '../providers/catalog.ts';
import { availabilityOf, selectable, selectableDefault } from '../model-access/access.ts';
import { loadAccess } from '../model-access/store.ts';
import { accessView, replacementFor } from '../model-access/view.ts';
import { firstReportedEffort, reportedEfforts, resolveEffort } from '../providers/efforts.ts';
import type { Queryable } from './db.ts';
import { assertModeOffered, InvalidDefaultError } from './setup.ts';
export { saveCapabilities, type CapabilitySnapshot } from './capability-snapshot.ts';
import {
  chosenCustomAgent,
  customAgentDefaults,
  customAgentSettings,
  type AgentDefaultsMap,
} from './custom-agent-settings.ts';

interface ProviderChoices {
  model?: string;
  effort?: string;
  fast?: boolean;
  agentMode?: string;
  level?: InvolvementLevel;
  options?: ConfigValues;
}

type Overrides = Partial<Record<ProviderId, ProviderChoices>>;

interface SettingsRow {
  workspace_id: string;
  provider: ProviderId | null;
  acp_agent_id: string | null;
  overrides: Overrides;
  default_provider: ProviderId | null;
  default_acp_agent_id: string | null;
  default_level: InvolvementLevel | null;
}

interface ConnectionDefaults {
  provider: ProviderId;
  model: string | null;
  effort: string | null;
  agentMode: string | null;
  modes: AgentModeOption[];
  options: ConfigOptionInfo[];
  lifecycleOf: (model: string | null) => ModelLifecycle | undefined;
}

const NO_CUSTOM_AGENTS: AgentDefaultsMap = new Map();

const NO_CHAT_SETTINGS: ChatSettings = {
  provider: null,
  model: null,
  effort: null,
  permission: null,
  agentMode: null,
  level: null,
  options: {},
};

export class ConversationMissingError extends Error {}

type AgentIds = Pick<SettingsRow, 'acp_agent_id' | 'default_acp_agent_id'>;
const NO_AGENT_IDS: AgentIds = { acp_agent_id: null, default_acp_agent_id: null };

async function settingsRow(db: Queryable, conversationId: string): Promise<SettingsRow> {
  const { rows } = await db.query<Omit<SettingsRow, keyof AgentIds>>(
    `SELECT c.workspace_id, c.provider, c.overrides, p.default_provider, p.default_level
     FROM conversations c LEFT JOIN profiles p ON p.workspace_id = c.workspace_id
     WHERE c.id = $1`,
    [conversationId],
  );
  const row = rows[0];
  if (!row) throw new ConversationMissingError(conversationId);
  return { ...row, ...(usesAgent(row) ? await agentIds(db, conversationId) : NO_AGENT_IDS) };
}

function usesAgent(row: Pick<SettingsRow, 'provider' | 'default_provider'>): boolean {
  return row.provider === 'acp' || row.default_provider === 'acp';
}

async function agentsFor(
  db: Queryable,
  workspaceId: string,
  needed: boolean,
): Promise<AgentDefaultsMap> {
  return needed ? customAgentDefaults(db, workspaceId) : NO_CUSTOM_AGENTS;
}

async function agentIds(db: Queryable, conversationId: string): Promise<AgentIds> {
  const { rows } = await db.query<AgentIds>(
    `SELECT c.acp_agent_id, p.default_acp_agent_id
     FROM conversations c LEFT JOIN profiles p ON p.workspace_id = c.workspace_id
     WHERE c.id = $1`,
    [conversationId],
  );
  return rows[0] ?? NO_AGENT_IDS;
}

async function connectionDefaults(
  db: Queryable,
  workspaceId: string,
): Promise<Map<ProviderId, ConnectionDefaults>> {
  const { rows } = await db.query<
    Omit<ConnectionDefaults, 'modes' | 'options' | 'lifecycleOf'> & {
      reported: CapabilityOption[] | null;
      modes: AgentModeOption[] | null;
      options: ConfigOptionInfo[] | null;
      listed: CapabilityOption[] | null;
      facts: unknown;
      agentDefault: string | null;
    }
  >(
    `SELECT pc.provider, pc.model, pc.effort, pc.agent_mode AS "agentMode",
       cap.efforts AS reported, cap.modes, cap.config_options AS options,
       cap.models AS listed, to_jsonb(cap)->'model_facts' AS facts,
       cap.default_model AS "agentDefault"
     FROM provider_connections pc
     LEFT JOIN provider_capabilities cap
       ON cap.workspace_id = pc.workspace_id AND cap.provider = pc.provider
     WHERE pc.workspace_id = $1 AND pc.disconnected_at IS NULL ORDER BY pc.provider`,
    [workspaceId],
  );
  return new Map(
    rows.map(({ reported, modes, options, listed, facts, agentDefault, ...row }) => {
      const offered = reportedEfforts(row.provider, reported).map((option) => option.id);
      return [
        row.provider,
        {
          ...row,
          model: usableDefault(row.provider, row.model),
          effort: firstReportedEffort([row.effort], offered),
          modes: modes ?? [],
          options: options ?? [],
          lifecycleOf: lifecycles(row.provider, listed ?? [], facts, agentDefault),
        },
      ];
    }),
  );
}

function lifecycles(
  provider: ProviderId,
  listed: readonly CapabilityOption[],
  storedFacts: unknown,
  agentDefault: string | null,
): ConnectionDefaults['lifecycleOf'] {
  const facts = storedModelFacts(storedFacts);
  const of = (model: { id: string; label?: string }) =>
    modelLifecycle(model, provider, facts[model.id]);
  return (model) => {
    const id =
      model ??
      effectiveDefaultModel(
        provider,
        listed.map((option) => ({ ...option, ...of(option) })),
        agentDefault,
      );
    return id === null ? undefined : of(listed.find((option) => option.id === id) ?? { id });
  };
}

function effectiveSettings(
  row: Omit<SettingsRow, 'workspace_id'>,
  connections: ReadonlyMap<ProviderId, ConnectionDefaults>,
  agents: AgentDefaultsMap,
): ChatSettings {
  const agentId = chosenCustomAgent(row, agents, (id) => connections.has(id));
  if (agentId) {
    const chosen = row.overrides.acp ?? {};
    return customAgentSettings(agentId, agents.get(agentId)!, chosen, row.default_level);
  }
  const pick = (id: ProviderId | null) => (id && connections.has(id) ? id : null);
  const firstGated = [...connections.keys()].find(isGatedProvider) ?? null;
  const provider = pick(row.provider) ?? pick(row.default_provider) ?? firstGated;
  if (!provider) return NO_CHAT_SETTINGS;
  const connection = connections.get(provider)!;
  const chosen = row.overrides[provider] ?? {};
  const agentMode = chosen.agentMode ?? connection.agentMode ?? defaultModeFor(provider);
  const model = chosen.model ?? connection.model;
  const fastOption = fastOptionOf(provider);
  const saved = chosen.options ?? {};
  const options = Object.fromEntries(Object.entries(saved).filter(([id]) => id !== fastOption));
  const fast = chosen.fast ?? (fastOption !== null && saved[fastOption] === true);
  const savedEffort = chosen.effort ?? connection.effort;
  const effort = resolveEffort({
    chosen: chosen.effort,
    connection: connection.effort,
    model: connection.lifecycleOf(model),
  });
  return {
    provider,
    model,
    effort,
    ...(savedEffort === effort ? {} : { savedEffort }),
    ...(fast ? { fast } : {}),
    permission: permissionFor(provider, agentMode, connection.modes),
    agentMode,
    level: chosen.level ?? row.default_level ?? DEFAULT_INVOLVEMENT_LEVEL,
    options,
  };
}

export async function resolveChatSettings(
  db: Queryable,
  conversationId: string,
): Promise<ChatSettings> {
  const row = await settingsRow(db, conversationId);
  return effectiveSettings(
    row,
    await connectionDefaults(db, row.workspace_id),
    await agentsFor(db, row.workspace_id, usesAgent(row)),
  );
}

export async function gatedChatSettings(
  db: Queryable,
  conversationId: string,
): Promise<ChatSettings> {
  const row = await settingsRow(db, conversationId);
  return effectiveSettings(row, await connectionDefaults(db, row.workspace_id), NO_CUSTOM_AGENTS);
}

async function draftRow(
  db: Queryable,
  workspaceId: string,
): Promise<Omit<SettingsRow, 'workspace_id'>> {
  const { rows } = await db.query<Pick<SettingsRow, 'default_provider' | 'default_level'>>(
    `SELECT default_provider, default_level FROM profiles WHERE workspace_id = $1`,
    [workspaceId],
  );
  const defaultProvider = rows[0]?.default_provider ?? null;
  return {
    provider: null,
    acp_agent_id: null,
    overrides: {},
    default_provider: defaultProvider,
    default_acp_agent_id: defaultProvider === 'acp' ? await defaultAgentId(db, workspaceId) : null,
    default_level: rows[0]?.default_level ?? null,
  };
}

async function defaultAgentId(db: Queryable, workspaceId: string): Promise<string | null> {
  const { rows } = await db.query<Pick<SettingsRow, 'default_acp_agent_id'>>(
    'SELECT default_acp_agent_id FROM profiles WHERE workspace_id = $1',
    [workspaceId],
  );
  return rows[0]?.default_acp_agent_id ?? null;
}

export async function draftChatSettings(db: Queryable, workspaceId: string): Promise<ChatSettings> {
  const row = await draftRow(db, workspaceId);
  return effectiveSettings(
    row,
    await connectionDefaults(db, workspaceId),
    await agentsFor(db, workspaceId, usesAgent(row)),
  );
}

export async function gatedDraftSettings(
  db: Queryable,
  workspaceId: string,
): Promise<ChatSettings> {
  return effectiveSettings(
    await draftRow(db, workspaceId),
    await connectionDefaults(db, workspaceId),
    NO_CUSTOM_AGENTS,
  );
}

export async function copyChatAgent(db: Queryable, fromId: string, toId: string): Promise<void> {
  const from = await resolveChatSettings(db, fromId);
  if (!from.provider) return;
  const choices: ProviderChoices = {
    ...(from.model ? { model: from.model } : {}),
    ...(from.effort ? { effort: from.effort } : {}),
    ...(from.fast ? { fast: true } : {}),
    ...(from.agentMode ? { agentMode: from.agentMode } : {}),
  };
  await db.query(
    `UPDATE conversations SET provider = $2, overrides = $3, acp_agent_id = $4 WHERE id = $1`,
    [toId, from.provider, JSON.stringify({ [from.provider]: choices }), from.acpAgentId ?? null],
  );
}

function withoutSavedFast(provider: ProviderId, choices: ProviderChoices): ProviderChoices {
  const fastOption = fastOptionOf(provider);
  const kept: ProviderChoices = { ...choices };
  delete kept.fast;
  const options = Object.entries(choices.options ?? {}).filter(([id]) => id !== fastOption);
  if (options.length > 0) kept.options = Object.fromEntries(options);
  else delete kept.options;
  return kept;
}

export async function clearChatAgent(db: Queryable, conversationId: string): Promise<void> {
  const row = await settingsRow(db, conversationId);
  const overrides: Overrides = {};
  for (const [provider, choices] of Object.entries(row.overrides) as [
    ProviderId,
    ProviderChoices,
  ][]) {
    const kept = withoutSavedFast(provider, choices);
    delete kept.model;
    delete kept.effort;
    delete kept.agentMode;
    if (Object.keys(kept).length > 0) overrides[provider] = kept;
  }
  await db.query(
    `UPDATE conversations SET provider = NULL, acp_agent_id = NULL, overrides = $2 WHERE id = $1`,
    [conversationId, JSON.stringify(overrides)],
  );
}

export async function updateChatSettings(
  db: Queryable,
  conversationId: string,
  update: UpdateChatSettingsRequest,
): Promise<ChatSettings> {
  const row = await settingsRow(db, conversationId);
  const connections = await connectionDefaults(db, row.workspace_id);
  const agents = await agentsFor(db, row.workspace_id, usesAgent(row) || update.provider === 'acp');
  const current = effectiveSettings(row, connections, agents);
  const provider = update.provider ?? current.provider;
  const acpAgentId = provider === 'acp' ? (update.acpAgentId ?? current.acpAgentId ?? null) : null;
  if (provider === 'acp') {
    if (!acpAgentId || !agents.has(acpAgentId)) {
      throw new InvalidDefaultError('Pick a custom agent before using it in a chat.');
    }
  } else if (!provider || !connections.has(provider)) {
    throw new InvalidDefaultError('Connect this provider before using it in a chat.');
  } else {
    const connection = connections.get(provider)!;
    if (update.agentMode) assertModeOffered(provider, update.agentMode, connection.modes);
    if (update.options) assertOptionsOffered(provider, update.options, connection.options);
  }
  const otherAgent = provider === 'acp' && acpAgentId !== row.acp_agent_id;
  const saved = otherAgent ? {} : (row.overrides[provider] ?? {});
  const choices: ProviderChoices =
    update.fast === undefined
      ? { ...saved }
      : { ...withoutSavedFast(provider, saved), fast: update.fast };
  for (const key of ['model', 'effort', 'agentMode'] as const) {
    const value = update[key];
    if (value === undefined) continue;
    if (value === null) delete choices[key];
    else choices[key] = value;
  }
  if (update.level === null) delete choices.level;
  else if (update.level !== undefined) choices.level = update.level;
  if (update.options) choices.options = { ...choices.options, ...update.options };
  const overrides: Overrides = { ...row.overrides, [provider]: choices };
  await db.query(
    `UPDATE conversations SET provider = $2, overrides = $3, acp_agent_id = $4 WHERE id = $1`,
    [conversationId, provider, JSON.stringify(overrides), acpAgentId],
  );
  return effectiveSettings(
    { ...row, provider, acp_agent_id: acpAgentId, overrides },
    connections,
    agents,
  );
}

function assertOptionsOffered(
  provider: ProviderId,
  values: ConfigValues,
  options: readonly ConfigOptionInfo[],
): void {
  for (const [id, value] of Object.entries(values)) {
    const option = options.find((candidate) => candidate.id === id);
    const fits =
      option?.type === 'boolean'
        ? typeof value === 'boolean'
        : option?.type === 'select' && option.choices.some((choice) => choice.id === value);
    if (!fits) {
      throw new InvalidDefaultError(`${catalogEntry(provider).name} doesn't offer that option.`);
    }
  }
}

function savedDefault(
  provider: ProviderId,
  models: readonly CapabilityOption[],
  saved: string | null,
): string | null {
  const listed = saved === null ? undefined : models.find((model) => model.id === saved);
  return listed && retirementOf(listed, provider) !== null ? null : usableDefault(provider, saved);
}

export async function getCapabilities(
  db: Queryable,
  workspaceId: string,
  provider: ProviderId,
): Promise<ProviderCapabilities | null> {
  if (!isGatedProvider(provider)) return null;
  const { rows } = await db.query<{
    connection_model: string | null;
    models: CapabilityOption[];
    efforts: CapabilityOption[];
    default_model: string | null;
    modes: AgentModeOption[];
    default_mode: string | null;
    config_options: ConfigOptionInfo[];
    model_facts: unknown;
    captured_at: Date;
  }>(
    `SELECT cap.models, cap.efforts, cap.default_model, cap.modes, cap.default_mode,
       cap.config_options, cap.model_facts, cap.captured_at,
       (SELECT pc.model FROM provider_connections pc
        WHERE pc.workspace_id = cap.workspace_id AND pc.provider = cap.provider
          AND pc.disconnected_at IS NULL) AS connection_model
     FROM provider_capabilities cap WHERE cap.workspace_id = $1 AND cap.provider = $2`,
    [workspaceId, provider],
  );
  const row = rows[0];
  if (!row) return null;
  const access = await loadAccess(db, workspaceId, provider);
  const facts = storedModelFacts(row.model_facts);
  const models = row.models.map((model) => ({
    ...model,
    ...modelLifecycle(model, provider, facts[model.id]),
  }));
  const offered = selectable(models, access);
  const adapterDefault = selectableDefault(models, offered, row.default_model);
  const defaultModel = effectiveDefaultModel(provider, offered, adapterDefault);
  return {
    provider,
    models: models.map((model) => {
      const availability = availabilityOf(access, model.id);
      const cardIds = cardFor({ id: model.id }, provider)?.match.ids;
      return {
        ...model,
        ...(cardIds ? { cardIds } : {}),
        availability,
        ...(availability === 'unusable'
          ? { switchTo: replacementFor(provider, access, models, model) }
          : {}),
      };
    }),
    efforts: row.efforts,
    defaultModel,
    access: accessView({
      provider,
      providerName: catalogEntry(provider).name,
      access,
      models,
      defaultModel: savedDefault(provider, models, row.connection_model) ?? defaultModel,
    }),
    agentDefaultModel: row.default_model,
    runsUnlistedModels: agentDefinitions[provider].resolvesModelNames === true,
    modes: row.modes,
    defaultMode: defaultModeFor(provider) ?? row.default_mode,
    options: row.config_options.filter((option) => option.id !== fastOptionOf(provider)),
    capturedAt: row.captured_at.toISOString(),
  };
}
