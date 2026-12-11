import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { conversationKey } from './conversation-session.ts';
import { settingsHash } from './session-decision.ts';

const CLAUDE = {
  provider: 'claude',
  model: 'claude-sonnet-5-5',
  effort: 'high',
  mode: 'do' as const,
  planning: false,
  roots: ['/work/app'],
};

function legacyHash(): string {
  const parts = ['claude', 'claude-sonnet-5-5', 'high', 'do', false, ['/work/app']];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

describe('session keys with custom agents', () => {
  it('leaves a gated chat’s hash as it was, so its sessions still resume', () => {
    expect(settingsHash(CLAUDE)).toBe(legacyHash());
    expect(settingsHash({ ...CLAUDE, acpAgentId: null })).toBe(legacyHash());
  });

  it('gives each custom agent its own hash and chat session key', () => {
    const acp = { ...CLAUDE, provider: 'acp' };

    expect(settingsHash({ ...acp, acpAgentId: 'one' })).not.toBe(
      settingsHash({ ...acp, acpAgentId: 'two' }),
    );
    expect(conversationKey('claude')).toBe('chat:claude');
    expect(conversationKey('claude', null)).toBe('chat:claude');
    expect(conversationKey('acp', 'one')).toBe('chat:acp:one');
  });
});
