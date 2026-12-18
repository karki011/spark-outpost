import { useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { Project } from '@spark-outpost/contracts';
import { useRemoteClient } from '../../phone/use-remote-client.ts';
import { usePhone } from '../../ui/breakpoints.ts';
import { DotsIcon } from '../../ui/icons.tsx';
import type { usePopover } from '../../ui/use-popover.ts';
import { TalkToChip } from '../../teammates/TalkToChip.tsx';
import { useDefaultSpark } from '../../teammates/use-default-spark.ts';
import { AgentSetup, useSetupAttention } from './AgentSetup.tsx';
import { ChatBranch } from './ChatBranch.tsx';
import { ProjectFolders } from './ProjectFolders.tsx';
import { showsPlaceMenu } from './place-picker-model.ts';
import { WorkPlaceMenu } from './WorkPlaceMenu.tsx';
import { RunsOnChip } from '../../cloud-chats/RunsOnChip.tsx';
import { useProjectBranch } from './use-chat-repos.ts';
import { useChatWorkspace } from './use-chat-workspace.ts';

type RepoPopover = ReturnType<typeof usePopover<HTMLButtonElement, HTMLDivElement>>;

interface DetailsChipProps {
  chipRef: RefObject<HTMLButtonElement | null>;
  open: boolean;
  controls: string;
  attention: boolean;
  onToggle: () => void;
}

function DetailsChip({ chipRef, open, controls, attention, onToggle }: DetailsChipProps) {
  return (
    <button
      ref={chipRef}
      type="button"
      className="ctx-details"
      aria-label={attention ? 'Chat details, agent setup needs a look' : 'Chat details'}
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
    >
      <DotsIcon />
      {attention && <span className="ctx-dot" aria-hidden="true" />}
    </button>
  );
}

export function ContextBar({
  conversationId,
  repos,
  popover,
  fresh = false,
  suggestion,
}: {
  conversationId: string;
  repos: Project[];
  popover: RepoPopover;
  fresh?: boolean;
  suggestion?: ReactNode;
}) {
  const primary = repos[0] ?? null;
  const branch = useProjectBranch(primary?.id ?? null);
  const workspace = useChatWorkspace(conversationId, primary !== null).data;
  const current = workspace?.current ?? null;
  const phone = usePhone();
  const { allows } = useRemoteClient();
  const setup = primary !== null && allows('settings');
  const attention = useSetupAttention(setup ? primary.id : null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsId = useId();
  const detailsChipRef = useRef<HTMLButtonElement>(null);
  const branchChip = primary && current && (
    <ChatBranch conversationId={conversationId} branch={current} checkoutBranch={branch} />
  );
  const placeMenu = primary && showsPlaceMenu(workspace, branch) && (
    <WorkPlaceMenu conversationId={conversationId} projectId={primary.id} checkoutBranch={branch} />
  );
  const setupChip = setup && <AgentSetup key={primary.id} repos={repos} labelled />;
  const hasDetails = phone ? Boolean(branchChip) || Boolean(placeMenu) || setup : setup;
  const people = (
    <>
      {fresh && <RunsOnChip conversationId={conversationId} projectId={primary?.id ?? null} />}
      <TalkToChip conversationId={conversationId} />
    </>
  );
  useDefaultSpark(conversationId);
  const closeDetails = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!detailsOpen || event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    setDetailsOpen(false);
    detailsChipRef.current?.focus();
  };

  if (hasDetails) {
    return (
      <ProjectFolders
        conversationId={conversationId}
        repos={repos}
        popover={popover}
        details={{
          id: detailsId,
          open: detailsOpen,
          showProject: !phone || fresh,
          onKeyDown: closeDetails,
          items: (
            <>
              {phone && branchChip}
              {phone && placeMenu}
              {setupChip}
            </>
          ),
        }}
      >
        {!phone && branchChip}
        {!phone && placeMenu}
        {people}
        <DetailsChip
          chipRef={detailsChipRef}
          open={detailsOpen}
          controls={detailsId}
          attention={attention && !detailsOpen}
          onToggle={() => setDetailsOpen((open) => !open)}
        />
        {suggestion}
      </ProjectFolders>
    );
  }

  if (phone) {
    return (
      <ProjectFolders conversationId={conversationId} repos={repos} popover={popover}>
        {people}
        {suggestion}
      </ProjectFolders>
    );
  }

  return (
    <ProjectFolders conversationId={conversationId} repos={repos} popover={popover}>
      {branchChip}
      {placeMenu}
      {people}
      {setupChip}
      {suggestion}
    </ProjectFolders>
  );
}
