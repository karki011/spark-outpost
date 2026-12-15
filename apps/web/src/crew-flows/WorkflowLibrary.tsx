import type { WorkflowSummary } from '@spark-outpost/contracts';
import { Segmented } from '../ui/Segmented.tsx';
import { triggerLabels } from './triggers-model.ts';
import { useWorkflowSchedules } from './use-schedule.ts';
import { useWorkflowTriggersList } from './use-triggers.ts';
import type { CrewSpark } from './spark-lookup.ts';

export interface LibraryFilter {
  search: string;
  when: string;
  selected: string | null;
}
export const defaultLibraryFilter: LibraryFilter = { search: '', when: 'all', selected: null };

export function useLibrary(
  workflows: readonly WorkflowSummary[],
  sparks: ReadonlyMap<string, CrewSpark>,
  filter: LibraryFilter,
) {
  const schedules = useWorkflowSchedules();
  const triggers = useWorkflowTriggersList();
  const scheduled = new Set(
    schedules.data?.filter((item) => item.schedule?.enabled).map((item) => item.workflowId),
  );
  const events = new Set(
    triggers.data
      ?.filter((item) => triggerLabels(item.triggers).length)
      .map((item) => item.workflowId),
  );
  const search = filter.search.trim().toLowerCase();
  const shown = workflows.filter((flow) => {
    const byTime = scheduled.has(flow.id),
      byEvent = events.has(flow.id);
    if (
      (filter.when === 'scheduled' && !byTime) ||
      (filter.when === 'events' && !byEvent) ||
      (filter.when === 'manual' && (byTime || byEvent))
    )
      return false;
    return (
      !search ||
      flow.name.toLowerCase().includes(search) ||
      flow.id.includes(search) ||
      flow.stages.some((stage) =>
        stage.some((step) =>
          sparks
            .get(step.sparkId ?? '')
            ?.name.toLowerCase()
            .includes(search),
        ),
      )
    );
  });
  return {
    shown,
    ready: !!schedules.data && !!triggers.data,
    active: shown.find((flow) => flow.id === filter.selected) ?? shown[0],
  };
}

export function LibraryControls({
  filter,
  update,
  ready,
}: {
  filter: LibraryFilter;
  update: (value: LibraryFilter) => void;
  ready: boolean;
}) {
  return (
    <>
      <input
        type="search"
        className="inp"
        aria-label="Search workflows"
        value={filter.search}
        placeholder="Search workflows or Sparks"
        onChange={(event) => update({ ...filter, search: event.currentTarget.value })}
      />
      {ready && (
        <Segmented
          ariaLabel="When workflows run"
          value={filter.when}
          options={[
            { id: 'all', label: 'All' },
            { id: 'manual', label: 'Manual' },
            { id: 'scheduled', label: 'Scheduled' },
            { id: 'events', label: 'Event' },
          ]}
          onChange={(when) => update({ ...filter, when })}
        />
      )}
    </>
  );
}
