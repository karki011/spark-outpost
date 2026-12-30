import { useQuery } from '@tanstack/react-query';
import {
  DELEGATION_TIER_LABELS,
  type DelegationTier,
  providerIdSchema,
  type AgentModeOption,
  type CrewSpark,
  type SparkSettingFrom,
} from '@spark-outpost/contracts';
import { CAPABILITIES_STALE_MS, capabilitiesQuery, useApi } from '../api/client.ts';
import { modeLabel } from '../chat/composer/mode-summary.ts';
import {
  ASSIGNED_WORDS,
  inParens,
  inSentence,
  modeWords,
  SOURCE_WORDS,
} from '../crew-flows/agent-words.ts';

export type SparkSettings = Pick<
  CrewSpark,
  'agentMode' | 'agentFrom' | 'modeFrom' | 'assigned' | 'tier'
>;

function sourceWords(from: SparkSettingFrom | undefined): string | null {
  return from && from !== 'spark' ? inParens(SOURCE_WORDS[from]) : null;
}

function modeSourceWords(spark: SparkSettings): string | null {
  const ownApart = spark.modeFrom === 'spark' && spark.agentFrom && spark.agentFrom !== 'spark';
  return ownApart ? inParens(SOURCE_WORDS.spark) : sourceWords(spark.modeFrom);
}

function assignedWords(assigned: NonNullable<SparkSettings['assigned']>): string {
  if (assigned === 'model' || assigned === 'agent') return inParens(ASSIGNED_WORDS);
  return `(${DELEGATION_TIER_LABELS[assigned]} · ${inSentence(ASSIGNED_WORDS)})`;
}

export function assignedTier(spark: SparkSettings | undefined): DelegationTier | null {
  const assigned = spark?.assigned;
  if (assigned && assigned !== 'model' && assigned !== 'agent') return assigned;
  return spark?.tier ?? null;
}

export function agentSourceWords(spark: SparkSettings | undefined): string | null {
  if (spark?.assigned) return assignedWords(spark.assigned);
  if (!spark || spark.agentFrom === spark.modeFrom) return null;
  return sourceWords(spark.agentFrom);
}

export function setByText(spark: SparkSettings | undefined): string | null {
  if (spark?.assigned) return ASSIGNED_WORDS;
  return spark?.agentFrom ? SOURCE_WORDS[spark.agentFrom] : null;
}

export function modeText(
  spark: SparkSettings | undefined,
  modes: readonly AgentModeOption[],
): string | null {
  if (!spark?.agentMode) return null;
  const source = modeSourceWords(spark);
  const label = modeWords(modeLabel(modes, spark.agentMode));
  return source ? `${label} ${source}` : label;
}

export function useSparkModeText(
  provider: string,
  spark: SparkSettings | undefined,
): string | null {
  const api = useApi();
  const known = providerIdSchema.safeParse(provider);
  const capabilities = useQuery({
    ...capabilitiesQuery(known.data ?? 'claude', api),
    staleTime: CAPABILITIES_STALE_MS,
    enabled: known.success && Boolean(spark?.agentMode),
  });
  return modeText(spark, capabilities.data?.modes ?? []);
}
