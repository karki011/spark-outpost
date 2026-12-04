import {
  HOSTED_PROVIDER_LABELS,
  hostedProviderIdSchema,
  type HostedAgentChoice,
  type HostedProviderId,
  type HostedProviderStatus,
} from '@spark-outpost/contracts';
import { ZAI_MODELS } from '../agents/acp/zai.ts';
import { withTransaction, type Db, type DbClient } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import type { SecretId, SecretStore } from '../setup/secrets.ts';
import { HOSTED_KEY_ID_SECRETS, HOSTED_PROVIDER_SECRETS } from './claude-account.ts';
import type { RunActor } from './run-access.ts';

export const HOSTED_PROVIDERS = hostedProviderIdSchema.options;
export const DEFAULT_MODEL = 'default';

const MODELS: Readonly<Record<HostedProviderId, HostedAgentChoice['models']>> = {
  claude: [
    { id: DEFAULT_MODEL, label: 'Default' },
    { id: 'opus', label: 'Opus' },
    { id: 'sonnet', label: 'Sonnet' },
    { id: 'haiku', label: 'Haiku' },
  ],
  zai: ZAI_MODELS.map((model) => ({ id: model.slot, label: model.label })),
};

export function agentChoice(provider: HostedProviderId): HostedAgentChoice {
  const models = MODELS[provider];
  return {
    id: provider,
    name: HOSTED_PROVIDER_LABELS[provider],
    models,
    defaultModel: models[0]!.id,
  };
}

export function pinnedModel(provider: HostedProviderId, model: string | undefined): string | null {
  const chosen = model ?? agentChoice(provider).defaultModel;
  return chosen === DEFAULT_MODEL ? null : chosen;
}

export function offersModel(provider: HostedProviderId, model: string | undefined): boolean {
  return model === undefined || MODELS[provider].some((entry) => entry.id === model);
}

export async function hasKey(
  secrets: Pick<SecretStore, 'get'>,
  provider: HostedProviderId,
): Promise<boolean> {
  const key = await secrets.get(HOSTED_PROVIDER_SECRETS[provider]).catch(() => null);
  return Boolean(key);
}

export async function keyedProviders(
  secrets: Pick<SecretStore, 'get'>,
): Promise<HostedProviderId[]> {
  const keyed: HostedProviderId[] = [];
  for (const provider of HOSTED_PROVIDERS) {
    if (await hasKey(secrets, provider)) keyed.push(provider);
  }
  return keyed;
}

export async function providerStatuses(
  db: Db,
  workspaceId: string,
  secrets: Pick<SecretStore, 'get'>,
): Promise<HostedProviderStatus[]> {
  const { rows } = await db.query<{
    provider: string;
    key_id: string;
    set_by_name: string | null;
    set_at: Date;
  }>(
    `SELECT provider, key_id, set_by_name, set_at FROM hosted_provider_keys
     WHERE workspace_id = $1`,
    [workspaceId],
  );
  const statuses: HostedProviderStatus[] = [];
  for (const provider of HOSTED_PROVIDERS) {
    const keySet = await hasKey(secrets, provider);
    const keyId = keySet
      ? await secrets.get(HOSTED_KEY_ID_SECRETS[provider]).catch(() => null)
      : null;
    const row = rows.find((entry) => entry.provider === provider && entry.key_id === keyId);
    statuses.push({
      id: provider,
      name: HOSTED_PROVIDER_LABELS[provider],
      keySet,
      setBy: row?.set_by_name ?? null,
      setAt: row?.set_at.toISOString() ?? null,
    });
  }
  return statuses;
}

function nameOf(actor: RunActor): string | null {
  if (actor.kind === 'local') return null;
  return actor.user.name ?? actor.user.email;
}

