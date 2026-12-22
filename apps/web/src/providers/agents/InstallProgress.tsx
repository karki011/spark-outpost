import { agentInstallActive, type AgentInstall } from '@spark-outpost/contracts';
import { SpinnerIcon, WarnIcon } from '../../ui/icons.tsx';
import {
  failureWords,
  installingTitle,
  receivedPercent,
  receivedWords,
  stepWords,
} from './install-words.ts';

interface InstallProgressProps {
  install: AgentInstall;
  current?: string | undefined;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onRetry: () => void;
  onDismiss: () => void;
}

function Received({ install }: { install: AgentInstall }) {
  const percent = receivedPercent(install);
  return (
    <>
      <div
        className={percent === null ? 'agent-bar wait' : 'agent-bar'}
        role="progressbar"
        aria-label={`${install.name} download`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        aria-valuetext={receivedWords(install)}
      >
        <span style={{ width: `${percent ?? 100}%` }} />
      </div>
      <span className="note agent-received" aria-hidden="true">
        {receivedWords(install)}
      </span>
    </>
  );
}

export function InstallProgress({
  install,
  current,
  busy,
  error,
  onCancel,
  onRetry,
  onDismiss,
}: InstallProgressProps) {
  const failure = failureWords(install);
  const active = agentInstallActive(install.state);
  const step = stepWords(install.state);
  return (
    <div className="agent-progress">
      {active && (
        <>
          <p className="agent-progress-title">
            <SpinnerIcon />
            <b>{installingTitle(install)}</b>
            <span aria-hidden="true">{step}</span>
          </p>
          {install.state === 'downloading' && <Received install={install} />}
          <p className="note">You can leave this page. Spark keeps going.</p>
        </>
      )}
      {failure && (
        <>
          <p className="agent-progress-title bad">
            <WarnIcon />
            <b>{failure.title}</b>
          </p>
          <p className="agent-failure">
            {failure.message} {failure.next}
          </p>
          {current && install.kind === 'update' && (
            <p className="note">You still have {current}. Nothing changed.</p>
          )}
        </>
      )}
      {error && (
        <p className="agent-error" role="alert">
          {error}
        </p>
      )}
      <div className="agent-form-actions">
        {active ? (
          <button type="button" className="btn line sm" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        ) : (
          <>
            <button type="button" className="btn ghost sm" disabled={busy} onClick={onDismiss}>
              Dismiss
            </button>
            <button type="button" className="btn primary sm" disabled={busy} onClick={onRetry}>
              Try again
            </button>
          </>
        )}
      </div>
    </div>
  );
}
