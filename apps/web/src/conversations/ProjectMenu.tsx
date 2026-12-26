import { useState } from 'react';
import type { Project, TeammateView } from '@spark-outpost/contracts';
import { openCampBriefing } from '../memory/memory-route.ts';
import { BookIcon, CommentIcon, PenIcon, PlusIcon, TrashIcon } from '../ui/icons.tsx';
import {
  CAMP_LEADER_LABEL,
  CampLeaderItem,
  CampLeaderPage,
  type SparksState,
} from './CampLeaderMenu.tsx';
import { CAMP_CHATS_MOVED, campConversationLabel } from './CampRows.tsx';
import { MenuItem, MenuShell, type MenuAnchor } from './MenuShell.tsx';

interface ProjectMenuProps {
  project: Project;
  anchor: MenuAnchor;
  leader: TeammateView | null;
  sparks: readonly TeammateView[];
  sparksState: SparksState;
  remote: boolean;
  onLead: (teammateId: string | null) => void;
  onClose: () => void;
  onNewThread: () => void;
  onOpenCamp: () => void;
  onRename: () => void;
  onRemove: () => void;
}

export function ProjectMenu({
  project,
  anchor,
  leader,
  sparks,
  sparksState,
  remote,
  onLead,
  onClose,
  onNewThread,
  onOpenCamp,
  onRename,
  onRemove,
}: ProjectMenuProps) {
  const [page, setPage] = useState<'main' | 'leader' | 'confirm'>('main');
  const leaderId = project.campLeaderTeammateId ?? null;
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
      <MenuItem icon={<PlusIcon />} label="New chat" onSelect={run(onNewThread)} />
      {!remote && (
        <MenuItem
          icon={<BookIcon />}
          label="Briefing"
          onSelect={run(() => openCampBriefing(project.id))}
        />
      )}
      <CampLeaderItem
        leaderId={leaderId}
        leader={leader}
        sparksState={sparksState}
        remote={remote}
        onOpen={() => setPage('leader')}
      />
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

  const leaderItems = (
    <CampLeaderPage
      leaderId={leaderId}
      sparks={sparks}
      sparksState={sparksState}
      onPick={(teammateId) => {
        onClose();
        if (teammateId !== leaderId) onLead(teammateId);
      }}
      onBack={() => setPage('main')}
    />
  );

  const labels = {
    main: `Options for camp ${project.name}`,
    leader: `${CAMP_LEADER_LABEL} of ${project.name}`,
    confirm: `Remove ${project.name}?`,
  };
  const pages = { main: mainItems, leader: leaderItems, confirm: confirmItems };

  return (
    <MenuShell anchor={anchor} label={labels[page]} page={page} onClose={onClose}>
      {pages[page]}
    </MenuShell>
  );
}
