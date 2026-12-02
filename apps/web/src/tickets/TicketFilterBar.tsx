import type { TicketAssigneeFilter } from '@spark-outpost/contracts';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { Segmented } from '../ui/Segmented.tsx';
import { ALL_FILTERS, type TicketFilters } from './ticket-model.ts';
import type { Density } from './use-density.ts';

interface TicketFilterBarProps {
  filters: TicketFilters;
  onFilters: (filters: TicketFilters) => void;
  searching: boolean;
  assignee: TicketAssigneeFilter;
  onAssignee: (assignee: TicketAssigneeFilter) => void;
  density: Density;
  onDensity: (density: Density) => void;
}

const ASSIGNEES: { id: TicketAssigneeFilter; label: string }[] = [
  { id: 'anyone', label: 'Anyone' },
  { id: 'me', label: 'Me' },
  { id: 'unassigned', label: 'Unassigned' },
  { id: 'others', label: 'Someone else' },
];

const DENSITIES = [
  { id: 'comfortable', label: 'Comfortable' },
  { id: 'compact', label: 'Compact' },
];

export function TicketFilterBar(props: TicketFilterBarProps) {
  const { filters } = props;
  const active =
    filters.source !== ALL_FILTERS.source ||
    filters.project !== ALL_FILTERS.project ||
    (props.searching && props.assignee !== 'anyone');
  const on = (flag: boolean) => (flag ? 'fsel on' : 'fsel');
  return (
    <div className="fbar" role="group" aria-label="Filters">
      {props.searching && (
        <div className={on(props.assignee !== 'anyone')}>
          <ChoicePicker
            label="Assignee"
            value={props.assignee}
            choices={ASSIGNEES}
            onChange={(id) => props.onAssignee(id as TicketAssigneeFilter)}
          />
        </div>
      )}
      {active && (
        <button
          type="button"
          className="fclear"
          onClick={() => {
            props.onFilters(ALL_FILTERS);
            props.onAssignee('anyone');
          }}
        >
          Clear filters
        </button>
      )}
      <span className="sp" />
      <Segmented
        ariaLabel="Row density"
        options={DENSITIES}
        value={props.density}
        onChange={(id) => props.onDensity(id as Density)}
      />
    </div>
  );
}
