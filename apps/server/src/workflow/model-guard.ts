import {
  AGENT_DEFAULT_MODEL,
  MODEL_SWITCH_ACTIVITY,
  modelSwitchSchema,
  providerIdSchema,
  signInName,
  unavailableText,
  type CapabilityOption,
  type ModelRef,
  type ModelSwitch,
  type ProviderId,
} from '@spark-outpost/contracts';
import { bareId, cardFor } from '../model-cards/cards.ts';
import {
  availabilityOf,
  emptyAccess,
  withRejected,
  type RejectedModel,
  type StoredAccess,
} from '../model-access/access.ts';
import { everydayFallbacks, namedModel } from '../model-access/everyday.ts';
import { loadAccess, markModelsRejected } from '../model-access/store.ts';
import { replacementFor } from '../model-access/view.ts';
import type { Queryable } from '../persistence/db.ts';
import { catalogEntry } from '../providers/catalog.ts';
import {
  ModelRejectedError,
  ProviderError,
  type AgentSettings,
  type Provider,
  type ProviderOutput,
  type ProviderTurn,
} from '../providers/provider.ts';
import { runEvents } from './run-events.ts';
import type { RunEvent } from '@spark-outpost/contracts';

interface KnownModels {
  provider: ProviderId;
  access: StoredAccess;
  models: CapabilityOption[];
}

async function knownModels(
  db: Queryable,
  workspaceId: string,
  providerName: string,
  refused: readonly RejectedModel[] = [],
): Promise<KnownModels | null> {
  const provider = providerIdSchema.safeParse(providerName);
  if (!provider.success) return null;
  const { rows } = await db.query<{ models: CapabilityOption[] }>(
    'SELECT models FROM provider_capabilities WHERE workspace_id = $1 AND provider = $2',
    [workspaceId, provider.data],
  );
  const stored = await loadAccess(db, workspaceId, provider.data);
  const access = withRejected(stored ?? emptyAccess('cli'), refused);
  const listed = rows[0]?.models ?? [];
  const models = [...listed, ...everydayFallbacks(provider.data, access, listed)].map((option) => ({
    ...option,
    label: namedModel(provider.data, listed, option.id, option.label).label,
  }));
  return { provider: provider.data, access, models };
}

function refOf(known: KnownModels, id: string, label: string | null = null): ModelRef {
  return namedModel(known.provider, known.models, id, label);
}

function variantOf(id: string): string {
  return id.slice(bareId(id).length);
}

function refusedTogether(known: KnownModels, from: ModelRef, asked: string | null): ModelRef[] {
  const card = cardFor(from, known.provider);
  const sameCard = (model: ModelRef) =>
    card !== null && cardFor(model, known.provider)?.id === card.id;
  const sameModel = known.models.filter(
    (model) =>
      model.id !== from.id &&
      sameCard(model) &&
      (model.id === AGENT_DEFAULT_MODEL ||
        variantOf(from.id) === '' ||
        variantOf(model.id) === variantOf(from.id)),
  );
  const group = [from, ...sameModel];
  if (asked === null || group.some((model) => model.id === asked)) return group;
  const request = refOf(known, asked);
  const askedInVain = availabilityOf(known.access, from.id) === 'unusable';
  return askedInVain || sameCard(request) ? [...group, request] : group;
}

function switchFrom(known: KnownModels, from: ModelRef, learned: boolean): ModelSwitch {
  return {
    provider: known.provider,
    signIn: signInName(
      known.provider,
      catalogEntry(known.provider).name,
      known.access?.account ?? null,
    ),
    from,
    to: replacementFor(known.provider, known.access, known.models, from),
    learned,
  };
}

export interface GuardedSettings {
  settings: AgentSettings;
  change: ModelSwitch | null;
}

export async function usableSettings(
  db: Queryable,
  workspaceId: string,
  provider: string,
  settings: AgentSettings,
): Promise<GuardedSettings> {
  const known = settings.model === null ? null : await knownModels(db, workspaceId, provider);
  if (!known || settings.model === null) return { settings, change: null };
  if (availabilityOf(known.access, settings.model) !== 'unusable')
    return { settings, change: null };
  const change = switchFrom(known, refOf(known, settings.model, settings.modelLabel), false);
  return { settings: withModel(settings, change.to), change };
}

function withModel(settings: AgentSettings, model: ModelRef | null): AgentSettings {
  return model ? { ...settings, model: model.id, modelLabel: model.label } : settings;
}

