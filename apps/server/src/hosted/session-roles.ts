import type { Db } from '../persistence/db.ts';
import { endUserAppTokens } from './app-sign-in-store.ts';
import { endUserAgentTokens } from './agent-tokens/store.ts';
import { roleForEmail } from './roles.ts';
import type { HostedSettings } from './settings.ts';
import { changeRole, endUserSessions, usersWithSessions, type HostedUser } from './store.ts';

type RoleSettings = Pick<HostedSettings, 'adminEmails' | 'allowedEmails'>;

export async function withCurrentRole(
  db: Db,
  user: HostedUser,
  settings: RoleSettings,
): Promise<HostedUser | null> {
  const role = roleForEmail(user.email, settings);
  if (!role) {
    await endUserSessions(db, user.id);
    await endUserAppTokens(db, user.id);
    await endUserAgentTokens(db, user.id);
    return null;
  }
  if (role !== user.role) await changeRole(db, user.id, role);
  return { ...user, role };
}

export async function sweepHostedSessions(
  db: Db,
  workspaceId: string,
  settings: RoleSettings,
): Promise<void> {
  for (const user of await usersWithSessions(db, workspaceId)) {
    await withCurrentRole(db, user, settings);
  }
}

export function startHostedSessionSweep(db: Db, workspaceId: string, settings: RoleSettings): void {
  sweepHostedSessions(db, workspaceId, settings).catch((error: unknown) => {
    console.error('Could not check hosted sessions', (error as Error).message);
  });
}
