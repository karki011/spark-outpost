import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AgentInstallPreview, ConfirmedAgent } from '@spark-outpost/contracts';
import { createAgentInstallsApi, installPreviewKey } from '../../api/agent-installs.ts';
import { formatBytes } from '../../api/attachments.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { DownloadIcon } from '../../ui/icons.tsx';
import { copyButtonText, useCopyFeedback } from '../../ui/use-copy-feedback.ts';
import { formatArgs } from './command-line.ts';
import { packageWarning } from './install-words.ts';
import { RefusalNote } from './RefusalNote.tsx';
import { installError } from './use-agent-installs.ts';

interface InstallConfirmProps {
  registryId: string;
  name: string;
  current?: string | undefined;
  starting: boolean;
  startError: unknown;
  onConfirm: (confirmed: ConfirmedAgent) => void;
  onCancel: () => void;
}

function Checksum({ sha256 }: { sha256: string }) {
  const { state, copy } = useCopyFeedback();
  return (
    <span className="agent-hash">
      <code>{sha256}</code>
      <button
        type="button"
        className="btn line xs"
        aria-label={state === 'idle' ? 'Copy the sha256' : undefined}
        onClick={() => copy(sha256)}
      >
        <span aria-live="polite">{copyButtonText(state)}</span>
      </button>
    </span>
  );
}

function PreviewFacts({ preview }: { preview: AgentInstallPreview }) {
  const env = Object.entries(preview.env);
  return (
    <dl className="conn-details agent-facts">
      {preview.address && (
        <>
          <dt>Downloads from</dt>
          <dd>
            <b>{preview.host}</b>
            <small className="note">{preview.address}</small>
          </dd>
          <dt>Size</dt>
          <dd>{preview.sizeBytes === null ? 'Size not given' : formatBytes(preview.sizeBytes)}</dd>
        </>
      )}
      {preview.sha256 && (
        <>
          <dt>sha256</dt>
          <dd>
            <Checksum sha256={preview.sha256} />
          </dd>
        </>
      )}
      {preview.package && (
        <>
          <dt>Package</dt>
          <dd>
            <code>{preview.package}</code>
          </dd>
        </>
      )}
      {preview.savedIn && (
        <>
          <dt>Saved in</dt>
          <dd>
            <code>{preview.savedIn}</code>
          </dd>
        </>
      )}
      <dt>Runs</dt>
      <dd>
        <code>{formatArgs(preview.runs)}</code>
      </dd>
      {env.length > 0 && (
        <>
          <dt>Environment</dt>
          <dd>
            {env.map(([key, value]) => (
              <code key={key} className="agent-env-fact">
                {key}={value}
              </code>
            ))}
          </dd>
        </>
      )}
      <dt>License</dt>
      <dd>
        {preview.licenseLink ? (
          <a href={preview.licenseLink} target="_blank" rel="noreferrer">
            {preview.license ?? 'Read the license'}
          </a>
        ) : (
          (preview.license ?? 'Not given')
        )}
      </dd>
      {preview.signingTeam && (
        <>
          <dt>Signed by</dt>
          <dd>Team {preview.signingTeam}, in the copy you have</dd>
        </>
      )}
    </dl>
  );
}

export function InstallConfirm({
  registryId,
  name,
  current,
  starting,
  startError,
  onConfirm,
  onCancel,
}: InstallConfirmProps) {
  const titleId = useId();
  const agentInstallsApi = usePlaceApi(createAgentInstallsApi);
  const query = useQuery({
    queryKey: installPreviewKey(registryId),
    queryFn: () => agentInstallsApi.preview(registryId),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const preview = query.data;
  const refusal = preview?.refusal ?? null;
  const confirm = preview?.confirm ?? null;
  const warning = packageWarning(preview?.method ?? null);
  const verb = current ? 'Update' : 'Install';
  const title = preview
    ? `${verb} ${name}${current ? ' to' : ''} ${preview.version}?`
    : `${verb} ${name}?`;
  const problem = installError(startError);
  return (
    <section aria-labelledby={titleId} aria-busy={query.isFetching}>
      <h5 id={titleId}>{title}</h5>
      {query.isPending && (
        <p className="note" role="status">
          Getting the details…
        </p>
      )}
      {query.isError && (
        <p className="agent-error" role="alert">
          Spark couldn’t get the details. {installError(query.error)}
        </p>
      )}
      {refusal && <RefusalNote refusal={refusal} maker={preview?.maker ?? name} />}
      {preview && !refusal && (
        <>
          <PreviewFacts preview={preview} />
          {warning && <p className="agent-warning">{warning}</p>}
          <p className="note">
            {current
              ? `Spark starts the new version once to test it and keeps ${current} until it passes. Chats using ${name} pick it up on their next message.`
              : `Spark starts ${name} once to test it. You may need your own account with its maker. Spark keeps this version until you choose Update.`}
          </p>
        </>
      )}
      {problem && (
        <p className="agent-error" role="alert">
          {problem}
        </p>
      )}
      <div className="agent-form-actions">
        <button type="button" className="btn line sm" onClick={onCancel}>
          Cancel
        </button>
        {query.isError && (
          <button
            type="button"
            className="btn primary sm"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Try again
          </button>
        )}
        {confirm && !refusal && (
          <button
            type="button"
            className="btn primary sm"
            disabled={starting || query.isFetching}
            onClick={() => onConfirm({ confirm })}
          >
            <DownloadIcon />
            {starting ? 'Starting…' : verb}
          </button>
        )}
      </div>
    </section>
  );
}
