import type { DbClient } from '../persistence/db.ts';
import { activeTurn } from '../persistence/queue-flow.ts';
import { stopUsageWait } from './stop-run.ts';

export async function turnToSteer(
  client: DbClient,
  conversationId: string,
  fromUser: boolean,
): Promise<string | null> {
  const running = await activeTurn(client, conversationId);
  if (running && fromUser && (await stopUsageWait(client, running))) return null;
  return running;
}
