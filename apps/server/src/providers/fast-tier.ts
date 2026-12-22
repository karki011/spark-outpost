import type { ProviderId } from '@spark-outpost/contracts';
import { firstOffered } from '../model-cards/cards.ts';

export const FAST_TIER: Readonly<Record<ProviderId, readonly string[]>> = {
  claude: ['claude-sonnet-5-6', 'claude-sonnet-5-5'],
  codex: ['gpt-6-luna'],
  zai: ['glm-5.3-flash'],
  custom: [],
  acp: [],
};

const FAST_EFFORTS = ['medium', 'low'];

export interface OfferedModel {
  id: string;
  label?: string | null;
}

export function fastEffortFor(provider: ProviderId, efforts: readonly string[]): string | null {
  if (FAST_TIER[provider].length === 0) return null;
  if (efforts.length === 0) return FAST_EFFORTS[0] ?? null;
  return FAST_EFFORTS.find((effort) => efforts.includes(effort)) ?? null;
}

export function fastModelFor(
  provider: ProviderId,
  offered: readonly OfferedModel[],
): OfferedModel | null {
  return firstOffered(FAST_TIER[provider], offered, provider);
}
