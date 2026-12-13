import type { Project } from '@spark-outpost/contracts';
import type { PickerAction } from '../ui/ChoicePicker.tsx';
import { CampIcon, FolderPlusIcon, MoveIcon } from '../ui/icons.tsx';
import { MenuItem as Item } from './MenuShell.tsx';

export const MOVE_TO_CAMP = 'Move to camp';
export const NO_CONVERSATION_YET = 'no camp conversation yet';
export const NAMED_BY_AGENT = 'named by the agent';

interface CampMoveItemsProps {
  projects: readonly Project[];
  current: string | null;
  newCamp: readonly PickerAction[];
  onMove: (projectId: string | null) => void;
  suggested?: string | null;
  offerNoCamp?: boolean;
}

function detailOf(project: Project, suggested: string | null): string | null {
  if (project.id === suggested) return NAMED_BY_AGENT;
  return project.campConversationId === null ? NO_CONVERSATION_YET : null;
}

export function campsInOrder(projects: readonly Project[], suggested: string | null): Project[] {
  return [
    ...projects.filter((project) => project.id === suggested),
    ...projects.filter((project) => project.id !== suggested),
  ];
}

export function CampMoveItems({
  projects,
  current,
  newCamp,
  onMove,
  suggested = null,
  offerNoCamp = true,
}: CampMoveItemsProps) {
  return (
    <>
      {projects.length === 0 && <p className="lab">No camps yet.</p>}
      {campsInOrder(projects, suggested).map((project) => {
        const detail = detailOf(project, suggested);
        return (
          <Item
            key={project.id}
            icon={<CampIcon />}
            label={project.name}
            title={detail ? `${project.name}, ${detail}` : project.name}
            checked={project.id === current}
            {...(detail ? { detail } : {})}
            onSelect={() => onMove(project.id)}
          />
        );
      })}
      {offerNoCamp && current !== null && (
        <Item icon={<MoveIcon />} label="No camp" onSelect={() => onMove(null)} />
      )}
      {newCamp.length > 0 && <hr />}
      {newCamp.map((action) => (
        <Item
          key={action.id}
          icon={<FolderPlusIcon />}
          label={action.label}
          disabled={action.disabled ?? false}
          title={action.description ?? ''}
          onSelect={action.onSelect}
        />
      ))}
    </>
  );
}
