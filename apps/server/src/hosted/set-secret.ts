import { text } from 'node:stream/consumers';
import { isAbsolute } from 'node:path';
import { fileSecretStore, secretFileKey } from '../setup/secret-file.ts';
import type { SecretStore } from '../setup/secrets.ts';
import { HOSTED_CLAUDE_SECRET, HOSTED_GIT_SECRET } from './claude-account.ts';

const NAMES = { claude: HOSTED_CLAUDE_SECRET, git: HOSTED_GIT_SECRET } as const;
const LABELS = { claude: 'Claude key', git: 'git token' } as const;
const VALUE = /^[\x21-\x7e]{1,4096}$/;

type Name = keyof typeof NAMES;

export function secretName(argument: string | undefined): Name | null {
  return argument === 'claude' || argument === 'git' ? argument : null;
}

export async function saveHostedSecret(
  store: Pick<SecretStore, 'set' | 'delete'>,
  name: Name,
  input: string,
): Promise<string> {
  const value = input.trim();
  if (value === '') {
    await store.delete(NAMES[name]);
    return `Removed the ${LABELS[name]}.`;
  }
  if (!VALUE.test(value)) throw new Error(`That ${LABELS[name]} has spaces or unusual characters.`);
  await store.set(NAMES[name], value);
  return `Saved the ${LABELS[name]}.`;
}

async function main(): Promise<void> {
  const name = secretName(process.argv[2]);
  if (!name) throw new Error('Name the secret: claude or git. Send its value on standard input.');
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
