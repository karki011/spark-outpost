import type { McpOAuthClientRequest, SaveUserMcpRequest } from '@spark-outpost/contracts';
import { BadRequestError } from '../api/validation.ts';
import type { Db, Queryable } from '../persistence/db.ts';
import type { SecretStore } from '../setup/secrets.ts';
import { forgetSignIn } from './oauth-store.ts';
import {
  deleteMcpSecrets,
  readMcpSecrets,
  secretNames,
  writeMcpSecrets,
  type McpSecretValues,
} from './secrets.ts';
import {
  storedUserConfig,
  updateUserMcp,
  upsertUserMcp,
  userFingerprint,
  deleteUserMcp,
  type UserMcpRow,
} from './store.ts';

export interface SaveDeps {
  db: Db;
  workspaceId: string;
  secrets: SecretStore;
  cancelSignIn?: (serverId: string) => void;
}

function nextSecrets(body: SaveUserMcpRequest, current: McpSecretValues): McpSecretValues {
  const merge = (given: Record<string, string>, stored: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(given).flatMap(([name, value]) => {
        const kept = value === '' ? stored[name] : value;
        return kept === undefined ? [] : [[name, kept]];
      }),
    );
  const secret = clientSecret(body, current);
  return {
    env: merge(body.env, current.env),
    headers: merge(body.headers, current.headers),
    ...(secret ? { oauthClientSecret: secret } : {}),
  };
}

function clientSecret(body: SaveUserMcpRequest, current: McpSecretValues): string | undefined {
  if (!body.oauthClient) return undefined;
  return body.oauthClient.clientSecret || current.oauthClientSecret;
}

export function askedClient(
  body: SaveUserMcpRequest,
  existing: UserMcpRow | null,
): McpOAuthClientRequest | null {
  if (body.oauthClient !== undefined) return body.oauthClient;
  const kept = existing?.config.oauthClient;
  return kept
    ? { clientId: kept.clientId, clientSecret: '', callbackPort: kept.callbackPort }
    : null;
}

function signInStale(existing: UserMcpRow, body: SaveUserMcpRequest): boolean {
  const stdio = body.transport === 'stdio';
  const before = existing.config.oauthClient;
  const after = stdio ? null : askedClient(body, existing);
  return (
    (stdio ? null : body.url) !== existing.config.url ||
    before?.clientId !== after?.clientId ||
    (before?.callbackPort ?? null) !== (after?.callbackPort ?? null) ||
    Boolean(after?.clientSecret)
  );
}

async function nameTaken(db: Queryable, workspaceId: string, name: string, id: string | null) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM mcp_servers
      WHERE workspace_id = $1 AND source = 'user' AND name = $2 AND id IS DISTINCT FROM $3`,
    [workspaceId, name, id],
  );
  return (rowCount ?? 0) > 0;
}

export async function saveManualServer(
  { db, workspaceId, secrets, cancelSignIn }: SaveDeps,
  existing: UserMcpRow | null,
  body: SaveUserMcpRequest,
): Promise<string> {
  if (await nameTaken(db, workspaceId, body.name, existing?.id ?? null)) {
    throw new BadRequestError(`You already have an MCP server named ${body.name}.`);
  }
  const stdio = body.transport === 'stdio';
  const server = {
    name: body.name,
    transport: body.transport,
    command: stdio ? body.command : null,
    args: stdio ? body.args : [],
    url: stdio ? null : body.url,
    env: stdio ? body.env : {},
    headers: stdio ? {} : body.headers,
  };
  const asked = stdio ? null : askedClient(body, existing);
  const sameClient = asked?.clientId === existing?.config.oauthClient?.clientId;
  const current = existing
    ? await readMcpSecrets(secrets, existing.id, { strict: true })
    : { env: {}, headers: {} };
  const values = nextSecrets(
    { ...body, env: server.env, headers: server.headers, oauthClient: asked },
    sameClient ? current : { env: current.env, headers: current.headers },
  );
  const oauthClient = asked && {
    clientId: asked.clientId,
    callbackPort: asked.callbackPort,
    secretSaved: Boolean(values.oauthClientSecret),
  };
  const saved = {
    name: server.name,
    transport: server.transport,
    config: storedUserConfig(server, secretNames(values), oauthClient),
    fingerprint: userFingerprint(server),
  };
  if (existing) {
    const update = async () => {
      await updateUserMcp(db, existing.id, saved);
      await writeMcpSecrets(secrets, existing.id, values);
    };
    if (signInStale(existing, body)) {
      cancelSignIn?.(existing.id);
      await forgetSignIn(db, secrets, existing.id, update);
    } else {
      await update();
    }
    return existing.id;
  }
  const id = await upsertUserMcp(db, workspaceId, { ...saved, source: 'user' });
  try {
    await writeMcpSecrets(secrets, id, values);
  } catch (error) {
    await deleteUserMcp(db, workspaceId, id);
    await deleteMcpSecrets(secrets, id);
    throw error;
  }
  return id;
}
