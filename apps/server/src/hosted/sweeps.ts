import type { Db } from '../persistence/db.ts';
import { startCallbackSweep } from './agent-runs/callback-sweep.ts';
import type { SigningSecrets } from './agent-tokens/signing.ts';
import { startHostedSessionSweep } from './session-roles.ts';
import type { HostedSettings } from './settings.ts';

export function startHostedSweeps(
  db: Db,
  workspaceId: string,
  settings: HostedSettings,
  secrets: SigningSecrets,
): void {
  startCallbackSweep({ db, workspaceId, secrets });
  startHostedSessionSweep(db, workspaceId, settings);
}
