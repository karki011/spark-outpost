import { describe, expect, it } from 'vitest';
import { memorySecretStore, type SecretId } from '../setup/secrets.ts';
import { claudeAuthEnvironment, hostedAgentEnvironment } from './claude-account.ts';
import { saveHostedSecret, secretName } from './set-secret.ts';

describe('hosted secrets', () => {
  it('saves, replaces and removes the Claude key and the git token', async () => {
    const store = memorySecretStore();
    expect(secretName('claude')).toBe('claude');
    expect(secretName('github')).toBeNull();
    expect(await saveHostedSecret(store, 'claude', '  sk-ant-api03-abc\n')).toBe(
      'Saved the Claude key.',
    );
    expect(await store.get('hosted:claude')).toBe('sk-ant-api03-abc');
    expect(await saveHostedSecret(store, 'git', 'ghp_token')).toBe('Saved the git token.');
    expect(await store.get('hosted:git')).toBe('ghp_token');
    expect(await saveHostedSecret(store, 'claude', '\n')).toBe('Removed the Claude key.');
    expect(await store.get('hosted:claude')).toBeNull();
    await expect(saveHostedSecret(store, 'claude', 'two words')).rejects.toThrow(/spaces/);
    expect(secretName('zai')).toBe('zai');
    expect(await saveHostedSecret(store, 'zai', 'zai-key.abc')).toBe('Saved the Z.ai key.');
    expect(await store.get('hosted:zai')).toBe('zai-key.abc');
  });

  it('gives a provider key a fresh id whenever the command replaces or removes it', async () => {
    const store = memorySecretStore({
      'hosted:zai': 'old-key',
      'hosted:zai:key-id': 'id-from-the-page',
      'hosted:claude:key-id': 'claude-id',
    });
    await expect(saveHostedSecret(store, 'zai', 'two words')).rejects.toThrow(/spaces/);
    expect(await store.get('hosted:zai:key-id')).toBe('id-from-the-page');
    await saveHostedSecret(store, 'zai', 'new-key');
    const replaced = await store.get('hosted:zai:key-id');
    expect(replaced).toMatch(/^[0-9a-f-]{36}$/);
    expect(replaced).not.toBe('id-from-the-page');
    await saveHostedSecret(store, 'claude', '');
    expect(await store.get('hosted:claude:key-id')).not.toBe('claude-id');
    expect(await store.get('hosted:claude')).toBeNull();
  });

  it('changes the key before its id, so a new id never names the earlier key', async () => {
    const inner = memorySecretStore({ 'hosted:zai': 'old-key', 'hosted:zai:key-id': 'old-id' });
    const writes: string[] = [];
    const store = {
      get: (name: SecretId) => inner.get(name),
      set: async (name: SecretId, value: string) => {
        writes.push(name);
        await inner.set(name, value);
      },
      delete: async (name: SecretId) => {
        writes.push(name);
        await inner.delete(name);
      },
    };
    await saveHostedSecret(store, 'zai', 'new-key');
    await saveHostedSecret(store, 'zai', '');
    expect(writes).toEqual(['hosted:zai', 'hosted:zai:key-id', 'hosted:zai', 'hosted:zai:key-id']);
  });

  it('puts the earlier key back when its new id can’t be written', async () => {
    const inner = memorySecretStore({ 'hosted:zai': 'old-key', 'hosted:zai:key-id': 'old-id' });
    const store = {
      get: (name: SecretId) => inner.get(name),
      set: async (name: SecretId, value: string) => {
        if (name === 'hosted:zai:key-id') throw new Error('disk is full');
        await inner.set(name, value);
      },
      delete: (name: SecretId) => inner.delete(name),
    };
    await expect(saveHostedSecret(store, 'zai', 'new-key')).rejects.toThrow('disk is full');
    expect(await inner.get('hosted:zai')).toBe('old-key');
    await expect(saveHostedSecret(store, 'zai', '')).rejects.toThrow('disk is full');
    expect(await inner.get('hosted:zai')).toBe('old-key');
    expect(await inner.get('hosted:zai:key-id')).toBe('old-id');
  });

  it('gives each agent only its own provider’s key', async () => {
    const parent = { PATH: '/usr/bin', HOME: '/home/node' };
    const store = memorySecretStore({
      'hosted:claude': 'sk-ant-api03-claude',
      'hosted:zai': 'zai-only-key',
    });
    const claude = await hostedAgentEnvironment('claude', store, undefined, parent);
    const zai = await hostedAgentEnvironment('zai', store, undefined, parent);
    expect(JSON.stringify(claude)).not.toContain('zai-only-key');
    expect(claude.ANTHROPIC_AUTH_TOKEN).toBeUndefined();
    expect(claude.ANTHROPIC_BASE_URL).toBeUndefined();
    expect(JSON.stringify(zai)).not.toContain('sk-ant-api03-claude');
    expect(zai.ANTHROPIC_API_KEY).toBeUndefined();
    expect(zai.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
    expect(zai).toMatchObject({
      ANTHROPIC_AUTH_TOKEN: 'zai-only-key',
      ANTHROPIC_BASE_URL: 'https://api.z.ai/api/anthropic',
      HOME: '/home/node',
    });
    expect(zai.CLAUDE_CONFIG_DIR).toBeUndefined();
    await expect(
      hostedAgentEnvironment('zai', memorySecretStore(), undefined, parent),
    ).rejects.toThrow(/no Z.ai key/);
  });

  it('gives Claude an API key or a sign-in token, never both', () => {
    expect(claudeAuthEnvironment('sk-ant-api03-abc')).toEqual({
      ANTHROPIC_API_KEY: 'sk-ant-api03-abc',
    });
    expect(claudeAuthEnvironment('sk-ant-oat01-abc')).toEqual({
      CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-abc',
    });
  });

  it('builds the agent environment from a short list, with the stored key', async () => {
    const parent = {
      PATH: '/usr/bin',
      HOME: '/home/node',
      DATABASE_URL: 'postgres://spark:pw@db/spark',
      SECRET_FILE_KEY: 'key',
      OIDC_CLIENT_SECRET: 'oidc',
      SPARK_PUBLIC_URL: 'https://spark.example.com',
    };
    const store = memorySecretStore({ 'hosted:claude': 'sk-ant-api03-abc' });
    expect(await hostedAgentEnvironment('claude', store, undefined, parent)).toEqual({
      PATH: '/usr/bin',
      HOME: '/home/node',
      ANTHROPIC_API_KEY: 'sk-ant-api03-abc',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    });
    await expect(
      hostedAgentEnvironment('claude', memorySecretStore(), undefined, parent),
    ).rejects.toThrow(/no Claude key/);
  });
});
