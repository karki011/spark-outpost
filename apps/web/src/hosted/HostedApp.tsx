import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { HostedMe } from '@spark-outpost/contracts';
import { ApiError } from '../api/client.ts';
import { useFirstContent } from '../app/first-content.ts';
import { SparkRunView, type NewRunProps } from '../spark-run/SparkRunPage.tsx';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import type { Target } from '../spark-run/targets.ts';
import { AgentAccessPage } from './AgentAccessPage.tsx';
import { AppConnectPage } from './AppConnectPage.tsx';
import { appConnectRequestId, createHostedApi, hostedKeys, SIGN_IN_PATH } from './hosted-api.ts';
import { HostedRunBody, useHostedCanAct } from './HostedRunBody.tsx';
import { ManageNav, type ManageSection } from './ManageNav.tsx';
import { NewRunPanel, type StartedRun } from './NewRunPanel.tsx';
import { ProvidersPage } from './ProvidersPage.tsx';
import { useWindowFocused } from './use-window-focused.ts';
import '../app/navigation-controls.css';
import './hosted.css';
import './hosted-manage.css';

const hostedApi = apiFor(LOCAL_CONNECTION, createHostedApi);

const NO_PROJECTS: readonly { id: string; name: string }[] = [];

function startedTarget({ id, title }: StartedRun): Target {
  return {
    conversationId: id,
    workItemId: null,
    title,
    chatTitle: title,
    status: 'queued',
    archived: false,
    tags: [],
    run: null,
  };
}

function NewRun({ onClose, onOpened }: NewRunProps) {
  return <NewRunPanel onClose={onClose} onStarted={(run) => onOpened(startedTarget(run))} />;
}

const runBody = (target: Target) => <HostedRunBody conversationId={target.conversationId} />;

function needsSignIn(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

function SignedOut() {
  return (
    <main className="hosted-out" aria-labelledby="hosted-out-title">
      <h1 id="hosted-out-title">You’re signed out</h1>
      <p>Sign in again to see Spark Run.</p>
      <a className="btn primary" href={SIGN_IN_PATH}>
        Sign in
      </a>
    </main>
  );
}

function visibleSection(section: ManageSection, role: HostedMe['role']): ManageSection {
  if (!role) return 'runs';
  if (section === 'providers' && role !== 'admin') return 'runs';
  return section;
}

export function HostedApp() {
  const connectRequest = appConnectRequestId(window.location.pathname);
  if (connectRequest) return <AppConnectPage requestId={connectRequest} />;
  return <HostedRuns />;
}

function HostedRuns() {
  const client = useQueryClient();
  const [signedOut, setSignedOut] = useState(false);
  const [section, setSection] = useState<ManageSection>('runs');
  const me = useQuery({ queryKey: hostedKeys.me, queryFn: hostedApi.me, enabled: !signedOut });
  const signOut = useMutation({
    mutationFn: hostedApi.signOut,
    onSuccess: () => {
      setSignedOut(true);
      client.clear();
    },
  });
  const focused = useWindowFocused();
  useFirstContent(true);

  if (signedOut) return <SignedOut />;
  const name = me.data?.name ?? me.data?.email ?? null;
  const role = me.data?.role ?? null;
  const shownSection = visibleSection(section, role);
  const email = me.data?.name ? me.data.email : null;
  return (
    <div className="hosted">
      <header className="hosted-bar">
        <span className="hosted-brand">Spark Outpost</span>
        {name && (
          <p className="hosted-who">
            <span className="hosted-label">Signed in as</span>
            <span className="hosted-name" title={email ? `${name} (${email})` : name}>
              {name}
            </span>
            {email && (
              <span className="hosted-email" title={email}>
                {email}
              </span>
            )}
          </p>
        )}
        <button
          type="button"
          className="btn line sm"
          disabled={signOut.isPending}
          onClick={() => signOut.mutate()}
        >
          Sign out
        </button>
      </header>
      {signOut.isError && !needsSignIn(signOut.error) && (
        <p className="hosted-error" role="alert">
          Could not sign out: {signOut.error.message}
        </p>
      )}
      <div className="hm">
        {role && me.data && (
          <ManageNav
            sparkName={me.data.sparkName}
            role={role}
            value={shownSection}
            onChange={setSection}
          />
        )}
        {shownSection === 'providers' && <ProvidersPage />}
        {shownSection === 'agents' && <AgentAccessPage />}
        {shownSection === 'runs' && (
          <SparkRunView
            projects={NO_PROJECTS}
            clockRunning={focused}
            NewRun={NewRun}
            runBody={runBody}
            useCanChange={useHostedCanAct}
          />
        )}
      </div>
    </div>
  );
}
