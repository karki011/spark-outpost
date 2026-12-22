import { useState } from 'react';
import {
  customAgentReady,
  type CustomAgent,
  type CustomAgentTestResult,
} from '@spark-outpost/contracts';
import { customAgentsApi } from '../../api/custom-agents.ts';
import { TerminalPanel } from '../../terminal/TerminalPanel.tsx';
import { CheckIcon, WarnIcon, XIcon } from '../../ui/icons.tsx';
import { needsSignIn, offerLine } from './agent-status.ts';
import { StartChatButton, type StartAgentChat } from './StartChatButton.tsx';

interface AgentTestSectionProps {
  agent: CustomAgent;
  result: CustomAgentTestResult | null;
  testing: boolean;
  error: string | null;
  onTest: () => void;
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

export function AgentTestSection({
  agent,
  result,
  testing,
  error,
  onTest,
  onStartChat,
}: AgentTestSectionProps) {
  const [signing, setSigning] = useState<string | null>(null);
  const failed = result && !result.ok && result.problem !== 'needs_sign_in';
  const signedOut = needsSignIn(agent);
  const signIn = signedOut
    ? (agent.probe?.auth.find((method) => method.type === 'terminal') ?? null)
    : null;
  const fromRegistry = agent.source === 'registry';
  const offers = offerLine(agent);

  return (
    <div className="agent-test" aria-busy={testing}>
      <ul className="agent-checks" aria-live="polite">
        {testing && <li className="agent-check">Starting {agent.name}…</li>}
        {!testing && failed && <Line ok={false}>{result.message}</Line>}
        {!testing && !failed && agent.probe && <Line ok>Started and answered ACP</Line>}
        {!testing && signIn && (
          <li className="agent-check warn">
            <WarnIcon />
            <span>Needs sign-in</span>
            <button type="button" className="btn line sm" onClick={() => setSigning(signIn.id)}>
              {signIn.name && signIn.name !== 'Log in' ? signIn.name : `Log in to ${agent.name}`}
            </button>
          </li>
        )}
        {!testing && signedOut && !signIn && (
          <li className="agent-check warn">
            <WarnIcon />
            <span>
              Needs sign-in, which {agent.name} doesn’t offer in a terminal. Sign in the way its own
              docs say, or add its key under Environment, then test again.
            </span>
          </li>
        )}
        {!testing && !failed && offers && <Line ok>{offers}</Line>}
        {!testing && !agent.probe && !failed && <li className="agent-check">Not tested yet.</li>}
      </ul>
      {error && (
        <p className="agent-error" role="alert">
          {error}
        </p>
      )}
      {signing && (
        <TerminalPanel
          compact
          provider="acp"
          providerName={agent.name}
          step="login"
          start={() => customAgentsApi.signIn(agent.id, signing)}
          onCheckAgain={onTest}
          onDismiss={() => {
            setSigning(null);
            onTest();
          }}
        />
      )}
      <div className="agent-form-actions">
        <button type="button" className="btn line sm" disabled={testing} onClick={onTest}>
          {testing ? 'Testing…' : 'Test again'}
        </button>
        {onStartChat && !testing && !failed && customAgentReady(agent) && (
          <StartChatButton agentId={agent.id} onStartChat={onStartChat} />
        )}
      </div>
      {!fromRegistry && (
        <p className="note">
          If it doesn’t answer, Spark says why: not found, can’t run, or started but didn’t speak
          ACP (often a missing acp argument).
        </p>
      )}
    </div>
  );
}
