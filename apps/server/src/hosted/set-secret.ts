import { randomUUID } from 'node:crypto';
import { text } from 'node:stream/consumers';
import { isAbsolute } from 'node:path';
import { HOSTED_KEY_MAX_LENGTH, HOSTED_KEY_PATTERN } from '@spark-outpost/contracts';
import { fileSecretStore, secretFileKey } from '../setup/secret-file.ts';
import type { SecretId, SecretStore } from '../setup/secrets.ts';
import {
  HOSTED_GIT_SECRET,
  HOSTED_KEY_ID_SECRETS,
  HOSTED_PROVIDER_SECRETS,
} from './claude-account.ts';

const NAMES = { ...HOSTED_PROVIDER_SECRETS, git: HOSTED_GIT_SECRET } as const;
const LABELS = { claude: 'Claude key', zai: 'Z.ai key', git: 'git token' } as const;

type Name = keyof typeof NAMES;

export function secretName(argument: string | undefined): Name | null {
  return argument === 'claude' || argument === 'zai' || argument === 'git' ? argument : null;
}

function validHostedKey(value: string): boolean {
  return value.length <= HOSTED_KEY_MAX_LENGTH && HOSTED_KEY_PATTERN.test(value);
}

async function writeOrRemove(
  store: Pick<SecretStore, 'set' | 'delete'>,
  id: SecretId,
  value: string,
): Promise<void> {
  if (value === '') await store.delete(id);
  else await store.set(id, value);
}

export async function saveHostedSecret(
  store: Pick<SecretStore, 'get' | 'set' | 'delete'>,
  name: Name,
  input: string,
): Promise<string> {
  const value = input.trim();
  if (value !== '' && !validHostedKey(value)) {
    throw new Error(`That ${LABELS[name]} has spaces or unusual characters.`);
  }
  const previous = name === 'git' ? null : await store.get(NAMES[name]);
  await writeOrRemove(store, NAMES[name], value);
  if (name !== 'git') {
    try {
      await store.set(HOSTED_KEY_ID_SECRETS[name], randomUUID());
    } catch (error) {
      await writeOrRemove(store, NAMES[name], previous ?? '');
      throw error;
    }
  }
  return value === '' ? `Removed the ${LABELS[name]}.` : `Saved the ${LABELS[name]}.`;
}

async function main(): Promise<void> {
  const name = secretName(process.argv[2]);
  if (!name) {
    throw new Error('Name the secret: claude, zai or git. Send its value on standard input.');
  }
  const file = process.env.SECRET_FILE ?? '';
  const key = secretFileKey(process.env.SECRET_FILE_KEY ?? '');
  if (!isAbsolute(file) || !key) throw new Error('SECRET_FILE and SECRET_FILE_KEY must be set.');
  console.log(await saveHostedSecret(fileSecretStore(file, key), name, await text(process.stdin)));
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error((error as Error).message);
    process.exit(1);
  });
}
