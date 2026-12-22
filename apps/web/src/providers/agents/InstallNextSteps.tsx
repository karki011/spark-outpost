import type { AgentInstall, CustomAgent, CustomAgentTestResult } from '@spark-outpost/contracts';
import { CheckIcon } from '../../ui/icons.tsx';
import { AgentTestSection } from './AgentTestSection.tsx';
import { installedTitle } from './install-words.ts';
import type { StartAgentChat } from './StartChatButton.tsx';
import { useAgentActions } from './use-agent-actions.ts';

interface InstallNextStepsProps {
  install: AgentInstall;
  agent: CustomAgent;
  onStartChat?: StartAgentChat | undefined;
  onOpen: () => void;
  onDismiss: () => void;
}

function installTestResult(
  install: AgentInstall,
  agent: CustomAgent,
): CustomAgentTestResult | null {
  if (!install.test) return null;
  return { ok: install.test.problem === null, ...install.test, agent };
}

export function InstallNextSteps({
  install,
  agent,
  onStartChat,
  onOpen,
  onDismiss,
}: InstallNextStepsProps) {
  const actions = useAgentActions(agent, () => undefined);
  return (
    <div className="agent-progress">
      <p className="agent-progress-title ok">
        <CheckIcon />
        <b>{installedTitle(install)}</b>
      </p>
      <AgentTestSection
        agent={agent}
        result={actions.result ?? installTestResult(install, agent)}
        testing={actions.test.isPending}
        error={actions.testError}
        onTest={() => actions.test.mutate(agent.id)}
        onStartChat={onStartChat}
      />
      <div className="agent-form-actions">
        <button type="button" className="btn ghost sm" onClick={onDismiss}>
          Done
        </button>
        <button type="button" className="btn line sm" onClick={onOpen}>
          Open {agent.name}’s settings
        </button>
      </div>
    </div>
  );
}
