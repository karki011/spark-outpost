import type { ServerMemory } from '@spark-outpost/contracts';
import { countLabel } from '../../ui/count-label.ts';

const MB = 1024 * 1024;
const GB = 1024 * MB;

export interface MemoryParts {
  app: number | null;
  server: ServerMemory | null;
}

export function memorySize(bytes: number): string {
  if (bytes < GB) return `${Math.round(bytes / MB)} MB`;
  return `${(bytes / GB).toFixed(1)} GB`;
}

function agentsPart(agents: ServerMemory['agents']): string {
  if (agents.count === 0) return 'no agent processes';
  return `${countLabel(agents.count, 'agent process', 'agent processes')} ${memorySize(agents.bytes)}`;
}

function listed(parts: readonly string[]): string {
  if (parts.length < 2) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

export function memoryLine({ app, server }: MemoryParts): string | null {
  if (app === null && server === null) return null;
  const parts = [
    ...(app === null ? [] : [`the app ${memorySize(app)}`]),
    ...(server === null
      ? []
      : [
          `the server ${memorySize(server.server)}`,
          ...(server.database === 0 ? [] : [`the database ${memorySize(server.database)}`]),
          agentsPart(server.agents),
        ]),
  ];
  const total = (app ?? 0) + (server ? server.server + server.database + server.agents.bytes : 0);
  return `Spark is using about ${memorySize(total)}: ${listed(parts)}.`;
}
