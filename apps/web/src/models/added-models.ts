import { ADDED_MODEL_NOTE_MAX, type ModelTier } from '@spark-outpost/contracts';

export interface SizeChoice {
  tier: ModelTier;
  label: string;
  hint: string;
}

export const SIZE_CHOICES: readonly SizeChoice[] = [
  { tier: 'small', label: 'Small', hint: 'Fast and cheap; search and checks' },
  { tier: 'mid', label: 'Mid', hint: 'Everyday work' },
  { tier: 'top', label: 'Top', hint: 'Complex and risky work' },
  { tier: 'frontier', label: 'Frontier', hint: 'The strongest; costs the most' },
];

export const ADDED_BY_YOU = 'Added by you';
export const NO_PRICE = 'No price yet';
export const SIZE_PROBLEM = 'Choose a size.';

const NOTE_COUNT_FROM = ADDED_MODEL_NOTE_MAX - 20;

export function sizeLabel(tier: ModelTier): string {
  return SIZE_CHOICES.find((choice) => choice.tier === tier)!.label;
}

export function noteLine(note: string): string {
  return note.trim() === '' ? ADDED_BY_YOU : note.trim();
}

export function noteCount(note: string): string | null {
  if (note.length < NOTE_COUNT_FROM) return null;
  return `${note.length} of ${ADDED_MODEL_NOTE_MAX} characters`;
}

export function nextSize(current: ModelTier | null, step: 1 | -1): ModelTier {
  const index = SIZE_CHOICES.findIndex((choice) => choice.tier === current);
  if (index === -1) return SIZE_CHOICES[step === 1 ? 0 : SIZE_CHOICES.length - 1]!.tier;
  return SIZE_CHOICES[(index + step + SIZE_CHOICES.length) % SIZE_CHOICES.length]!.tier;
}
