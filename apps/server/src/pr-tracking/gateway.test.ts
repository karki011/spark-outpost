import { describe, expect, it, vi } from 'vitest';
import { startGithubGateway } from './gateway.ts';

const valid = {
  SPARK_GITHUB_GATEWAY_URL: 'wss://gateway.example.org',
  SPARK_GITHUB_GATEWAY_TOKEN: 'a'.repeat(48),
  SPARK_GITHUB_GATEWAY_REPO: 'acme/widgets',
  SPARK_GITHUB_GATEWAY_REPO_ID: '42',
};

describe('PR gateway configuration', () => {
  it('stays disabled by default and on hosted installs', () => {
    const db = { query: vi.fn() };
    expect(startGithubGateway(db, {})).toBeNull();
    expect(startGithubGateway(db, { ...valid, SPARK_DEPLOYMENT: 'hosted' })).toBeNull();
    expect(startGithubGateway(db, { ...valid, SPARK_GITHUB_GATEWAY_TOKEN: 'short' })).toBeNull();
    expect(startGithubGateway(db, { ...valid, SPARK_GITHUB_GATEWAY_REPO: 'acme/*' })).toBeNull();
    expect(startGithubGateway(db, { ...valid, SPARK_GITHUB_GATEWAY_REPO_ID: '' })).toBeNull();
    expect(db.query).not.toHaveBeenCalled();
  });
  it.each([
    'ws://example.org',
    'https://example.org',
    'wss://example.org/other',
    'wss://example.org/?access=abc',
    'wss://user@example.org',
    'ws://127.0.0.1.attacker.example',
  ])('rejects %s', (url) => {
    expect(
      startGithubGateway({ query: vi.fn() }, { ...valid, SPARK_GITHUB_GATEWAY_URL: url }),
    ).toBeNull();
  });
});
