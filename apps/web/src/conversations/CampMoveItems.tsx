import type { Project } from '@spark-outpost/contracts';
import type { PickerAction } from '../ui/ChoicePicker.tsx';
import { CampIcon, FolderPlusIcon, MoveIcon } from '../ui/icons.tsx';
import { MenuItem as Item } from './MenuShell.tsx';

export const MOVE_TO_CAMP = 'Move to camp';
export const NO_CONVERSATION_YET = 'no camp conversation yet';

interface CampMoveItemsProps {
  projects: readonly Project[];
  current: string | null;
  newCamp: readonly PickerAction[];
  onMove: (projectId: string | null) => void;
}

export function CampMoveItems({ projects, current, newCamp, onMove }: CampMoveItemsProps) {
  return (
    <>
      {projects.length === 0 && <p className="lab">No camps yet.</p>}
      {projects.map((project) => (
        <Item
          key={project.id}
          icon={<CampIcon />}
          label={project.name}
          title={project.name}
          checked={project.id === current}
          {...(project.campConversationId === null ? { detail: NO_CONVERSATION_YET } : {})}
          onSelect={() => onMove(project.id)}
        />
      ))}
      {current !== null && (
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
