import type { ProviderId } from '@spark-outpost/contracts';
import { cardFor } from '../model-cards/cards.ts';

export const FAST_TIER: Readonly<Record<ProviderId, string | null>> = {
  claude: 'claude-sonnet-5-5',
  codex: 'gpt-6-luna',
  zai: 'glm-5.3-flash',
  custom: null,
  acp: null,
};

const FAST_EFFORTS = ['medium', 'low'];

export interface OfferedModel {
  id: string;
  label?: string | null;
}

export function fastEffortFor(provider: ProviderId, efforts: readonly string[]): string | null {
  if (!FAST_TIER[provider]) return null;
  if (efforts.length === 0) return FAST_EFFORTS[0] ?? null;
  return FAST_EFFORTS.find((effort) => efforts.includes(effort)) ?? null;
}

export function fastModelFor(
  provider: ProviderId,
  offered: readonly OfferedModel[],
): OfferedModel | null {
  const card = FAST_TIER[provider];
  if (!card) return null;
  return offered.find((model) => cardFor(model, provider)?.id === card) ?? null;
}
