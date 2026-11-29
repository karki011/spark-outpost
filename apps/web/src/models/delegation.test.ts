import { describe, expect, it } from 'vitest';
import type { ProviderDelegation } from '@spark-outpost/contracts';
import {
  CHAT_MODEL,
  resetUpdates,
  slotChoices,
  slotText,
  slotValue,
  slotsByAddedModel,
  slotsByCard,
  SUGGESTED,
  updateFor,
  withUpdates,
} from './delegation.ts';

const OPTIONS = [
  { id: 'haiku', label: 'Haiku 5.5', cardId: 'claude-haiku-5-5' },
  { id: 'sonnet', label: 'Sonnet 5.5', cardId: 'claude-sonnet-5-5' },
  { id: 'opus[1m]', label: 'Opus 5.5', cardId: 'claude-opus-5-5' },
  { id: 'mystery', label: 'Mystery', cardId: null },
];

const DELEGATION: ProviderDelegation = {
  options: OPTIONS,
  slots: [
    { tier: 'light', chosen: null, suggested: 'haiku', model: OPTIONS[0]! },
    { tier: 'medium', chosen: 'opus[1m]', suggested: 'sonnet', model: OPTIONS[2]! },
    { tier: 'heavy', chosen: null, suggested: null, model: null },
  ],
};
const [light, medium, heavy] = DELEGATION.slots as [
  ProviderDelegation['slots'][number],
  ProviderDelegation['slots'][number],
  ProviderDelegation['slots'][number],
];

describe('delegated work slots', () => {
  it('offers the suggestion first, as no choice, then every model', () => {
    expect(slotChoices(light, OPTIONS)).toEqual([
      { id: SUGGESTED, label: 'Suggested: Haiku 5.5', cardId: null },
      ...OPTIONS,
    ]);
    expect(slotValue(light)).toBe(SUGGESTED);
    expect(slotValue(medium)).toBe('opus[1m]');
  });

  it('says Chat’s model when a slot has neither a choice nor a suggestion', () => {
    expect(slotChoices(heavy, OPTIONS)[0]).toEqual({
      id: SUGGESTED,
      label: CHAT_MODEL,
      cardId: null,
    });
    expect(slotText(heavy, OPTIONS)).toBe('Chat’s model');
    expect(slotText(light, OPTIONS)).toBe('Suggested: Haiku 5.5');
    expect(slotText(medium, OPTIONS)).toBe('Opus 5.5');
  });

  it('saves the suggestion as no model and resets only the slots that were chosen', () => {
    expect(updateFor('light', SUGGESTED)).toEqual({ tier: 'light', model: null });
    expect(updateFor('heavy', 'sonnet')).toEqual({ tier: 'heavy', model: 'sonnet' });
    expect(resetUpdates(DELEGATION)).toEqual([{ tier: 'medium', model: null }]);
    expect(resetUpdates(withUpdates(DELEGATION, [{ tier: 'medium', model: null }]))).toEqual([]);
  });

  it('shows a change while it is being saved', () => {
    const changed = withUpdates(DELEGATION, [{ tier: 'heavy', model: 'sonnet' }]);
    expect(changed.slots.map(slotValue)).toEqual([SUGGESTED, 'opus[1m]', 'sonnet']);
    expect(DELEGATION.slots[2]?.chosen).toBeNull();
  });

  it('groups the slots by the card of the model each one uses', () => {
    expect([...slotsByCard({ delegation: DELEGATION })]).toEqual([
      ['claude-haiku-5-5', ['light']],
      ['claude-opus-5-5', ['medium']],
    ]);
    const both = structuredClone(DELEGATION);
    both.slots[0]!.model = OPTIONS[1]!;
    both.slots[1]!.model = OPTIONS[3]!;
    both.slots[2]!.model = OPTIONS[1]!;
    expect([...slotsByCard({ delegation: both })]).toEqual([
      ['claude-sonnet-5-5', ['light', 'heavy']],
    ]);
  });

  it('groups the slots that use a model with no card by that model', () => {
    expect([...slotsByAddedModel({ delegation: DELEGATION })]).toEqual([]);
    const added = structuredClone(DELEGATION);
    added.slots[0]!.model = OPTIONS[3]!;
    added.slots[2]!.model = OPTIONS[3]!;
    expect([...slotsByAddedModel({ delegation: added })]).toEqual([
      ['mystery', ['light', 'heavy']],
    ]);
  });
});
