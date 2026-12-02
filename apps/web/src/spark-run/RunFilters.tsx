import type { ReactNode } from 'react';
import {
  SPARK_RUN_STATUS_ORDER,
  SPARK_RUN_STATUS_WORDS,
  SPARK_RUN_TAG_FILTERS_MAX,
  sparkRunStatusSchema,
  sparkRunWaySchema,
} from '@spark-outpost/contracts';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { SearchIcon } from '../ui/icons.tsx';
import { TagChip, TagInput } from './TagParts.tsx';
import {
  RANGE_CHOICES,
  filtersAreDefault,
  parseTag,
  tagText,
  type RunFilters,
  type TimeRange,
} from './spark-run-model.ts';

interface RunFiltersProps {
  filters: RunFilters;
  projects: readonly { id: string; name: string }[];
  onChange: (filters: RunFilters) => void;
  onClear: () => void;
}

const WAY_CHOICES = [
  { id: '', label: 'Any way' },
  { id: 'tracked', label: 'Tracked work' },
  { id: 'plain', label: 'Plain run' },
];

const STATUS_CHOICES = [
  { id: '', label: 'Any status' },
  ...SPARK_RUN_STATUS_ORDER.map((status) => ({
    id: status,
    label: SPARK_RUN_STATUS_WORDS[status],
  })),
];

function Pick({ on, children }: { on: boolean; children: ReactNode }) {
  return <div className={on ? 'sr-pick on' : 'sr-pick'}>{children}</div>;
}

function projectChoices(
  projects: RunFiltersProps['projects'],
  selectedId: string,
): { id: string; label: string }[] {
  const known = projects.map((project) => ({ id: project.id, label: project.name }));
  const removed =
    selectedId !== '' && !projects.some((project) => project.id === selectedId)
      ? [{ id: selectedId, label: 'Removed project' }]
      : [];
  return [{ id: '', label: 'All projects' }, ...known, ...removed];
}

export function RunFilterBar({ filters, projects, onChange, onClear }: RunFiltersProps) {
  const set = (change: Partial<RunFilters>) => onChange({ ...filters, ...change });
  const addTag = (text: string): string | null => {
    const parsed = parseTag(text);
    if (!parsed.ok) return parsed.message;
    const next = tagText(parsed.tag);
    if (filters.tags.includes(next)) return 'That tag is already a filter.';
    if (filters.tags.length >= SPARK_RUN_TAG_FILTERS_MAX) {
      return `Filter by up to ${SPARK_RUN_TAG_FILTERS_MAX} tags.`;
    }
    set({ tags: [...filters.tags, next] });
    return null;
  };
  return (
    <div className="sr-filters" role="group" aria-label="Filters">
      <div className="sr-find">
        <SearchIcon />
        <input
          type="search"
          value={filters.text}
          aria-label="Search chat titles"
          placeholder="Search chat titles"
          onChange={(event) => set({ text: event.target.value })}
        />
      </div>
      <Pick on={filters.status !== null}>
        <ChoicePicker
          label="Status"
          value={filters.status ?? ''}
          choices={STATUS_CHOICES}
          onChange={(id) => set({ status: sparkRunStatusSchema.safeParse(id).data ?? null })}
        />
      </Pick>
      <Pick on={filters.way !== null}>
        <ChoicePicker
          label="Way"
          value={filters.way ?? ''}
          choices={WAY_CHOICES}
          onChange={(id) => set({ way: sparkRunWaySchema.safeParse(id).data ?? null })}
        />
      </Pick>
      {(projects.length > 0 || filters.projectId !== '') && (
        <Pick on={filters.projectId !== ''}>
          <ChoicePicker
            label="Project"
            menuClassName="sr-project-menu"
            value={filters.projectId}
            choices={projectChoices(projects, filters.projectId)}
            onChange={(id) => set({ projectId: id })}
          />
        </Pick>
      )}
      <Pick on={false}>
        <ChoicePicker
          label="Time range"
          value={filters.range}
          choices={RANGE_CHOICES}
          onChange={(id) => set({ range: id as TimeRange })}
        />
      </Pick>
      <div className="sr-tag-filter">
        <TagInput label="Filter by tag" action="Add filter" onSubmit={addTag} />
        {filters.tags.length > 0 && (
          <div className="sr-tags wrap">
            {filters.tags.map((text) => {
              const parsed = parseTag(text);
              return parsed.ok ? (
                <TagChip
                  key={text}
                  tag={parsed.tag}
                  onRemove={() => set({ tags: filters.tags.filter((tag) => tag !== text) })}
                />
              ) : null;
            })}
          </div>
        )}
      </div>
      {!filtersAreDefault(filters) && (
        <button type="button" className="btn ghost sm" onClick={onClear}>
          Clear filters
        </button>
      )}
    </div>
  );
}
