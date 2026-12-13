import { isGatedProvider, providerIdSchema, type ModelSwitch } from '@spark-outpost/contracts';
import { spawnName } from '../delegation-tiers/slots.ts';
import { cardFor, offeredPin } from '../model-cards/cards.ts';
import { getCapabilities } from '../persistence/chat-settings.ts';
import type { Queryable } from '../persistence/db.ts';
import { saveModelSwitch } from './model-guard.ts';

interface PinnedRun {
  provider: string;
  model: string | null;
  workspace_id: string;
  switched: boolean;
}

function sameModel(provider: string, pinned: string, ran: string): boolean {
  if (pinned === ran) return true;
  if (provider === 'claude' && spawnName(provider, pinned) !== null) return true;
  const card = cardFor({ id: pinned }, provider);
  return card !== null && cardFor({ id: ran }, provider)?.id === card.id;
}

export async function noteUnlistedModel(
  db: Queryable,
  runId: string,
  ran: string | null,
): Promise<void> {
  const { rows } = await db.query<PinnedRun>(
    `SELECT r.provider, r.model, c.workspace_id, r.model_switch IS NOT NULL AS switched
     FROM runs r JOIN conversations c ON c.id = r.conversation_id WHERE r.id = $1`,
    [runId],
  );
  const run = rows[0];
  if (!run?.model || !ran || run.switched) return;
  if (sameModel(run.provider, run.model, ran)) return;
  const provider = providerIdSchema.safeParse(run.provider);
  if (!provider.success || !isGatedProvider(provider.data)) return;
  const capabilities = await getCapabilities(db, run.workspace_id, provider.data);
  if (!capabilities?.models.length) return;
  if (offeredPin(run.provider, run.model, capabilities.models)) return;
  const label =
    capabilities.models.find((option) => option.id === ran)?.label ??
    cardFor({ id: ran }, run.provider)?.label ??
    ran;
  const change: ModelSwitch = {
    provider: run.provider,
    signIn: capabilities.access?.signIn ?? '',
    from: { id: run.model, label: run.model },
    to: { id: ran, label },
    learned: false,
    unlisted: true,
  };
  await saveModelSwitch(db, runId, change);
}
