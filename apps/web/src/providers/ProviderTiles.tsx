import { useEffect, useRef } from 'react';
import type {
  AdvisorSetup,
  ConnectableId,
  CustomAgent,
  ProviderSetup,
} from '@spark-outpost/contracts';
import { RowHelp } from '../settings/RowHelp.tsx';
import { AgentTiles } from './agents/AgentTiles.tsx';
import { ProviderTile } from './ProviderTile.tsx';
import type { TileStatus } from './tile-status.ts';

export interface TileItem {
  setup: ProviderSetup | AdvisorSetup;
  status: TileStatus;
  model: string | null;
  isDefault: boolean;
}

interface ProviderTilesProps {
  providers: TileItem[];
  advisors: TileItem[];
  agents: readonly CustomAgent[] | null;
  focusId: ConnectableId | null;
  agentFocusId?: string | null;
  onOpen: (id: ConnectableId) => void;
  onOpenAgent: (agentId: string) => void;
}

export function ProviderTiles({
  providers,
  advisors,
  agents,
  focusId,
  agentFocusId,
  onOpen,
  onOpenAgent,
}: ProviderTilesProps) {
  const tiles = useRef(new Map<ConnectableId, HTMLButtonElement>());

  useEffect(() => {
    if (focusId) tiles.current.get(focusId)?.focus({ preventScroll: false });
  }, [focusId]);

  const renderTile = (item: TileItem) => (
    <ProviderTile
      key={item.setup.id}
      setup={item.setup}
      status={item.status}
      model={item.model}
      isDefault={item.isDefault}
      tileRef={(element) => {
        if (element) tiles.current.set(item.setup.id, element);
        else tiles.current.delete(item.setup.id);
      }}
      onOpen={() => onOpen(item.setup.id)}
    />
  );

  const connected = providers.filter((item) => item.setup.connection);
  const rest = providers.filter((item) => !item.setup.connection);
  const split = connected.length > 0 && rest.length > 0;

  return (
    <div className="ptiles-view">
      <ul className="ptiles" aria-label="AI providers">
        {(split ? connected : providers).map(renderTile)}
      </ul>
      {split && (
        <section className="ptiles-rest" aria-labelledby="ptiles-rest-title">
          <h3 className="advisors-title" id="ptiles-rest-title">
            Not connected
          </h3>
          <ul className="ptiles" aria-label="Not connected providers">
            {rest.map(renderTile)}
          </ul>
        </section>
      )}
      {agents && <AgentTiles agents={agents} focusId={agentFocusId ?? null} onOpen={onOpenAgent} />}
      {advisors.length > 0 && (
        <section className="advisors" aria-labelledby="advisors-title">
          <div className="settings-heading advisors-title">
            <h3 id="advisors-title">Advisor</h3>
            <RowHelp
              hint="Jev reads each request, asks when it’s unclear and checks finished changes."
              topic="Advisor"
              text="It never answers chats or approves anything, and is never asked during a turn."
              doc={{ page: 'jev' }}
            />
          </div>
          <ul className="ptiles" aria-label="Advisor">
            {advisors.map(renderTile)}
          </ul>
        </section>
      )}
    </div>
  );
}
