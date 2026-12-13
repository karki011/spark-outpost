import { AGENT_DEFAULT_MODEL, type ChatAgentModel } from '@spark-outpost/contracts';
import { resolveChatSettingsOf } from './chat-settings.ts';
import type { Queryable } from './db.ts';

export interface RanModel {
  provider: string;
  acpAgentId: string | null;
  chatAgentId: string | null;
  model: string;
}

interface ChosenAgent {
  provider: string | null;
  model: string | null;
  acpAgentId?: string | null | undefined;
}

function onDefault(model: string | null): boolean {
  return model === null || model === AGENT_DEFAULT_MODEL;
}

export function ranModelOn(
  ran: readonly RanModel[] | undefined,
  chosen: ChosenAgent | undefined,
): string | null {
  if (!ran || !chosen || !onDefault(chosen.model)) return null;
  const agentId = chosen.acpAgentId ?? null;
  const same = ran.find((run) => run.provider === chosen.provider && run.acpAgentId === agentId);
  return same?.model ?? null;
}

export async function lastRanModels(
  db: Queryable,
  ids: readonly string[],
): Promise<Map<string, RanModel[]>> {
  const { rows } = await db.query<{ id: string } & RanModel>(
    `SELECT DISTINCT ON (r.conversation_id, r.provider, r.acp_agent_id)
       r.conversation_id AS id, r.provider, r.acp_agent_id AS "acpAgentId",
       c.acp_agent_id AS "chatAgentId", r.used_model AS model
     FROM runs r JOIN conversations c ON c.id = r.conversation_id
     WHERE r.conversation_id = ANY($1::uuid[]) AND r.parent_run_id IS NULL
       AND (r.model IS NULL OR r.model = $2)
       AND r.used_model IS NOT NULL AND r.used_model <> $2
     ORDER BY r.conversation_id, r.provider, r.acp_agent_id, r.created_at DESC`,
    [ids, AGENT_DEFAULT_MODEL],
  );
  const byChat = new Map<string, RanModel[]>();
  for (const { id, ...ran } of rows) byChat.set(id, [...(byChat.get(id) ?? []), ran]);
  return byChat;
}

export async function chatAgentsOf(
  db: Queryable,
  ids: readonly string[],
  ranModels?: Map<string, RanModel[]>,
): Promise<Map<string, ChatAgentModel>> {
  if (ids.length === 0) return new Map();
  const { rows } = await db.query<{ workspace_id: string }>(
    'SELECT DISTINCT workspace_id FROM conversations WHERE id = ANY($1::uuid[])',
    [ids],
  );
  const ran = ranModels ?? (await lastRanModels(db, ids));
  const byChat = new Map<string, ChatAgentModel>();
  for (const { workspace_id: workspaceId } of rows) {
    const settings = await resolveChatSettingsOf(db, workspaceId, ids);
    for (const [id, chosen] of settings) {
      byChat.set(id, {
        provider: chosen.provider,
        model: chosen.model,
        ranModel: ranModelOn(ran.get(id), chosen),
      });
    }
  }
  return byChat;
}
