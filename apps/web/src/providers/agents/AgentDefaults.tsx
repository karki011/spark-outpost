import type { CustomAgent, CustomAgentDefaults } from '@spark-outpost/contracts';
import { ChoicePicker } from '../../ui/ChoicePicker.tsx';
import { Switch } from '../../ui/Switch.tsx';

interface AgentDefaultsProps {
  agent: CustomAgent;
  busy: boolean;
  onDefaults: (defaults: CustomAgentDefaults) => void;
  onTrust: (trust: boolean) => void;
}

const KINDS = [
  { key: 'model', title: 'Model', list: 'models' },
  { key: 'mode', title: 'Mode', list: 'modes' },
  { key: 'effort', title: 'Effort', list: 'efforts' },
] as const;

export function AgentDefaults({ agent, busy, onDefaults, onTrust }: AgentDefaultsProps) {
  const probe = agent.probe;
  const shown = KINDS.filter((kind) => (probe?.[kind.list].length ?? 0) > 0);
  return (
    <>
      {shown.length === 0 ? (
        <p className="muted">Test the agent to see what it offers.</p>
      ) : (
        <dl className="conn-details pdefaults">
          {shown.map((kind) => (
            <div className="pdef" key={kind.key}>
              <dt>{kind.title}</dt>
              <dd>
                <ChoicePicker
                  label={`${agent.name} ${kind.title.toLowerCase()}`}
                  choices={probe![kind.list]}
                  value={agent.defaults[kind.key] ?? probe!.current[kind.key] ?? ''}
                  disabled={busy}
                  onChange={(id) => onDefaults({ ...agent.defaults, [kind.key]: id })}
                />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {agent.knowsFolderTrust && (
        <div className="agent-trust">
          <div className="agent-trust-row">
            <span aria-hidden="true">Trust project folders in {agent.name}</span>
            <Switch
              label={`Trust project folders in ${agent.name}`}
              checked={agent.trustProjectFolders}
              disabled={busy}
              describedBy={`agent-trust-${agent.id}`}
              onChange={onTrust}
            />
          </div>
          <small className="note" id={`agent-trust-${agent.id}`}>
            Lets {agent.name} use all its modes and tools in your projects. It then also loads each
            project’s own settings.
          </small>
        </div>
      )}
    </>
  );
}
