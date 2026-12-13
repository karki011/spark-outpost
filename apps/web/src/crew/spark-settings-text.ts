import { useQuery } from '@tanstack/react-query';
import {
  DELEGATION_TIER_LABELS,
  providerIdSchema,
  type AgentModeOption,
  type CrewSpark,
  type SparkSettingFrom,
} from '@spark-outpost/contracts';
import { CAPABILITIES_STALE_MS, capabilitiesQuery } from '../api/client.ts';
import { modeLabel } from '../chat/composer/mode-summary.ts';

export type SparkSettings = Pick<CrewSpark, 'agentMode' | 'agentFrom' | 'modeFrom' | 'assigned'>;

const ASSIGNED_WORDS = "set by the chat's agent";

const SOURCE_WORDS: Record<Exclude<SparkSettingFrom, 'spark'>, string> = {
  chat: '(from chat)',
  default: '(your default)',
  workflow: '(set by workflow)',
  step: '(set on step)',
};

const SET_BY: Record<SparkSettingFrom, string> = {
  spark: 'The Spark',
  chat: 'The chat',
  default: 'Your default',
  workflow: 'Workflow default',
  step: 'Step override',
};

function sourceWords(from: SparkSettingFrom | undefined): string | null {
  return from && from !== 'spark' ? SOURCE_WORDS[from] : null;
}

function modeSourceWords(spark: SparkSettings): string | null {
  const ownApart = spark.modeFrom === 'spark' && spark.agentFrom && spark.agentFrom !== 'spark';
  return ownApart ? '(Spark’s own)' : sourceWords(spark.modeFrom);
}

function assignedWords(assigned: NonNullable<SparkSettings['assigned']>): string {
  if (assigned === 'model' || assigned === 'agent') return `(${ASSIGNED_WORDS})`;
  return `(${DELEGATION_TIER_LABELS[assigned]} · ${ASSIGNED_WORDS})`;
}

export function agentSourceWords(spark: SparkSettings | undefined): string | null {
  if (spark?.assigned) return assignedWords(spark.assigned);
  if (!spark || spark.agentFrom === spark.modeFrom) return null;
  return sourceWords(spark.agentFrom);
}

export function setByText(spark: SparkSettings | undefined): string | null {
  if (spark?.assigned) return "The chat's agent, for this run";
  return spark?.agentFrom ? SET_BY[spark.agentFrom] : null;
}

export function modeText(
  spark: SparkSettings | undefined,
  modes: readonly AgentModeOption[],
): string | null {
  if (!spark?.agentMode) return null;
  const source = modeSourceWords(spark);
  const label = modeLabel(modes, spark.agentMode);
  return source ? `${label} ${source}` : label;
}

export function useSparkModeText(
  provider: string,
  spark: SparkSettings | undefined,
): string | null {
  const known = providerIdSchema.safeParse(provider);
  const capabilities = useQuery({
    ...capabilitiesQuery(known.data ?? 'claude'),
    staleTime: CAPABILITIES_STALE_MS,
    enabled: known.success && Boolean(spark?.agentMode),
  });
  return modeText(spark, capabilities.data?.modes ?? []);
}