async function audit(
  client: DbClient,
  workspaceId: string,
  actor: RunActor,
  action: 'provider_key_set' | 'provider_key_removed',
  provider: HostedProviderId,
): Promise<void> {
  const hosted = actor.kind === 'hosted' ? actor.user : null;
  await client.query(
    `INSERT INTO hosted_audit (id, workspace_id, user_id, email, role, action, detail)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      newId(),
      workspaceId,
      hosted?.id ?? null,
      hosted?.email ?? null,
      hosted?.role ?? 'local',
      action,
      JSON.stringify({ provider }),
    ],
  );
}

type KeySecrets = Pick<SecretStore, 'get' | 'set' | 'delete'>;

interface StoredKey {
  key: string | null;
  keyId: string | null;
}

async function storedKey(secrets: KeySecrets, provider: HostedProviderId): Promise<StoredKey> {
  return {
    key: await secrets.get(HOSTED_PROVIDER_SECRETS[provider]),
    keyId: await secrets.get(HOSTED_KEY_ID_SECRETS[provider]),
  };
}

async function writeSecret(secrets: KeySecrets, id: SecretId, value: string | null) {
  if (value === null) await secrets.delete(id);
  else await secrets.set(id, value);
}

async function storeKey(secrets: KeySecrets, provider: HostedProviderId, stored: StoredKey) {
  await writeSecret(secrets, HOSTED_PROVIDER_SECRETS[provider], stored.key);
  await writeSecret(secrets, HOSTED_KEY_ID_SECRETS[provider], stored.keyId);
}

const changing = new Map<HostedProviderId, Promise<unknown>>();

function oneAtATime<T>(provider: HostedProviderId, task: () => Promise<T>): Promise<T> {
  const next = (changing.get(provider) ?? Promise.resolve()).then(task, task);
  changing.set(
    provider,
    next.catch(() => undefined),
  );
  return next;
}

function changeKey(
  db: Db,
  secrets: KeySecrets,
  provider: HostedProviderId,
  next: StoredKey,
  record: (client: DbClient) => Promise<void>,
): Promise<void> {
  return oneAtATime(provider, () => changeKeyNow(db, secrets, provider, next, record));
}

async function changeKeyNow(
  db: Db,
  secrets: KeySecrets,
  provider: HostedProviderId,
  next: StoredKey,
  record: (client: DbClient) => Promise<void>,
): Promise<void> {
  const previous = await storedKey(secrets, provider);
  try {
    await withTransaction(db, async (client) => {
      await record(client);
      await storeKey(secrets, provider, next);
    });
  } catch (error) {
    await storeKey(secrets, provider, previous).catch(() => {
      console.error('Could not put back the earlier provider key for', provider);
    });
    throw error;
  }
}

export async function setProviderKey(
  db: Db,
  workspaceId: string,
  secrets: KeySecrets,
  actor: RunActor,
  provider: HostedProviderId,
  key: string,
): Promise<void> {
  const keyId = newId();
  await changeKey(db, secrets, provider, { key, keyId }, async (client) => {
    await client.query(
      `INSERT INTO hosted_provider_keys
         (workspace_id, provider, key_id, set_by, set_by_name, set_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (workspace_id, provider) DO UPDATE
         SET key_id = EXCLUDED.key_id, set_by = EXCLUDED.set_by,
             set_by_name = EXCLUDED.set_by_name, set_at = now()`,
      [workspaceId, provider, keyId, actor.kind === 'hosted' ? actor.user.id : null, nameOf(actor)],
    );
    await audit(client, workspaceId, actor, 'provider_key_set', provider);
  });
}

export async function removeProviderKey(
  db: Db,
  workspaceId: string,
  secrets: KeySecrets,
  actor: RunActor,
  provider: HostedProviderId,
): Promise<void> {
  await changeKey(db, secrets, provider, { key: null, keyId: newId() }, async (client) => {
    await client.query(
      `DELETE FROM hosted_provider_keys WHERE workspace_id = $1 AND provider = $2`,
      [workspaceId, provider],
    );
    await audit(client, workspaceId, actor, 'provider_key_removed', provider);
  });
}

export async function pruneHostedAudit(db: Db, retentionDays: number): Promise<void> {
  await db.query(`DELETE FROM hosted_audit WHERE created_at < now() - make_interval(days => $1)`, [
    retentionDays,
  ]);
}
