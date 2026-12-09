import { describe, expect, it } from 'vitest';
import { asksForPlanChange, queuedPlanChange } from './plan-changes.ts';

const TURN_STARTED = '2026-12-08T10:00:00.000Z';
const typed = { content: 'Use tabs instead', createdAt: '2026-12-08T10:00:04.000Z' };

describe('which queued message asks for a change to the plan', () => {
  it('takes a message typed after the planning turn started', () => {
    expect(queuedPlanChange(typed, TURN_STARTED)).toBe(true);
    expect(queuedPlanChange({ ...typed, continueRunId: null }, TURN_STARTED)).toBe(true);
    expect(queuedPlanChange({ ...typed, createdAt: TURN_STARTED }, TURN_STARTED)).toBe(true);
  });

  it('leaves a message queued before the planning turn started', () => {
    const earlier = { ...typed, createdAt: '2026-12-08T09:59:59.999Z' };
    expect(queuedPlanChange(earlier, TURN_STARTED)).toBe(false);
  });

  it('leaves everything the user did not type in the composer', () => {
    for (const origin of ['voice', 'assistant', 'pages', 'chat', 'workflow'] as const) {
      expect(queuedPlanChange({ ...typed, origin }, TURN_STARTED), origin).toBe(false);
    }
    const retry = { ...typed, sparkRuleCardId: '7f3c1a2e-0c4b-4a61-9a4e-0d1f2c3b4a5d' };
    expect(queuedPlanChange(retry, TURN_STARTED)).toBe(false);
    const resumed = { ...typed, continueRunId: '7f3c1a2e-0c4b-4a61-9a4e-0d1f2c3b4a5d' };
    expect(queuedPlanChange(resumed, TURN_STARTED)).toBe(false);
  });

  it('leaves a message a slash command wrote, whatever its text says', () => {
    const expanded = { ...typed, content: 'Review the changes in this chat.', fromCommand: true };
    expect(queuedPlanChange(expanded, TURN_STARTED)).toBe(false);
    expect(queuedPlanChange({ ...expanded, fromCommand: false }, TURN_STARTED)).toBe(true);
  });

  it('leaves a command, an empty message and a time it cannot read', () => {
    expect(queuedPlanChange({ ...typed, content: '/compact' }, TURN_STARTED)).toBe(false);
    expect(queuedPlanChange({ ...typed, content: '  ' }, TURN_STARTED)).toBe(false);
    expect(queuedPlanChange({ ...typed, createdAt: 'soon' }, TURN_STARTED)).toBe(false);
    expect(queuedPlanChange(typed, 'soon')).toBe(false);
  });
});

describe('which typed text asks for a change', () => {
  it('takes text and leaves commands and blanks', () => {
    expect(asksForPlanChange(' Use tabs ')).toBe(true);
    expect(asksForPlanChange(' /plan again')).toBe(false);
    expect(asksForPlanChange('')).toBe(false);
  });
});
