import '../ship/github-card.css';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SlackcliStatus } from '@spark-outpost/contracts';
import { ConnectorCard } from '../connectors/ConnectorCard.tsx';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { InfoTip } from '../ui/InfoTip.tsx';
import { copyButtonText, useCopyFeedback } from '../ui/use-copy-feedback.ts';
import { createSlackcliApi, slackcliKeys } from './slackcli-api.ts';
import {
  SLACKCLI_DESCRIPTION,
  signInCommand,
  slackcliLine,
  slackcliStep,
} from './slackcli-model.ts';

const SIGNING_IN_POLL_MS = 2000;

const ABOUT =
  'slackcli is not made by Slack or Spark. It signs in as you and can see everything your Slack account can, so check your company’s rules first. Spark asks before an agent sends or changes anything. There are no live @mention alerts.';
const ABOUT_SIGN_IN =
  'slackcli opens its own browser window. Sign in there as you normally do; every workspace you are signed in to is added. Spark never sees your Slack sign-in.';

function SignInSteps({ status, again }: { status: SlackcliStatus; again: boolean }) {
  const { state, copy } = useCopyFeedback();
  const queryClient = useQueryClient();
  const slackcliApi = usePlaceApi(createSlackcliApi);
  const signIn = useMutation({
    mutationFn: slackcliApi.signIn,
    onSuccess: (next) => queryClient.setQueryData(slackcliKeys.status, next),
  });
  return (
    <>
      {again && <p className="gh-state warn">Your Slack sign-in ended.</p>}
      <div className="cx-actions">
        <button
          type="button"
          className="btn primary sm"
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
        <InfoTip topic="signing in to Slack" text={ABOUT_SIGN_IN} />
      </div>
      {signIn.error && (
        <p className="gh-err" role="alert">
          {signIn.error.message}
        </p>
      )}
      {status.signInFailed && (
        <>
          <p className="gh-err" role="alert">
            The sign-in did not finish. Try again, or run <code>{signInCommand(status.path)}</code>{' '}
            in Terminal.
          </p>
          <div className="cx-actions">
            <button
              type="button"
              className="btn line sm"
              onClick={() => copy(signInCommand(status.path))}
            >
              {copyButtonText(state)} command
            </button>
          </div>
        </>
      )}
    </>
  );
}

function UpdateNotice({ status }: { status: SlackcliStatus }) {
  const queryClient = useQueryClient();
  const slackcliApi = usePlaceApi(createSlackcliApi);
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
            className="btn primary sm"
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

function installTip(status: SlackcliStatus): string {
  return `Downloads slackcli ${status.version} from GitHub (about 70 MB), checks it against a known checksum and puts it in ~/.local/bin, where agents can run it.`;
}

function foundTip(status: SlackcliStatus): string {
  const where = `${status.installedBySpark ? 'Installed by Spark at' : 'Found at'} ${status.path}`;
  const version = status.installedVersion ? `, version ${status.installedVersion}` : '';
  const many =
    status.workspaces.length > 1
      ? ' Tell the agent which workspace to use; without a name it uses the default.'
      : '';
  return `${where}${version}.${many}`;
}

function workspaceNames(status: SlackcliStatus): string {
  return status.workspaces
    .map((workspace) => (workspace.isDefault ? `${workspace.name} (default)` : workspace.name))
    .join(', ');
}

function Body({ status }: { status: SlackcliStatus }) {
  const queryClient = useQueryClient();
  const slackcliApi = usePlaceApi(createSlackcliApi);
  const store = (next: SlackcliStatus) => queryClient.setQueryData(slackcliKeys.status, next);
  const install = useMutation({ mutationFn: slackcliApi.install, onSuccess: store });
  const remove = useMutation({ mutationFn: slackcliApi.remove, onSuccess: store });
  const step = slackcliStep(status);
  const failed = install.error ?? remove.error;
  return (
    <div className="cx-body">
      <p>
        {SLACKCLI_DESCRIPTION} <InfoTip topic="slackcli" text={ABOUT} />
      </p>
      {step === 'install' &&
        (status.installable ? (
          <div className="cx-actions">
            <button
              type="button"
              className="btn primary sm"
              onClick={() => install.mutate()}
              disabled={install.isPending}
            >
              {install.isPending ? 'Installing…' : 'Install slackcli'}
            </button>
            <InfoTip topic="installing slackcli" text={installTip(status)} />
          </div>
        ) : (
          <p>Spark has no slackcli download for this computer.</p>
        ))}
      {(step === 'sign_in' || step === 'sign_in_again') && (
        <SignInSteps status={status} again={step === 'sign_in_again'} />
      )}
      <UpdateNotice status={status} />
      {step === 'ready' && (
        <p className="gh-state ok">
          {status.workspaces.length > 1
            ? `Agents can use Slack: ${workspaceNames(status)}`
            : 'Agents can use Slack'}{' '}
          <InfoTip topic="this slackcli" text={foundTip(status)} />
        </p>
      )}
      {step === 'unreachable' && <p className="gh-state warn">{slackcliLine(status)}</p>}
      {failed && (
        <p className="gh-err" role="alert">
          {failed.message}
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
            Uninstall slackcli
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
  const slackcliApi = usePlaceApi(createSlackcliApi);
  const status = useQuery({
    queryKey: slackcliKeys.status,
    queryFn: slackcliApi.status,
    refetchInterval: (query) => (query.state.data?.signingIn ? SIGNING_IN_POLL_MS : false),
  });
  const ready = status.data ? slackcliStep(status.data) === 'ready' : false;
  return (
    <ConnectorCard
      connectorId="slackcli"
      name="Slack"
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
