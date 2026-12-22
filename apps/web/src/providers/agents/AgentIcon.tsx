import { useState } from 'react';
import { customAgentIconPath, type CustomAgent } from '@spark-outpost/contracts';
import { MarkTile, markLetters } from '../../brand/MarkTile.tsx';
import './agent-icon.css';

const AGENT_HUE = 180;

interface AgentIconProps {
  name: string;
  src: string | null;
  size: number;
}

export function savedAgentIcon(agent: Pick<CustomAgent, 'id' | 'iconVersion'>): string | null {
  return agent.iconVersion ? customAgentIconPath(agent.id, agent.iconVersion) : null;
}

export function AgentIcon({ name, src, size }: AgentIconProps) {
  const [broken, setBroken] = useState<string | null>(null);
  if (!src || broken === src) {
    return <MarkTile letters={markLetters(name)} hue={AGENT_HUE} size={size} />;
  }
  return (
    <span className="agent-icon" style={{ width: size, height: size }} aria-hidden="true">
      <img src={src} alt="" draggable={false} onError={() => setBroken(src)} />
    </span>
  );
}
