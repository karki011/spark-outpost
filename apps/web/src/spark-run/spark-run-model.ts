import {
  SPARK_RUN_QUERY_MAX,
  SPARK_RUN_STATUS_WORDS,
  SPARK_RUN_TAGS_PER_CHAT,
  SPARK_RUN_TAG_KEY_MAX,
  SPARK_RUN_TAG_VALUE_MAX,
  putConversationTagsRequestSchema,
  tagKeySchema,
  tagValueSchema,
  type SparkRunStatus,
  type SparkRunTag,
  type SparkRunWay,
  type Tag,
  type WorkEventKind,
  type WorkHistoryEntry,
} from '@spark-outpost/contracts';

export type TimeRange = 'day' | 'week' | 'month' | 'all';

export interface RunFilters {
  status: SparkRunStatus | null;
  way: SparkRunWay | null;
  projectId: string;
  tags: string[];
  text: string;
  range: TimeRange;
}

export const DEFAULT_FILTERS: RunFilters = {
  status: null,
  way: null,
  projectId: '',
  tags: [],
  text: '',
  range: 'week',
};

export const RANGE_CHOICES: readonly { id: TimeRange; label: string }[] = [
  { id: 'day', label: 'Last 24 hours' },
  { id: 'week', label: 'Last 7 days' },
  { id: 'month', label: 'Last 30 days' },
  { id: 'all', label: 'All time' },
];

const HOUR_MS = 3_600_000;
const RANGE_MS: Record<Exclude<TimeRange, 'all'>, number> = {
  day: 24 * HOUR_MS,
  week: 7 * 24 * HOUR_MS,
  month: 30 * 24 * HOUR_MS,
};

export function sinceOf(range: TimeRange, now: number): string | null {
  if (range === 'all') return null;
  const hour = Math.floor(now / HOUR_MS) * HOUR_MS;
  return new Date(hour - RANGE_MS[range]).toISOString();
}

export function filtersAreDefault(filters: RunFilters): boolean {
  return (
    filters.status === null &&
    filters.way === null &&
    filters.projectId === '' &&
    filters.tags.length === 0 &&
    filters.text.trim() === '' &&
    filters.range === DEFAULT_FILTERS.range
  );
}

export function filterParams(filters: RunFilters, now: number): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.way) params.set('way', filters.way);
  if (filters.projectId) params.set('project', filters.projectId);
  for (const tag of filters.tags) params.append('tag', tag);
  const text = filters.text.trim().slice(0, SPARK_RUN_QUERY_MAX);
  if (text) params.set('q', text);
  const since = sinceOf(filters.range, now);
  if (since) params.set('since', since);
  return params;
}

export function listQuery(filters: RunFilters, now: number): string {
  const params = filterParams(filters, now);
  if (filters.status) params.set('status', filters.status);
  return params.toString();
}

export function summaryQuery(filters: RunFilters, now: number): string {
  return filterParams(filters, now).toString();
}

export type TagParse = { ok: true; tag: Tag } | { ok: false; message: string };

export function parseTag(text: string): TagParse {
  const trimmed = text.trim();
  const colon = trimmed.indexOf(':');
  if (colon < 0)
    return { ok: false, message: 'Write a tag as key:value, for example team:billing.' };
  const key = tagKeySchema.safeParse(trimmed.slice(0, colon).trim());
  if (!key.success) {
    return {
      ok: false,
      message: `The key starts with a lowercase letter and uses only lowercase letters, digits, - and _, up to ${SPARK_RUN_TAG_KEY_MAX} characters.`,
    };
  }
  const value = tagValueSchema.safeParse(trimmed.slice(colon + 1));
  if (!value.success) {
    return {
      ok: false,
      message: `The value can't be empty or hold control characters, and is up to ${SPARK_RUN_TAG_VALUE_MAX} characters.`,
    };
  }
  return { ok: true, tag: { key: key.data, value: value.data } };
}

export function tagText(tag: Tag): string {
  return `${tag.key}:${tag.value}`;
}

export function userTagsOf(tags: readonly SparkRunTag[]): Tag[] {
  return tags.filter((tag) => !tag.derived).map(({ key, value }) => ({ key, value }));
}

export type TagAdd = { ok: true; tags: Tag[] } | { ok: false; message: string };

export function addUserTag(current: readonly Tag[], text: string): TagAdd {
  const parsed = parseTag(text);
  if (!parsed.ok) return parsed;
  const { tag } = parsed;
  if (current.some((existing) => existing.key === tag.key)) {
    return {
      ok: false,
      message: `This chat already has a ${tag.key} tag. Remove it first to use another value.`,
    };
  }
  if (current.length >= SPARK_RUN_TAGS_PER_CHAT) {
    return { ok: false, message: `A chat holds up to ${SPARK_RUN_TAGS_PER_CHAT} tags.` };
  }
  const tags = [...current, tag];
  const checked = putConversationTagsRequestSchema.safeParse({ tags });
  if (!checked.success) {
    const reserved = checked.error.issues.some((issue) => issue.message.includes('Spark sets'));
    return {
      ok: false,
      message: reserved
        ? `Spark sets the ${tag.key} tag itself. Pick another key.`
        : 'That tag is not allowed.',
    };
  }
  return { ok: true, tags };
}

export function removeUserTag(current: readonly Tag[], tag: Tag): Tag[] {
  return current.filter((existing) => existing.key !== tag.key || existing.value !== tag.value);
}

export function formatCost(
  costUsd: number | null,
  source: 'reported' | 'estimated' | null,
): string | null {
  if (costUsd === null) return null;
  const amount = costUsd > 0 && costUsd < 0.01 ? '<$0.01' : `$${costUsd.toFixed(2)}`;
  return source === 'estimated' ? `about ${amount}` : amount;
}

export function fullTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

const WORK_EVENT_WORDS: Record<WorkEventKind, string> = {
  opened: 'Tracking started',
  status_changed: 'Status changed',
  closed: 'Closed',
  reopened: 'Reopened',
  title_changed: 'Renamed',
};

export function historyLine(entry: WorkHistoryEntry): string {
  switch (entry.kind) {
    case 'work_event':
      return WORK_EVENT_WORDS[entry.event];
    case 'run_started':
      return 'Run started';
    case 'run_finished':
      return `Run finished: ${SPARK_RUN_STATUS_WORDS[entry.status]}`;
  }
}

export function formatTokens(count: number | null): string | null {
  if (count === null) return null;
  if (count < 1_000) return String(count);
  if (count < 1_000_000) return `${(count / 1_000).toFixed(count < 10_000 ? 1 : 0)}k`;
  return `${(count / 1_000_000).toFixed(1)}M`;
}
