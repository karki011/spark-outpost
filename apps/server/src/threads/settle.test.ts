import { expect, it } from 'vitest';
import { agentSettleRefusal } from './settle.ts';

it('lets an agent settle only a thread that is Ready for review or Done', () => {
  expect(agentSettleRefusal('Docs', 'ready_for_review')).toBeNull();
  expect(agentSettleRefusal('Docs', 'done')).toBeNull();
  expect(agentSettleRefusal('Docs', 'needs_you')).toBe(
    '“Docs” is Needs you, so only the user can settle it.',
  );
  expect(agentSettleRefusal('Docs', 'working')).toBe(
    '“Docs” is Working, so only the user can settle it.',
  );
  expect(agentSettleRefusal('Docs', 'held')).toBe(
    '“Docs” is Held, so only the user can settle it.',
  );
});
