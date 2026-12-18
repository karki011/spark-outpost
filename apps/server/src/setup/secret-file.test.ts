import { randomBytes } from 'node:crypto';
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config.ts';
import { childEnvironment } from './environment.ts';
import { fileSecretStore, secretFileKey } from './secret-file.ts';
import { configuredSecretStore } from './secrets.ts';

const DATABASE_URL = 'postgres://u:p@h/db';

let dir: string;
let file: string;
const key = randomBytes(32);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'secret-file-'));
  file = join(dir, 'secrets.bin');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('fileSecretStore', () => {
  it('reads a missing file as an empty store', async () => {
    const store = fileSecretStore(file, key);
    expect(await store.get('claude')).toBeNull();
    expect(await store.fresh('claude')).toBeNull();
    expect(store.waiting()).toBe(false);
  });

  it('keeps secrets across a restart and drops deleted ones', async () => {
    const first = fileSecretStore(file, key);
    await first.set('claude', 'sk-claude');
    await first.set('github', 'gh-token');
    await first.delete('github');
    expect(await first.get('claude')).toBe('sk-claude');

    const second = fileSecretStore(file, key);
    expect(await second.get('claude')).toBe('sk-claude');
    expect(await second.get('github')).toBeNull();
  });

  it('never writes a secret in plain text', async () => {
    await fileSecretStore(file, key).set('claude', 'sk-plain-marker');
    expect(readFileSync(file).includes('sk-plain-marker')).toBe(false);
  });

  it('sees a write from another store through fresh', async () => {
    const reader = fileSecretStore(file, key);
    expect(await reader.get('claude')).toBeNull();
    await fileSecretStore(file, key).set('claude', 'sk-later');
    expect(await reader.fresh('claude')).toBe('sk-later');
    expect(await reader.get('claude')).toBe('sk-later');
  });

  it('keeps both of two concurrent sets', async () => {
    const store = fileSecretStore(file, key);
    await Promise.all([store.set('claude', 'one'), store.set('codex', 'two')]);
    const restarted = fileSecretStore(file, key);
    expect(await restarted.get('claude')).toBe('one');
    expect(await restarted.get('codex')).toBe('two');
  });

  it('keeps every concurrent set made through separate stores', async () => {
    const ids = [
      'claude',
      'codex',
      'github',
      'ticket:linear',
      'ticket:jira',
      'github-app',
    ] as const;
    await Promise.all(ids.map((id) => fileSecretStore(file, key).set(id, `value-${id}`)));
    const reader = fileSecretStore(file, key);
    for (const id of ids) expect(await reader.get(id)).toBe(`value-${id}`);
    expect(readdirSync(dir)).toEqual(['secrets.bin']);
  });

  it('sees a write from another store through get', async () => {
    const reader = fileSecretStore(file, key);
    expect(await reader.get('github')).toBeNull();
    await fileSecretStore(file, key).set('github', 'first');
    expect(await reader.get('github')).toBe('first');
    await fileSecretStore(file, key).set('github', 'second');
    expect(await reader.get('github')).toBe('second');
  });

  it('takes over a lock left by a process that died', async () => {
    writeFileSync(`${file}.lock`, '');
    utimesSync(`${file}.lock`, new Date(0), new Date(0));
    const store = fileSecretStore(file, key);
    await store.set('claude', 'kept');
    expect(await store.get('claude')).toBe('kept');
  });

  it('keeps every set when several stores find the same dead lock', async () => {
    writeFileSync(`${file}.lock`, '');
    utimesSync(`${file}.lock`, new Date(0), new Date(0));
    const ids = [
      'claude',
      'codex',
      'github',
      'ticket:linear',
      'ticket:jira',
      'github-app',
    ] as const;
    await Promise.all(ids.map((id) => fileSecretStore(file, key).set(id, `value-${id}`)));
    const reader = fileSecretStore(file, key);
    for (const id of ids) expect(await reader.get(id)).toBe(`value-${id}`);
    expect(readdirSync(dir)).toEqual(['secrets.bin']);
  });

  it('keeps a secret another store wrote when it sets its own', async () => {
    const api = fileSecretStore(file, key);
    const worker = fileSecretStore(file, key);
    expect(await api.get('claude')).toBeNull();
    await worker.set('codex', 'from-worker');
    await api.set('claude', 'from-api');
    const restarted = fileSecretStore(file, key);
    expect(await restarted.get('codex')).toBe('from-worker');
    expect(await restarted.get('claude')).toBe('from-api');
  });

  it('fails loudly with the wrong key and leaves the file alone', async () => {
    await fileSecretStore(file, key).set('claude', 'sk-claude');
    const before = readFileSync(file);
    const wrong = fileSecretStore(file, randomBytes(32));
    await expect(wrong.get('claude')).rejects.toThrow(/key is wrong or the file was changed/);
    await expect(wrong.set('codex', 'other')).rejects.toThrow(/key is wrong/);
    await expect(wrong.delete('claude')).rejects.toThrow(/key is wrong/);
    expect(readFileSync(file).equals(before)).toBe(true);
  });

  it('fails loudly on a tampered file', async () => {
    await fileSecretStore(file, key).set('claude', 'sk-claude');
    const data = readFileSync(file);
    data[data.length - 1] = data[data.length - 1]! ^ 1;
    writeFileSync(file, data);
    await expect(fileSecretStore(file, key).fresh('claude')).rejects.toThrow(/file was changed/);
  });

  it('fails loudly on a file too short to hold a secret map', async () => {
    writeFileSync(file, 'short');
    await expect(fileSecretStore(file, key).get('claude')).rejects.toThrow(/too short/);
  });

  it('never names the key or a secret in its errors', async () => {
    await fileSecretStore(file, key).set('claude', 'sk-error-marker');
    const wrongKey = randomBytes(32);
    const message = await fileSecretStore(file, wrongKey)
      .get('claude')
      .then(
        () => '',
        (caught: unknown) => (caught as Error).message,
      );
    expect(message).toContain(file);
    expect(message).not.toContain(wrongKey.toString('base64'));
    expect(message).not.toContain(key.toString('base64'));
    expect(message).not.toContain('sk-error-marker');
  });

  it('leaves no staged file behind', async () => {
    await fileSecretStore(file, key).set('claude', 'sk-claude');
    expect(readdirSync(dir)).toEqual(['secrets.bin']);
  });

  it.skipIf(process.platform === 'win32')(
    'writes the file readable by its owner only (POSIX modes)',
    async () => {
      await fileSecretStore(file, key).set('claude', 'sk-claude');
      expect(statSync(file).mode & 0o777).toBe(0o600);
    },
  );
});

