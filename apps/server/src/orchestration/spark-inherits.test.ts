import { describe, expect, it } from 'vitest';
import type { SettingsPlace } from './spark-child.ts';
import { inheritedFrom } from './spark-inherits.ts';
import { sparkRunSettings } from './spark-settings.ts';

const claudeDefaults: SettingsPlace = {
  provider: 'claude',
  model: 'sonnet',
  effort: 'high',
  agentMode: 'auto',
};

const onDefault = { provider: null, model: null, effort: null, agentMode: null, connected: true };

describe('what a Spark on Default inherits', () => {
  it('takes the gated default, never the custom agent, in a custom agent’s chat', () => {
    const inherits = inheritedFrom('acp', true, claudeDefaults);
    expect(inherits).toEqual({ place: claudeDefaults, inChat: false });
    const settings = sparkRunSettings(
      { ...inherits!.place!, usable: () => true, inChat: inherits!.inChat, appliesOwnMode: true },
      onDefault,
    );
    expect(settings).toMatchObject({
      provider: 'claude',
      model: 'sonnet',
      agentMode: 'auto',
      agentFrom: 'default',
    });
  });

  it('has nothing to run on in a custom agent’s chat with no gated agent', () => {
    expect(inheritedFrom('acp', true, null)).toBeNull();
    expect(inheritedFrom('acp', false, null)).toBeNull();
  });

  it('keeps today’s inheritance for gated chats', () => {
    expect(inheritedFrom('claude', true, claudeDefaults)).toEqual({ place: null, inChat: true });
    expect(inheritedFrom('codex', false, claudeDefaults)).toEqual({
      place: claudeDefaults,
      inChat: false,
    });
    expect(inheritedFrom('fake', false, null)).toEqual({ place: null, inChat: false });
  });
});
