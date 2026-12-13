import { useId } from 'react';
import { providerName, type WorkflowAgent } from '@spark-outpost/contracts';
import { requestSettings } from '../settings/settings-request.ts';
import { WarnIcon } from '../ui/icons.tsx';
import { missingAgents } from './agent-choice.ts';
import { AgentFields, useProviderSetups } from './AgentFields.tsx';

interface WorkflowAgentRowProps {
  agent: WorkflowAgent | undefined;
  stepAgents: readonly (WorkflowAgent | undefined)[];
  onChange: (agent: WorkflowAgent | undefined) => void;
}

export function SetItUp() {
  return (
    <button type="button" className="btn line sm" onClick={() => requestSettings('ai')}>
      Set it up
    </button>
  );
}

export function MissingAgents({ agents }: { agents: readonly (WorkflowAgent | undefined)[] }) {
  const providers = useProviderSetups();
  const missing = missingAgents(agents, providers);
  if (missing.length === 0) return null;
  return (
    <>
      {missing.map((provider) => (
        <p key={provider} className="wf-problem" role="status">
          <WarnIcon />
          <span>
            <b>{providerName(provider)} isn’t set up</b> · Steps that use it fail until it is. Spark
            doesn’t swap in another agent.
          </span>
          <SetItUp />
        </p>
      ))}
    </>
  );
}

export function WorkflowAgentRow({ agent, stepAgents, onChange }: WorkflowAgentRowProps) {
  const titleId = useId();
  return (
    <section className="wf-agent-row" aria-labelledby={titleId}>
      <header className="wf-agent-head">
        <h4 id={titleId}>Agent for every step</h4>
        <span className="wf-hint">Workflow default</span>
      </header>
      <AgentFields
        agent={agent}
        below={null}
        empty="Each Spark’s own"
        name="every step"
        showMode={false}
        onChange={onChange}
      />
      {agent && (
        <button type="button" className="btn ghost sm" onClick={() => onChange(undefined)}>
          Clear
        </button>
      )}
      <p className="wf-hint">
        Used instead of each Spark’s own agent, model and effort. Leave it on Each Spark’s own to
        keep them.
      </p>
      <MissingAgents agents={[agent, ...stepAgents]} />
    </section>
  );
}
