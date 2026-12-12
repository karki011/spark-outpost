import { useState } from 'react';
import type { CustomAgent, CustomAgentTestResult } from '@spark-outpost/contracts';
import { customAgentsApi } from '../../api/custom-agents.ts';
import { TerminalPanel } from '../../terminal/TerminalPanel.tsx';
import { CheckIcon, XIcon } from '../../ui/icons.tsx';
import { needsSignIn, offerLine } from './agent-status.ts';

interface AgentTestSectionProps {
  agent: CustomAgent;
  result: CustomAgentTestResult | null;
  testing: boolean;
  error: string | null;
  onTest: () => void;
}

function Line({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className={ok ? 'agent-check ok' : 'agent-check bad'}>
      {ok ? <CheckIcon /> : <XIcon />}
      <span>{children}</span>
    </li>
  );
}

export function AgentTestSection({ agent, result, testing, error, onTest }: AgentTestSectionProps) {
  const [signing, setSigning] = useState<string | null>(null);
  const failed = result && !result.ok && result.problem !== 'needs_sign_in';
  const signIn = needsSignIn(agent)
    ? (agent.probe?.auth.find((method) => method.type === 'terminal') ?? null)
    : null;
  const offers = offerLine(agent);

  return (
    <div className="agent-test" aria-busy={testing}>
      <ul className="agent-checks" aria-live="polite">
        {testing && <li className="agent-check">Starting {agent.name}…</li>}
        {!testing && failed && <Line ok={false}>{result.message}</Line>}
        {!testing && !failed && agent.probe && <Line ok>Started and answered ACP</Line>}
        {!testing && signIn && (
          <li className="agent-check warn">
            <span>Needs sign-in</span>
            <button type="button" className="btn line sm" onClick={() => setSigning(signIn.id)}>
              {signIn.name && signIn.name !== 'Log in' ? signIn.name : `Log in to ${agent.name}`}
            </button>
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
      </div>
      <p className="note">
        If it doesn’t answer, Spark says why: not found, can’t run, or started but didn’t speak ACP
        (often a missing acp argument).
      </p>
    </div>
  );
}
