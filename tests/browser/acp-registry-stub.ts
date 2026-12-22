import { writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AcpRegistryEntry } from '../../packages/contracts/src/index.ts';
import { selfSigned } from './self-signed.ts';
import { AGENT_DOWNLOADS_CERT, AGENT_DOWNLOADS_KEY } from './stub-config.ts';

export const ACP_REGISTRY_PATH = '/acp-registry/registry.json';

const LISTED: AcpRegistryEntry[] = [
  {
    id: 'spark-test-agent',
    name: 'Spark Test Agent',
    version: '1.0.0',
    distribution: {
      npx: { package: 'spark-test-agent-not-installed@1.0.0', args: ['--acp'] },
    },
  },
];

let added: AcpRegistryEntry[] = [];

export function handlesAcpRegistry(path: string): boolean {
  return path === ACP_REGISTRY_PATH;
}

export async function handleAcpRegistry(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === 'POST') {
    let text = '';
    for await (const chunk of req) text += String(chunk);
    added = JSON.parse(text) as AcpRegistryEntry[];
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ version: '1.0.0', agents: [...LISTED, ...added] }));
}

export function writeDownloadsCert(): void {
  if (process.platform !== 'darwin') return;
  const { key, cert } = selfSigned('localhost');
  writeFileSync(AGENT_DOWNLOADS_KEY, key, { mode: 0o600 });
  writeFileSync(AGENT_DOWNLOADS_CERT, cert);
}
