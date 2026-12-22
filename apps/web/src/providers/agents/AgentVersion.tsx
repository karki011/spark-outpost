import { useRef, useState } from 'react';
import {
  agentInstallActive,
  agentRefusalWords,
  type CustomAgent,
  type InstalledAgent,
} from '@spark-outpost/contracts';
import { ArrowUpIcon, CheckIcon, WarnIcon } from '../../ui/icons.tsx';
import { relativeTime } from '../../ui/relative-time.ts';
import { InstallPanel } from './InstallPanel.tsx';
import { installView } from './install-view.ts';
import { installedTitle, versionLine } from './install-words.ts';
import {
  confirmedVersion,
  installError,
  useAgentInstalls,
  useInstallActions,
} from './use-agent-installs.ts';
import { useKeptFocus } from './use-kept-focus.ts';

interface AgentVersionProps {
  agent: CustomAgent;
  installed: InstalledAgent;
}

function VersionMark({ installed }: { installed: InstalledAgent }) {
  if (installed.state === 'missing_file') {
    return (
      <span className="agent-mark warn">
        <WarnIcon />
        Missing file
      </span>
    );
  }
  if (installed.state === 'missing_program') {
    return (
      <span className="agent-mark warn">
        <WarnIcon />
        Needs {installed.method}
      </span>
    );
  }
  if (installed.updateAvailable) {
    return (
      <span className="agent-mark update">
        <ArrowUpIcon />
        Update to {installed.updateAvailable}
      </span>
    );
  }
  return (
    <span className="agent-mark ok">
      <CheckIcon />
      Up to date
    </span>
  );
}

function problemLine(installed: InstalledAgent): string | null {
  if (installed.state === 'missing_file') {
    return 'The installed copy is gone, so chats can’t start it. Reinstall downloads the same version again and checks it.';
  }
  if (installed.state === 'missing_program') {
    return agentRefusalWords(installed.method === 'uvx' ? 'needs_uvx' : 'needs_npx').detail;
  }
  return null;
}

export function AgentVersion({ agent, installed }: AgentVersionProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const installs = useAgentInstalls();
  const actions = useInstallActions();
  const install =
    installs.find((entry) => entry.agentId === agent.id && entry.kind !== 'install') ?? null;
  const view = installView(install, confirming, openedAt);
  const running = install !== null && agentInstallActive(install.state);
  const problem = problemLine(installed);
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
        <VersionMark installed={installed} />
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
      {problem && !running && <p className="agent-refusal">{problem}</p>}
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
          onConfirm={(preview) =>
            actions.start.mutate(
              {
                kind: 'update',
                registryId: installed.registryId,
                agentId: agent.id,
                confirmed: confirmedVersion(preview),
              },
              { onSuccess: () => setConfirming(false) },
            )
          }
        >
          {install && (
            <p className="agent-progress-title ok">
              <CheckIcon />
              <b>{installedTitle(install)}</b>
            </p>
          )}
        </InstallPanel>
      )}
    </div>
  );
}
