import { isGatedProvider, type GatedProviderId } from '@spark-outpost/contracts';
import { gatedDraftSettings } from './chat-settings.ts';
import type { Db } from './db.ts';
import { getSetupState } from './setup.ts';

export async function hiddenRunProvider(
  db: Db,
  workspaceId: string,
): Promise<GatedProviderId | null> {
  const chosen = (await getSetupState(db, workspaceId)).profile.defaultProvider;
  if (chosen === null || isGatedProvider(chosen)) return chosen;
  const { provider } = await gatedDraftSettings(db, workspaceId);
  return isGatedProvider(provider) ? provider : null;
}
