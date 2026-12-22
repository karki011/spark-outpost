import { useRef } from 'react';
import {
  agentRefusalWords,
  sameAgentVersion,
  type AgentInstall,
  type CustomAgent,
  type RegistryAgent,
} from '@spark-outpost/contracts';
import { ArrowUpIcon, CheckIcon, InfoIcon } from '../../ui/icons.tsx';
import { AgentIcon, savedAgentIcon } from './AgentIcon.tsx';
import { InstallNextSteps } from './InstallNextSteps.tsx';
import { InstallPanel } from './InstallPanel.tsx';
import { installView } from './install-view.ts';
import { registryFacts } from './install-words.ts';
import { RefusalNote } from './RefusalNote.tsx';
import type { StartAgentChat } from './StartChatButton.tsx';
import { useInstallActions } from './use-agent-installs.ts';
import { useKeptFocus } from './use-kept-focus.ts';
import { useRegistryIcon } from './use-registry-agents.ts';
import { useSeen } from './use-seen.ts';

interface RegistryRowProps {
  entry: RegistryAgent;
  install: AgentInstall | null;
  saved: CustomAgent | null;
  openedAt: number;
  confirming: boolean;
  onConfirming: (open: boolean) => void;
  onOpenAgent: (agentId: string) => void;
  onStartChat?: StartAgentChat | undefined;
  onLookAgain: () => void;
}

export function RegistryRow({
  entry,
  install,
  saved,
  openedAt,
  confirming,
  onConfirming,
  onOpenAgent,
  onStartChat,
  onLookAgain,
}: RegistryRowProps) {
  const rowRef = useRef<HTMLLIElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const icon = useRegistryIcon(entry.registryId, useSeen(rowRef) && entry.hasIcon);
  const actions = useInstallActions();
  const { installed, refusal } = entry;
  const shown = installView(install, confirming && !installed, openedAt);
  const view = shown === 'done' && !saved ? null : shown;
  const maker = entry.maker ?? entry.name;
  const newer = installed !== null && !sameAgentVersion(installed.version, entry.version);
  useKeptFocus(view, panelRef, actionRef);

  const openConfirm = (open: boolean) => {
    actions.start.reset();
    onConfirming(open);
  };
  const src = icon ? `data:image/png;base64,${icon}` : saved && savedAgentIcon(saved);

  return (
    <li ref={rowRef} className="agent-reg" data-registry-id={entry.registryId}>
      <div className="agent-reg-head">
        <AgentIcon name={entry.name} src={src} size={32} />
        <span className="agent-reg-text">
          <b>{entry.name}</b>
          <small>{registryFacts(entry)}</small>
          {entry.description && <small className="agent-reg-about">{entry.description}</small>}
        </span>
        {installed ? (
          <>
            {installed.updateAvailable ? (
              <span className="agent-mark update">
                <ArrowUpIcon />
                Update to {installed.updateAvailable}
              </span>
            ) : (
              <span className="agent-mark ok">
                <CheckIcon />
                {newer ? `${installed.version} installed` : 'Installed'}
              </span>
            )}
            <button
              ref={actionRef}
              type="button"
              className="btn line sm"
              aria-label={`Open ${entry.name}`}
              onClick={() => onOpenAgent(installed.agentId)}
            >
              Open
            </button>
          </>
        ) : refusal ? (
          <span className="agent-mark">
            <InfoIcon />
            {agentRefusalWords(refusal.code).label}
          </span>
        ) : (
          view !== 'progress' && (
            <button
              ref={actionRef}
              type="button"
              className="btn line sm"
              aria-label={`Install… ${entry.name}`}
              aria-expanded={view === 'confirm'}
              onClick={() => openConfirm(view !== 'confirm')}
            >
              Install…
            </button>
          )
        )}
      </div>
      {refusal && (!installed || newer) && (
        <RefusalNote refusal={refusal} maker={maker} onLookAgain={onLookAgain} />
      )}
      {view && (
        <InstallPanel
          ref={panelRef}
          view={view}
          registryId={entry.registryId}
          name={entry.name}
          install={install}
          actions={actions}
          onConfirming={openConfirm}
          onRetry={() => openConfirm(true)}
          onConfirm={(confirmed) =>
            actions.start.mutate(
              { kind: 'install', registryId: entry.registryId, confirmed },
              { onSuccess: () => onConfirming(false) },
            )
          }
        >
          {install && saved && (
            <InstallNextSteps
              install={install}
              agent={saved}
              onStartChat={onStartChat}
              onOpen={() => onOpenAgent(saved.id)}
              onDismiss={() => actions.dismiss.mutate(install.id)}
            />
          )}
        </InstallPanel>
      )}
    </li>
  );
}
