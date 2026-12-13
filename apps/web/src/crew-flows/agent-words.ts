import {
  DELEGATION_TIER_LABELS,
  type DelegationTier,
  type SparkSettingFrom,
} from '@spark-outpost/contracts';

export const SOURCE_WORDS: Readonly<Record<SparkSettingFrom, string>> = {
  step: 'Step override',
  workflow: 'Workflow default',
  spark: 'Spark’s own',
  chat: 'From the chat',
  default: 'Your default',
};

export const ASSIGNED_WORDS = 'Set by the chat’s agent';
export const MODE_FROM_CHAT = 'Mode from the chat';

export function inSentence(words: string): string {
  return words.startsWith('Spark') ? words : words.charAt(0).toLowerCase() + words.slice(1);
}

export function inParens(words: string): string {
  return `(${inSentence(words)})`;
}

export function modeWords(label: string): string {
  return `${label} mode`;
}

export function modeSourceWords(source: SparkSettingFrom): string {
  return `Mode: ${inSentence(SOURCE_WORDS[source])}`;
}

export function tierModelWords(
  tier: DelegationTier | null | undefined,
  model: string | null,
): string | null {
  if (!tier) return model;
  const name = DELEGATION_TIER_LABELS[tier];
  return model ? `${name} (${model})` : name;
}
