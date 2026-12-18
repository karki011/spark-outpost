import '../ship/github-card.css';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SLACKCLI_SIGN_IN_COMMAND, type SlackcliStatus } from '@spark-outpost/contracts';
import { ConnectorCard } from '../connectors/ConnectorCard.tsx';
import { copyButtonText, useCopyFeedback } from '../ui/use-copy-feedback.ts';
import { slackcliApi, slackcliKeys } from './slackcli-api.ts';
import { SLACKCLI_DESCRIPTION, slackcliLine, slackcliStep } from './slackcli-model.ts';

const SIGNING_IN_POLL_MS = 2000;

function SignInSteps({ status, again }: { status: SlackcliStatus; again: boolean }) {
  const { state, copy } = useCopyFeedback();
  const queryClient = useQueryClient();
  const signIn = useMutation({
    mutationFn: slackcliApi.signIn,
    onSuccess: (next) => queryClient.setQueryData(slackcliKeys.status, next),
  });
  return (
    <>
      <p>
        {again ? 'Your Slack sign-in ended. ' : ''}
        <b>Sign in to Slack</b> opens a browser window from slackcli. Sign in there as you normally
        do; Spark never sees your Slack sign-in.
      </p>
      {status.signInFailed && (
        <p className="gh-err" role="alert">
          The sign-in did not finish. Try again, or run the command below in Terminal.
        </p>
      )}
      <div className="cx-actions">
        <button
          type="button"
          className="btn sm"
          onClick={() => signIn.mutate()}
          disabled={status.signingIn || signIn.isPending}
        >
          {status.signingIn ? 'Waiting for the browser…' : 'Sign in to Slack'}
        </button>
        <button
          type="button"
          className="btn line sm"
          onClick={() => queryClient.invalidateQueries({ queryKey: slackcliKeys.status })}
        >
          Check again
        </button>
      </div>
      <p className="tk-field-help">
        Or run <code>{SLACKCLI_SIGN_IN_COMMAND}</code> in Terminal.{' '}
        <button
          type="button"
          className="btn ghost xs"
          onClick={() => copy(SLACKCLI_SIGN_IN_COMMAND)}
        >
          {copyButtonText(state)} command
        </button>
      </p>
    </>
  );
}

function UpdateNotice({ status }: { status: SlackcliStatus }) {
  const queryClient = useQueryClient();
  const update = useMutation({
    mutationFn: slackcliApi.update,
    onSuccess: (next) => queryClient.setQueryData(slackcliKeys.status, next),
  });
  if (!status.updateAvailable) return null;
  return (
    <>
      <p className="gh-state warn">
        slackcli {status.installedVersion} is installed; Spark works with {status.version}.
        {status.installedBySpark ? '' : ' Run slackcli update in Terminal to update your copy.'}
      </p>
      {status.installedBySpark && (
        <div className="cx-actions">
          <button
            type="button"
            className="btn sm"
            onClick={() => update.mutate()}
            disabled={update.isPending}
          >
            {update.isPending ? 'Updating…' : 'Update slackcli'}
          </button>
        </div>
      )}
      {update.error && (
        <p className="gh-err" role="alert">
          {update.error.message}
        </p>
      )}
    </>
  );
}

function Body({ status }: { status: SlackcliStatus }) {
  const queryClient = useQueryClient();
  const store = (next: SlackcliStatus) => queryClient.setQueryData(slackcliKeys.status, next);
  const install = useMutation({ mutationFn: slackcliApi.install, onSuccess: store });
  const remove = useMutation({ mutationFn: slackcliApi.remove, onSuccess: store });
  const step = slackcliStep(status);
  const failed = install.error ?? remove.error;
  return (
    <div className="cx-body">
      <p>{SLACKCLI_DESCRIPTION}</p>
      <p>
        slackcli is an unofficial tool, not made by Slack or Spark. It signs in as you and can see
        everything your Slack account can, so check your company&rsquo;s rules first. Spark asks
        before an agent sends or changes anything, and there are no live @mention alerts.
      </p>
      {step === 'install' &&
        (status.installable ? (
          <div className="cx-actions">
            <button
              type="button"
              className="btn sm"
              onClick={() => install.mutate()}
              disabled={install.isPending}
            >
              {install.isPending ? 'Installing…' : 'Install slackcli'}
            </button>
          </div>
        ) : (
          <p>
            Spark has no slackcli download for this computer. Install it yourself and Spark finds
            it.
          </p>
        ))}
      {step === 'install' && status.installable && (
        <p className="tk-field-help">
          Downloads version {status.version} from GitHub (about 70 MB), checks it against a known
          checksum and puts it in <code>~/.local/bin</code>, where agents can run it.
        </p>
      )}
      {(step === 'sign_in' || step === 'sign_in_again') && (
        <SignInSteps status={status} again={step === 'sign_in_again'} />
      )}
      <UpdateNotice status={status} />
      {step === 'ready' && (
        <p className="gh-state ok">Agents can use Slack. Ask a chat what you missed.</p>
      )}
      {status.workspaces.length > 1 && (
        <p>
          Signed-in workspaces:{' '}
          {status.workspaces
            .map((workspace) =>
              workspace.isDefault ? `${workspace.name} (default)` : workspace.name,
            )
            .join(', ')}
          . Tell the agent which one to use; without a name it uses the default.
        </p>
      )}
      {step === 'unreachable' && <p className="gh-state warn">{slackcliLine(status)}</p>}
      {failed && (
        <p className="gh-err" role="alert">
          {failed.message}
        </p>
      )}
      {status.path && (
        <p className="tk-field-help">
          {status.installedBySpark ? 'Installed by Spark at' : 'Found at'}{' '}
          <code>{status.path}</code>
        </p>
      )}
      {status.installedBySpark && (
        <div className="cx-actions">
          <button
            type="button"
            className="btn ghost sm danger"
            onClick={() => remove.mutate()}
            disabled={remove.isPending}
          >
            Remove slackcli
          </button>
        </div>
      )}
    </div>
  );
}

export function SlackcliCard({
  icon,
  open,
  onToggle,
}: {
  icon: ReactNode;
  open: boolean;
  onToggle: () => void;
}) {
  const status = useQuery({
    queryKey: slackcliKeys.status,
    queryFn: slackcliApi.status,
    refetchInterval: (query) => (query.state.data?.signingIn ? SIGNING_IN_POLL_MS : false),
  });
  const ready = status.data ? slackcliStep(status.data) === 'ready' : false;
  return (
    <ConnectorCard
      connectorId="slackcli"
      name="Slack (slackcli)"
      icon={icon}
      status={status.data ? slackcliLine(status.data) : SLACKCLI_DESCRIPTION}
      badge={status.isPending ? 'checking' : ready ? 'connected' : null}
      open={open}
      onToggle={onToggle}
    >
      {status.isError && <p className="gh-err">{status.error.message}</p>}
      {status.data && <Body status={status.data} />}
    </ConnectorCard>
  );
}
