import { describe, expect, it } from 'vitest';
import { modePosture, sparkToolPosture } from './agent-modes.ts';
import { assistantSettingsSchema } from './companion.ts';
import { meetingModelSettingsSchema } from './meetings.ts';
import { needsGatedProvider } from './provider-ids.ts';
import { updateTeammateRequestSchema } from './teammates.ts';

describe('Spark tool posture', () => {
  it('treats a custom agent as Manual whatever its mode id', () => {
    for (const mode of ['bypassPermissions', 'auto', 'agent-full-access', 'plan', null]) {
      expect(sparkToolPosture('acp', mode)).toBe('asks');
    }
    expect(sparkToolPosture('acp', 'yolo', 'full_access')).toBe('asks');
  });

  it('keeps the agent’s own posture for gated agents', () => {
    expect(sparkToolPosture('claude', 'auto')).toBe('auto');
    expect(sparkToolPosture('claude', 'bypassPermissions')).toBe('full_access');
    expect(sparkToolPosture('codex', 'agent-full-access')).toBe(
      modePosture('codex', 'agent-full-access'),
    );
    expect(sparkToolPosture('claude', 'default')).toBe('asks');
  });
});

describe('roles that never use a custom agent', () => {
  it('says which agents the role needs', () => {
    expect(needsGatedProvider('Ask Spark')).toBe(
      'Ask Spark needs Claude, Codex, Z.ai or a Custom endpoint',
    );
  });

  it('refuses a custom agent for a Spark, Ask Spark and meetings', () => {
    expect(updateTeammateRequestSchema.safeParse({ provider: 'acp' }).success).toBe(false);
    expect(updateTeammateRequestSchema.safeParse({ provider: 'claude' }).success).toBe(true);
    const assistant = { provider: 'acp', modelChoice: 'fast', model: null, effort: null };
    expect(assistantSettingsSchema.safeParse(assistant).success).toBe(false);
    expect(assistantSettingsSchema.safeParse({ ...assistant, provider: 'codex' }).success).toBe(
      true,
    );
    const meeting = { provider: 'acp', model: null, effort: null };
    expect(meetingModelSettingsSchema.safeParse(meeting).success).toBe(false);
    expect(meetingModelSettingsSchema.safeParse({ ...meeting, provider: 'zai' }).success).toBe(
      true,
    );
  });
});
