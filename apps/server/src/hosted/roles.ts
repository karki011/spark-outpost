import type { IdTokenClaims } from './id-token.ts';
import type { HostedSettings } from './settings.ts';
import type { HostedRole } from './store.ts';

type RoleSettings = Pick<HostedSettings, 'adminEmails' | 'allowedEmails'>;

export function roleForEmail(email: string | null, settings: RoleSettings): HostedRole | null {
  if (!email) return null;
  if (settings.adminEmails.includes(email)) return 'admin';
  const domain = email.slice(email.lastIndexOf('@'));
  const allowed = settings.allowedEmails.includes(email) || settings.allowedEmails.includes(domain);
  return allowed ? 'member' : null;
}

export function roleFor(
  claims: IdTokenClaims,
  settings: RoleSettings & Pick<HostedSettings, 'allowMissingEmailVerified'>,
): HostedRole | null {
  const verified = claims.emailVerified ?? settings.allowMissingEmailVerified;
  return verified ? roleForEmail(claims.email, settings) : null;
}