describe('secretFileKey', () => {
  it('takes base64 of exactly 32 bytes', () => {
    expect(secretFileKey(key.toString('base64'))?.equals(key)).toBe(true);
    expect(secretFileKey(randomBytes(31).toString('base64'))).toBeNull();
    expect(secretFileKey(randomBytes(33).toString('base64'))).toBeNull();
    expect(secretFileKey(`${key.toString('base64')}\n`)).toBeNull();
    expect(secretFileKey('')).toBeNull();
  });
});

describe('SECRET_STORE=file', () => {
  const encodedKey = key.toString('base64');

  it('starts a file store that survives a restart', async () => {
    const env = {
      DATABASE_URL,
      SECRET_STORE: 'file',
      SECRET_FILE: file,
      SECRET_FILE_KEY: encodedKey,
    };
    await configuredSecretStore(loadConfig(env)).set('claude', 'sk-claude');
    expect(await configuredSecretStore(loadConfig(env)).get('claude')).toBe('sk-claude');
  });

  it('refuses to start without a secret file', () => {
    expect(() =>
      loadConfig({ DATABASE_URL, SECRET_STORE: 'file', SECRET_FILE_KEY: encodedKey }),
    ).toThrow(/SECRET_FILE\b/);
    expect(() =>
      loadConfig({
        DATABASE_URL,
        SECRET_STORE: 'file',
        SECRET_FILE: 'secrets.bin',
        SECRET_FILE_KEY: encodedKey,
      }),
    ).toThrow(/SECRET_FILE\b/);
  });

  it('refuses to start with a missing or short key and never prints it', () => {
    expect(() => loadConfig({ DATABASE_URL, SECRET_STORE: 'file', SECRET_FILE: file })).toThrow(
      /SECRET_FILE_KEY/,
    );
    const shortKey = randomBytes(16).toString('base64');
    const start = () =>
      loadConfig({
        DATABASE_URL,
        SECRET_STORE: 'file',
        SECRET_FILE: file,
        SECRET_FILE_KEY: shortKey,
      });
    expect(start).toThrow(/SECRET_FILE_KEY/);
    let message = '';
    try {
      start();
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).not.toContain(shortKey);
  });

  it('needs neither setting for the other stores', () => {
    expect(loadConfig({ DATABASE_URL }).SECRET_STORE).toBe('keychain');
    expect(loadConfig({ DATABASE_URL, SECRET_STORE: 'memory' }).SECRET_STORE).toBe('memory');
  });

  it('keeps the key out of the environment agents and terminals get', () => {
    const child = childEnvironment({
      PATH: '/usr/bin',
      SECRET_STORE: 'file',
      SECRET_FILE: file,
      SECRET_FILE_KEY: encodedKey,
    });
    expect(child.PATH).toBe('/usr/bin');
    expect(Object.values(child)).not.toContain(encodedKey);
  });
});
