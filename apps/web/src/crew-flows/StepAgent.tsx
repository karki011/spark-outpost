import { useId } from 'react';
import type { WorkflowAgent } from '@spark-outpost/contracts';
import { useCustomAgents } from '../api/custom-agents.ts';
import { agentLine, shownAgent } from './agent-choice.ts';
import { AgentFields, useModelLabel } from './AgentFields.tsx';
import type { CrewSpark } from './spark-lookup.ts';

interface StepAgentProps {
  label: string;
  agent: WorkflowAgent | undefined;
  workflowAgent: WorkflowAgent | undefined;
  spark: CrewSpark | undefined;
  nested: boolean;
  onChange: (agent: WorkflowAgent | undefined) => void;
}

export function StepAgent({
  label,
  agent,
  workflowAgent,
  spark,
  nested,
  onChange,
}: StepAgentProps) {
  const titleId = useId();
  const { agents: custom } = useCustomAgents();
  const own = shownAgent(spark, undefined, undefined);
  const modelLabel = useModelLabel(own.provider);
  return (
    <section className="wf-step-agent" aria-labelledby={titleId}>
      <h4 id={titleId} className="wf-lbl">
        Agent for this step
      </h4>
      {nested ? (
        <p className="wf-hint">
          A workflow used as a step. An agent set here applies to every step inside it, over that
          workflow’s own default and step settings.
        </p>
      ) : (
        <p className="wf-hint">
          {spark ? `${spark.name}’s own: ` : 'The Spark’s own: '}
          {own.provider
            ? agentLine({ ...own, model: own.model && modelLabel(own.model) }, custom)
            : 'Default (the chat’s, or yours)'}
        </p>
      )}
      <AgentFields
        agent={agent}
        below={workflowAgent?.provider ?? (nested ? null : (spark?.provider ?? null))}
        empty={workflowAgent ? 'Workflow default' : 'The Spark’s own'}
        name={label}
        showMode
        modeHint="The run’s limits on edits, pushes and installs and your Spark rules hold in any mode."
        onChange={onChange}
      />
      {agent && (
        <button type="button" className="btn ghost sm" onClick={() => onChange(undefined)}>
          {workflowAgent ? 'Use the workflow default' : 'Use the Spark’s own'}
        </button>
      )}
      <p className="wf-hint">
        Order: a run’s own choice, then this step, then the workflow default, then the Spark’s own
        settings.
      </p>
    </section>
  );
}
