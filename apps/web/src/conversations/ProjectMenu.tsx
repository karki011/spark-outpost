import { useState } from 'react';
import type { Project } from '@spark-outpost/contracts';
import { CommentIcon, PenIcon, PlusIcon, TrashIcon } from '../ui/icons.tsx';
import { CAMP_CHATS_MOVED, campConversationLabel } from './CampRows.tsx';
import { MenuItem, MenuShell, type MenuAnchor } from './MenuShell.tsx';

interface ProjectMenuProps {
  project: Project;
  anchor: MenuAnchor;
  onClose: () => void;
  onNewThread: () => void;
  onOpenCamp: () => void;
  onRename: () => void;
  onRemove: () => void;
}

export function ProjectMenu({
  project,
  anchor,
  onClose,
  onNewThread,
  onOpenCamp,
  onRename,
  onRemove,
}: ProjectMenuProps) {
  const [page, setPage] = useState<'main' | 'confirm'>('main');
  const run = (action: () => void) => () => {
    onClose();
    action();
  };

  const mainItems = (
    <>
      <MenuItem
        icon={<CommentIcon />}
        label={campConversationLabel(project.campConversationId != null)}
        onSelect={run(onOpenCamp)}
      />
      <MenuItem icon={<PlusIcon />} label="New thread" onSelect={run(onNewThread)} />
      <MenuItem icon={<PenIcon />} label="Rename" onSelect={run(onRename)} />
      <hr />
      <MenuItem
        icon={<TrashIcon />}
        label="Remove camp"
        danger
        onSelect={() => setPage('confirm')}
      />
    </>
  );

  const confirmItems = (
    <>
      <p className="ctx-note">
        Remove <b>{project.name}</b>? {CAMP_CHATS_MOVED} Nothing on disk is deleted.
      </p>
      <MenuItem icon={<TrashIcon />} label="Remove" danger onSelect={run(onRemove)} />
      <MenuItem label="Cancel" onSelect={onClose} />
    </>
  );

  return (
    <MenuShell
      anchor={anchor}
      label={page === 'main' ? `Options for camp ${project.name}` : `Remove ${project.name}?`}
      page={page}
      onClose={onClose}
    >
      {page === 'main' ? mainItems : confirmItems}
    </MenuShell>
  );
}