export async function settingsAfterSwitch(
  db: Queryable,
  runId: string,
  settings: AgentSettings,
): Promise<AgentSettings> {
  const { rows } = await db.query<{ model_switch: unknown }>(
    'SELECT model_switch FROM runs WHERE id = $1',
    [runId],
  );
  const change = modelSwitchSchema.safeParse(rows[0]?.model_switch);
  return change.success ? withModel(settings, change.data.to) : settings;
}

type AppendEvent = (event: RunEvent) => Promise<unknown>;

export function switchNote(change: ModelSwitch): string {
  const cannot = `${change.from.label} isn't usable with your ${change.signIn}`;
  return change.to ? `${cannot}; using ${change.to.label}` : `${cannot}; nothing else to switch to`;
}

export async function saveModelSwitch(
  db: Queryable,
  runId: string,
  change: ModelSwitch,
): Promise<void> {
  await db.query('UPDATE runs SET model_switch = $2 WHERE id = $1', [
    runId,
    JSON.stringify(change),
  ]);
}

export function modelSwitchEvents(change: ModelSwitch): RunEvent[] {
  const note = switchNote(change);
  return [
    runEvents.stepStarted(note),
    runEvents.stepFinished(note),
    runEvents.activity(MODEL_SWITCH_ACTIVITY, MODEL_SWITCH_ACTIVITY, { ...change }),
  ];
}

async function recordModelSwitch(
  db: Queryable,
  runId: string,
  append: AppendEvent,
  change: ModelSwitch,
): Promise<void> {
  await saveModelSwitch(db, runId, change);
  for (const event of modelSwitchEvents(change)) await append(event);
}

export function errorDetails(error: unknown): string | null {
  if (!(error instanceof ProviderError) || !error.details) return null;
  if (error.message.includes(error.details)) return null;
  return error.details;
}

export async function saveErrorDetails(
  db: Queryable,
  runId: string,
  details: string,
): Promise<void> {
  await db.query('UPDATE runs SET error_details = $2 WHERE id = $1', [runId, details]);
}

function startsWork(output: ProviderOutput): boolean {
  if (output.kind === 'step_started') return output.tool === true;
  return (
    output.kind === 'text_delta' ||
    output.kind === 'file_focus' ||
    output.kind === 'plan_proposed' ||
    output.kind === 'rail_flag'
  );
}

export function unusableMessage(change: ModelSwitch, worked: boolean): string {
  const cannot = unavailableText(change.signIn, change.from.label);
  const why = worked
    ? ' This turn had already started work, so Spark did not run it again on another model.'
    : '';
  return `${cannot}${why} Pick another model in Settings > AI providers > Models, then send the message again.`;
}

export interface ModelGuard {
  db: Queryable;
  workspaceId: string;
  provider: string;
  runId: string;
  append: AppendEvent;
}

async function learn(
  guard: ModelGuard,
  error: ModelRejectedError,
  ranOn: string | null,
  asked: string | null,
): Promise<ModelSwitch | null> {
  const known = await knownModels(guard.db, guard.workspaceId, guard.provider);
  if (!known) return null;
  const named = known.models.some((model) => model.id === error.model) ? error.model : null;
  const rejected = named ?? ranOn ?? error.model;
  if (!rejected) return null;
  const from = refOf(known, rejected);
  const at = new Date().toISOString();
  const refused = refusedTogether(known, from, asked).map(({ id, label }) => ({ id, label, at }));
  await markModelsRejected(guard.db, guard.workspaceId, known.provider, guard.runId, refused);
  const learned = await knownModels(guard.db, guard.workspaceId, guard.provider, refused);
  return switchFrom(learned ?? known, from, true);
}

export async function* guardedRun(
  guard: ModelGuard,
  provider: Provider,
  turn: ProviderTurn,
): AsyncGenerator<ProviderOutput> {
  let settings = turn.settings;
  let retried = false;
  for (;;) {
    let worked = false;
    let ranOn = settings.model;
    try {
      for await (const output of provider.run({ ...turn, settings })) {
        worked ||= startsWork(output);
        if (output.kind === 'session_settings' && output.model) ranOn = output.model;
        yield output;
      }
      return;
    } catch (error) {
      if (!(error instanceof ModelRejectedError) || turn.signal.aborted) throw error;
      const change = await learn(guard, error, ranOn, settings.model);
      if (!change) throw error;
      if (retried || worked || !change.to) {
        await recordModelSwitch(guard.db, guard.runId, guard.append, { ...change, to: null });
        throw new ProviderError(unusableMessage(change, worked), error.details);
      }
      retried = true;
      await recordModelSwitch(guard.db, guard.runId, guard.append, change);
      settings = withModel(settings, change.to);
    }
  }
}
