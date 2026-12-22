import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  agentInstallActive,
  missingProgramRefusal,
  type AgentRefusal,
  type CustomAgent,
  type InstalledAgent,
} from '@spark-outpost/contracts';
import { installedAgentsKey } from '../../api/agent-installs.ts';
import { ArrowUpIcon, CheckIcon, InfoIcon, WarnIcon } from '../../ui/icons.tsx';
import { relativeTime } from '../../ui/relative-time.ts';
import { InstallPanel } from './InstallPanel.tsx';
import { installView } from './install-view.ts';
import { finishedWords, versionLine, versionMark, type VersionMark } from './install-words.ts';
import { RefusalNote } from './RefusalNote.tsx';
import { installError, useAgentInstalls, useInstallActions } from './use-agent-installs.ts';
import { useKeptFocus } from './use-kept-focus.ts';

interface AgentVersionProps {
  agent: CustomAgent;
  installed: InstalledAgent;
}

const MARK_ICONS = { ok: CheckIcon, warn: WarnIcon, update: ArrowUpIcon, note: InfoIcon };

function Mark({ mark }: { mark: VersionMark }) {
  const Icon = MARK_ICONS[mark.tone];
  return (
    <span className={`agent-mark ${mark.tone}`}>
      <Icon />
      {mark.label}
    </span>
  );
}

function refusalOf({ state, method, updateNote }: InstalledAgent): AgentRefusal | null {
  if (state === 'missing_program' && method !== 'download') return missingProgramRefusal(method);
  return updateNote?.kind === 'refused' ? updateNote.refusal : null;
}

export function AgentVersion({ agent, installed }: AgentVersionProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const installs = useAgentInstalls();
  const actions = useInstallActions();
  const queryClient = useQueryClient();
  const install =
    installs.find((entry) => entry.agentId === agent.id && entry.kind !== 'install') ?? null;
  const view = installView(install, confirming, openedAt);
  const running = install !== null && agentInstallActive(install.state);
  const refusal = refusalOf(installed);
  const finished = install && finishedWords(install, agent);
  useKeptFocus(view, panelRef, actionRef);

  const openConfirm = (open: boolean) => {
    actions.start.reset();
    setConfirming(open);
  };
  const reinstall = () => actions.start.mutate({ kind: 'reinstall', agentId: agent.id });

  return (
    <div className="agent-version">
      <div className="agent-reg-head">
        <span className="agent-reg-text">
          <b>{versionLine(installed)}</b>
          <small>
            {installed.checkedAt
              ? `Checked ${relativeTime(installed.checkedAt)}.`
              : 'Not checked yet.'}{' '}
            Spark checks once a day and never updates on its own.
          </small>
          {installed.signingTeam && <small>Signed by team {installed.signingTeam}</small>}
          {installed.link && (
            <small>
              <a href={installed.link} target="_blank" rel="noreferrer">
                {agent.name}’s website
              </a>
            </small>
          )}
        </span>
        <Mark mark={versionMark(installed, openedAt)} />
        {!running && installed.state === 'missing_file' && (
          <button
            ref={actionRef}
            type="button"
            className="btn primary sm"
            disabled={actions.start.isPending}
            onClick={reinstall}
          >
            Reinstall {installed.version}
          </button>
        )}
        {!running && installed.updateAvailable && (
          <button
            ref={installed.state === 'missing_file' ? undefined : actionRef}
            type="button"
            className="btn line sm"
            aria-expanded={view === 'confirm'}
            onClick={() => openConfirm(view !== 'confirm')}
          >
            Update…
          </button>
        )}
      </div>
      {installed.state === 'missing_file' && !running && (
        <p className="agent-refusal">
          The installed copy is gone, so chats can’t start it. Reinstall downloads the same version
          again and checks it.
        </p>
      )}
      {refusal && !running && (
        <RefusalNote
          refusal={refusal}
          maker={installed.maker ?? agent.name}
          onLookAgain={() => void queryClient.invalidateQueries({ queryKey: installedAgentsKey })}
        />
      )}
      {!view && actions.start.error && (
        <p className="agent-error" role="alert">
          {installError(actions.start.error)}
        </p>
      )}
      {view && (
        <InstallPanel
          ref={panelRef}
          view={view}
          registryId={installed.registryId}
          name={agent.name}
          current={installed.version}
          install={install}
          actions={actions}
          onConfirming={openConfirm}
          onRetry={(failed) => (failed.kind === 'reinstall' ? reinstall() : openConfirm(true))}
          onConfirm={(confirmed) =>
            actions.start.mutate(
              {
                kind: 'update',
                registryId: installed.registryId,
                agentId: agent.id,
                confirmed,
              },
              { onSuccess: () => setConfirming(false) },
            )
          }
        >
          {finished && (
            <>
              <p className={`agent-progress-title ${finished.ok ? 'ok' : 'warn'}`}>
                {finished.ok ? <CheckIcon /> : <WarnIcon />}
                <b>{finished.title}</b>
              </p>
              {finished.next && <p className="agent-failure">{finished.next}</p>}
            </>
          )}
        </InstallPanel>
      )}
    </div>
  );
}
