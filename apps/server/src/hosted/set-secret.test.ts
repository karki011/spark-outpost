import { describe, expect, it } from 'vitest';
import { memorySecretStore } from '../setup/secrets.ts';
import { claudeAuthEnvironment, hostedClaudeEnvironment } from './claude-account.ts';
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
    expect(await hostedClaudeEnvironment(store, undefined, parent)).toEqual({
      PATH: '/usr/bin',
      HOME: '/home/node',
      ANTHROPIC_API_KEY: 'sk-ant-api03-abc',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    });
    await expect(hostedClaudeEnvironment(memorySecretStore(), undefined, parent)).rejects.toThrow(
      /no Claude key/,
    );
  });
});
