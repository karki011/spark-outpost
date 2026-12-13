import { describe, expect, it } from 'vitest';
import { modelSwitchText, type ModelSwitch } from './model-access.ts';

const change: ModelSwitch = {
  provider: 'claude',
  signIn: 'Claude sign-in',
  from: { id: 'claude-nope-9', label: 'claude-nope-9' },
  to: { id: 'claude-haiku-5-5', label: 'Haiku 5.5' },
  learned: false,
};

describe('modelSwitchText', () => {
  it('names the sign-in when it cannot use the model', () => {
    expect(modelSwitchText(change)).toBe(
      "Your Claude sign-in can't use claude-nope-9, so this turn ran on Haiku 5.5 instead.",
    );
  });

  it('says a model missing from the list is missing, and which model ran', () => {
    expect(modelSwitchText({ ...change, unlisted: true })).toBe(
      "claude-nope-9 isn't in the model list, so this turn ran on Haiku 5.5.",
    );
  });
});
