import { useId, useState, type ReactNode } from 'react';
import { PageTabs } from '../../ui/PageTabs.tsx';
import { RegistryTab } from './RegistryTab.tsx';
import type { StartAgentChat } from './StartChatButton.tsx';

const TABS = [
  { id: 'registry', label: 'From the registry' },
  { id: 'command', label: 'Your own command' },
] as const;

interface AddAgentProps {
  commandForm: ReactNode;
  onOpenAgent: (agentId: string) => void;
  onStartChat?: StartAgentChat | undefined;
}

export function AddAgent({ commandForm, onOpenAgent, onStartChat }: AddAgentProps) {
  const idBase = useId();
  const [tab, setTab] = useState<string>('registry');
  const [commandOpened, setCommandOpened] = useState(false);
  const choose = (next: string) => {
    if (next === 'command') setCommandOpened(true);
    setTab(next);
  };
  const panel = (id: string) => ({
    id: `${idBase}-panel-${id}`,
    role: 'tabpanel',
    'aria-labelledby': `${idBase}-tab-${id}`,
    hidden: tab !== id,
  });
  return (
    <>
      <PageTabs
        ariaLabel="How to connect"
        idBase={idBase}
        options={TABS}
        value={tab}
        onChange={choose}
      />
      <div {...panel('registry')}>
        <RegistryTab onOpenAgent={onOpenAgent} onStartChat={onStartChat} />
      </div>
      <div {...panel('command')}>{commandOpened && commandForm}</div>
    </>
  );
}
