import { useState } from 'react';
import {
  customAgentReady,
  type CustomAgent,
  type CustomAgentAuthMethod,
} from '@spark-outpost/contracts';
import { createCustomAgentsApi } from '../../api/custom-agents.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { TerminalPanel } from '../../terminal/TerminalPanel.tsx';
import { CheckIcon, WarnIcon, XIcon } from '../../ui/icons.tsx';
import { failedTest, needsSignIn, offerLine } from './agent-status.ts';
import { StartChatButton, type StartAgentChat } from './StartChatButton.tsx';
import type { AgentActions } from './use-agent-actions.ts';

interface AgentTestSectionProps {
  agent: CustomAgent;
  actions: AgentActions;
  onStartChat?: StartAgentChat | undefined;
}

function Line({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className={ok ? 'agent-check ok' : 'agent-check bad'}>
      {ok ? <CheckIcon /> : <XIcon />}
      <span>{children}</span>
    </li>
  );
}

function signInMethods(agent: CustomAgent): readonly CustomAgentAuthMethod[] {
  const methods = agent.probe?.auth ?? [];
  const terminal = methods.find((method) => method.type === 'terminal');
  return terminal ? [terminal] : methods;
}

interface SignInLineProps {
  agent: CustomAgent;
  onSignIn: (method: CustomAgentAuthMethod) => void;
}

function SignInLine({ agent, onSignIn }: SignInLineProps) {
  const methods = signInMethods(agent);
  return (
    <li className="agent-check warn">
      <WarnIcon />
      <span>
        <b>Needs sign-in.</b>{' '}
        {methods.length > 0
          ? agent.lastTest?.message
          : `${agent.name} offers no way to do it here. Sign in the way its own docs say, or add its key under Environment, then test again.`}
      </span>
      {methods.map((method) => (
        <button
          key={method.id}
          type="button"
          className="btn line sm"
          onClick={() => onSignIn(method)}
        >
          {method.name && method.name !== 'Log in' ? method.name : `Log in to ${agent.name}`}
        </button>
      ))}
    </li>
  );
}

export function AgentTestSection({ agent, actions, onStartChat }: AgentTestSectionProps) {
  const customAgentsApi = usePlaceApi(createCustomAgentsApi);
  const [terminal, setTerminal] = useState<string | null>(null);
  const testing = actions.test.isPending;
  const signingIn = actions.signIn.isPending;
  const settled = !testing && !signingIn;
  const failure = failedTest(agent);
  const signedOut = needsSignIn(agent);
  const offers = offerLine(agent);
  const onTest = () => {
    actions.signIn.reset();
    actions.test.mutate(agent.id);
  };
  const onSignIn = (method: CustomAgentAuthMethod) => {
    if (method.type === 'terminal') {
      setTerminal(method.id);
      return;
    }
    actions.test.reset();
    actions.signIn.mutate(method.id);
  };

  return (
    <div className="agent-test" aria-busy={!settled}>
      <ul className="agent-checks" aria-live="polite">
        {testing && <li className="agent-check">Starting {agent.name}…</li>}
        {signingIn && (
          <li className="agent-check">
            <span>
              Signing in to {agent.name}… Finish in the browser window if {agent.name} opens one.
            </span>
            <button type="button" className="btn line sm" onClick={actions.cancelSignIn}>
              Cancel
            </button>
          </li>
        )}
        {settled && failure && <Line ok={false}>{failure}</Line>}
        {settled && !failure && agent.probe && <Line ok>Started and answered ACP</Line>}
        {settled && signedOut && <SignInLine agent={agent} onSignIn={onSignIn} />}
        {settled && !failure && offers && <Line ok>{offers}</Line>}
        {settled && !agent.probe && !failure && !signedOut && (
          <li className="agent-check">Not tested yet.</li>
        )}
      </ul>
      {actions.testError && (
        <p className="agent-error" role="alert">
          {actions.testError}
        </p>
      )}
      {terminal && (
        <TerminalPanel
          compact
          provider="acp"
          providerName={agent.name}
          step="login"
          start={() => customAgentsApi.signIn(agent.id, terminal)}
          onCheckAgain={onTest}
          onDismiss={() => {
            setTerminal(null);
            onTest();
          }}
        />
      )}
      <div className="agent-form-actions">
        <button type="button" className="btn line sm" disabled={!settled} onClick={onTest}>
          {testing ? 'Testing…' : 'Test again'}
        </button>
        {onStartChat && settled && !failure && customAgentReady(agent) && (
          <StartChatButton agentId={agent.id} onStartChat={onStartChat} />
        )}
      </div>
      {agent.source === 'command' && (
        <p className="note">
          If it doesn’t answer, Spark says why: not found, can’t run, or started but didn’t speak
          ACP (often a missing acp argument).
        </p>
      )}
    </div>
  );
}
