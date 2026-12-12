import { createHmac } from 'node:crypto';
import { newSecret } from '../../remote/session.ts';
import type { SecretStore } from '../../setup/secrets.ts';

const SIGNING_SECRET = 'hosted:agent-signing';

export type SigningSecrets = Pick<SecretStore, 'get' | 'set'>;

let creating: Promise<string> | null = null;

async function serverKey(secrets: SigningSecrets): Promise<string> {
  const stored = await secrets.get(SIGNING_SECRET);
  if (stored) return stored;
  creating ??= (async () => {
    const fresh = newSecret();
    await secrets.set(SIGNING_SECRET, fresh);
    return fresh;
  })().finally(() => {
    creating = null;
  });
  return creating;
}

export async function signingKeyFor(secrets: SigningSecrets, tokenId: string): Promise<string> {
  return createHmac('sha256', await serverKey(secrets))
    .update(tokenId)
    .digest('base64url');
}

export function signatureOf(key: string, timestamp: string, body: string): string {
  return `t=${timestamp},v1=${createHmac('sha256', key).update(`${timestamp}.${body}`).digest('hex')}`;
}
