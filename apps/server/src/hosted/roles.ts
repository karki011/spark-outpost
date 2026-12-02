import type { IdTokenClaims } from './id-token.ts';
import type { HostedSettings } from './settings.ts';
import type { HostedRole } from './store.ts';

export function roleFor(
  claims: IdTokenClaims,
  settings: Pick<HostedSettings, 'adminEmails' | 'allowedEmails'>,
): HostedRole | null {
  const email = claims.emailVerified ? claims.email : null;
  if (!email) return null;
  if (settings.adminEmails.includes(email)) return 'admin';
  const domain = email.slice(email.lastIndexOf('@'));
  const allowed = settings.allowedEmails.includes(email) || settings.allowedEmails.includes(domain);
  return allowed ? 'member' : null;
}
