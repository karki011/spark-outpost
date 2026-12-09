import { describe, expect, it } from 'vitest';
import { planTabShows } from './plan-card.ts';
import { opensOnce, planAppeared } from './use-plan-tab-opens.ts';

const CHAT = 'chat-a';

describe('opening the Plan tab by itself', () => {
  it('opens when a plan appears in the chat on screen', () => {
    expect(planAppeared({ chat: CHAT, hasPlan: false }, { chat: CHAT, hasPlan: true })).toBe(true);
  });

  it('does not open for a chat that already had its plan when it was opened', () => {
    expect(planAppeared(null, { chat: CHAT, hasPlan: true })).toBe(false);
    expect(planAppeared({ chat: 'chat-b', hasPlan: false }, { chat: CHAT, hasPlan: true })).toBe(
      false,
    );
  });

  it('does not open again while the chat keeps its plan', () => {
    expect(planAppeared({ chat: CHAT, hasPlan: true }, { chat: CHAT, hasPlan: true })).toBe(false);
    expect(planAppeared({ chat: CHAT, hasPlan: true }, { chat: CHAT, hasPlan: false })).toBe(false);
  });

  it('opens when planning starts, and not again on a later planning turn', () => {
    const seen = new Set<string>();
    const idle = { chat: CHAT, hasPlan: planTabShows({}, null) };
    const planning = { chat: CHAT, hasPlan: planTabShows({}, 'planning') };
    expect(planAppeared(idle, planning) && opensOnce(CHAT, seen)).toBe(true);
    expect(planAppeared(planning, idle)).toBe(false);
    expect(planAppeared(idle, planning) && opensOnce(CHAT, seen)).toBe(false);
  });

  it('opens once for a chat, even when a stopped draft goes and another comes', () => {
    const seen = new Set<string>();
    expect(opensOnce(CHAT, seen)).toBe(true);
    expect(opensOnce(CHAT, seen)).toBe(false);
    expect(opensOnce('chat-b', seen)).toBe(true);
  });
});
