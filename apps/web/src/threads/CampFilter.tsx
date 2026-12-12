import './all-threads.css';
import { useProjects } from '../chat/project/use-chat-repos.ts';
import { FolderIcon } from '../ui/icons.tsx';
import { chooseCamp, useAllThreadsFilter } from './all-threads-filter.ts';
import { countBy, threadCountText } from './all-threads-model.ts';
import { useAllThreads } from './use-all-threads.ts';

interface CampChoiceProps {
  label: string;
  count: number;
  chosen: boolean;
  onChoose: () => void;
}

function CampChoice({ label, count, chosen, onChoose }: CampChoiceProps) {
  return (
    <li>
      <button
        type="button"
        className="camp-filter-item"
        aria-pressed={chosen}
        aria-label={`${label}, ${threadCountText(count)}`}
        onClick={onChoose}
      >
        <FolderIcon />
        <span className="camp-filter-name">{label}</span>
        <span className="camp-filter-count" aria-hidden="true">
          {count || ''}
        </span>
      </button>
    </li>
  );
}

export function CampFilter() {
  const filter = useAllThreadsFilter();
  const projects = useProjects().data ?? [];
  const threads = useAllThreads(null, filter.statuses).data ?? [];
  const counts = countBy(threads, (row) => row.camp.id);
  return (
    <ul className="camp-filter" aria-label="Camps">
      <CampChoice
        label="All camps"
        count={threads.length}
        chosen={filter.camp === null}
        onChoose={() => chooseCamp(null)}
      />
      {projects.map((project) => (
        <CampChoice
          key={project.id}
          label={project.name}
          count={counts.get(project.id) ?? 0}
          chosen={filter.camp === project.id}
          onChoose={() => chooseCamp(project.id)}
        />
      ))}
    </ul>
  );
}
