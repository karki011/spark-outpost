import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { z } from 'zod';
import type { SecretId, SecretStore } from './secrets.ts';

const CIPHER = 'aes-256-gcm';
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_PATTERN = /^[A-Za-z0-9+/]{43}=$/;

const secretMapSchema = z.record(z.string(), z.string());

type Secrets = Map<string, string>;

export function secretFileKey(encoded: string): Buffer | null {
  if (!KEY_PATTERN.test(encoded)) return null;
  const key = Buffer.from(encoded, 'base64');
  return key.length === KEY_BYTES ? key : null;
}

function unreadable(file: string, reason: string): Error {
  return new Error(`The secret file ${file} can't be read: ${reason}`);
}

function decrypt(file: string, key: Buffer, data: Buffer): Secrets {
  if (data.length < NONCE_BYTES + TAG_BYTES) throw unreadable(file, 'it is too short.');
  const decipher = createDecipheriv(CIPHER, key, data.subarray(0, NONCE_BYTES));
  decipher.setAuthTag(data.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES));
  let plain: string;
  try {
    plain = Buffer.concat([
      decipher.update(data.subarray(NONCE_BYTES + TAG_BYTES)),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw unreadable(file, 'the key is wrong or the file was changed.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(plain);
  } catch {
    throw unreadable(file, 'its content is not a secret map.');
  }
  const secrets = secretMapSchema.safeParse(parsed);
  if (!secrets.success) throw unreadable(file, 'its content is not a secret map.');
  return new Map(Object.entries(secrets.data));
}

function encrypt(key: Buffer, secrets: Secrets): Buffer {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(CIPHER, key, nonce);
  const body = Buffer.concat([
    cipher.update(JSON.stringify(Object.fromEntries(secrets)), 'utf8'),
    cipher.final(),
  ]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}

async function readSecrets(file: string, key: Buffer): Promise<Secrets> {
  let data: Buffer;
  try {
    data = await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Map();
    throw error;
  }
  return decrypt(file, key, data);
}

async function writeSecrets(file: string, key: Buffer, secrets: Secrets): Promise<void> {
  const folder = dirname(file);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const staged = join(
    folder,
    `.${basename(file)}.${process.pid}.${randomBytes(6).toString('hex')}`,
  );
  try {
    const handle = await open(staged, 'wx', 0o600);
    try {
      await handle.writeFile(encrypt(key, secrets));
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(staged, file);
  } catch (error) {
    await rm(staged, { force: true });
    throw error;
  }
}

export function fileSecretStore(file: string, key: Buffer): SecretStore {
  let cached: Secrets | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const inTurn = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  const load = () =>
    inTurn(async () => {
      cached = await readSecrets(file, key);
      return cached;
    });

  const change = (apply: (secrets: Secrets) => boolean) =>
    inTurn(async () => {
      const secrets = await readSecrets(file, key);
      if (apply(secrets)) await writeSecrets(file, key, secrets);
      cached = secrets;
    });

  return {
    set: (provider: SecretId, secret: string) =>
      change((secrets) => {
        secrets.set(provider, secret);
        return true;
      }),
    get: async (provider) => (cached ?? (await load())).get(provider) ?? null,
    fresh: async (provider) => (await load()).get(provider) ?? null,
    delete: (provider) => change((secrets) => secrets.delete(provider)),
    waiting: () => false,
  };
}
