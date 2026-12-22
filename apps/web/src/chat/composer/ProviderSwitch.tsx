import type { KeyboardEvent } from 'react';
import { motion } from 'motion/react';
import type { ProviderId } from '@spark-outpost/contracts';
import { AgentIcon } from '../../providers/agents/AgentIcon.tsx';
import { ProviderMark } from '../../brand/ProviderMark.tsx';
import { useTooltip } from '../../ui/Tooltip.tsx';
import { reveal } from '../../ui/transitions.tsx';
import { agentKey, choiceKey, type PickerAgent } from './custom-agent-picker.ts';

type SelectAgent = (id: ProviderId, acpAgentId?: string) => void;

interface ProviderSwitchProps {
  providers: readonly PickerAgent[];
  active: ProviderId | null;
  activeAgentId?: string | null;
  onSelect: SelectAgent;
}

interface SwitchTabProps {
  provider: PickerAgent;
  selected: boolean;
  focusable: boolean;
  onSelect: SelectAgent;
}

function select(onSelect: SelectAgent, entry: PickerAgent) {
  if (entry.acpAgentId) onSelect(entry.id, entry.acpAgentId);
  else onSelect(entry.id);
}

function SwitchTab({ provider, selected, focusable, onSelect }: SwitchTabProps) {
  const { triggerProps, tooltip } = useTooltip(
    selected ? `${provider.name} · in use` : `Switch to ${provider.name}`,
  );
  return (
    <button
      type="button"
      role="tab"
      data-provider={provider.id}
      data-agent={agentKey(provider)}
      aria-label={provider.name}
      aria-selected={selected}
      tabIndex={focusable ? 0 : -1}
      onClick={() => select(onSelect, provider)}
      {...triggerProps}
    >
      {selected && (
        <motion.span layoutId="provider-ring" className="pswitch-ring" transition={reveal} />
      )}
      <motion.span
        className="pswitch-blob"
        animate={{ scale: selected ? 1.12 : 1 }}
        transition={reveal}
        whileHover={{ scale: selected ? 1.16 : 1.08 }}
        whileTap={{ scale: 0.92 }}
      >
        {provider.id === 'acp' ? (
          <AgentIcon name={provider.name} src={provider.icon ?? null} size={24} />
        ) : (
          <ProviderMark providerId={provider.id} size={24} />
        )}
      </motion.span>
      {tooltip}
    </button>
  );
}

export function ProviderSwitch({
  providers,
  active,
  activeAgentId = null,
  onSelect,
}: ProviderSwitchProps) {
  const activeKey = choiceKey({ provider: active, acpAgentId: activeAgentId });
  const index = Math.max(
    0,
    providers.findIndex((provider) => agentKey(provider) === activeKey),
  );
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = providers[(index + step + providers.length) % providers.length];
    if (!next) return;
    select(onSelect, next);
    event.currentTarget
      .querySelector<HTMLButtonElement>(`[data-agent="${agentKey(next)}"]`)
      ?.focus();
  };
  return (
    <div className="pswitch" role="tablist" aria-label="AI provider" onKeyDown={onKeyDown}>
      {providers.map((provider, position) => (
        <SwitchTab
          key={agentKey(provider)}
          provider={provider}
          selected={agentKey(provider) === activeKey}
          focusable={position === index}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}
