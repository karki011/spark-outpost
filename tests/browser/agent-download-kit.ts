import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, type APIRequestContext } from '@playwright/test';
import {
  customAgentListSchema,
  type AcpRegistryEntry,
} from '../../packages/contracts/src/index.ts';
import { ACP_REGISTRY_PATH } from './acp-registry-stub.ts';
import { restartApi } from './api-restart.ts';
import { openTestDb } from './database.ts';
import { AGENT_DOWNLOADS_CERT, AGENT_DOWNLOADS_KEY, STUB_PORT } from './stub-config.ts';

const FAKE_AGENT = path.join(import.meta.dirname, '../../apps/server/test/fake-custom-agent.ts');

export const WORKING_AGENT = `#!/bin/sh\nexec '${process.execPath}' '${FAKE_AGENT}' "$@"\n`;
export const BROKEN_AGENT = '#!/bin/sh\necho "This is not ACP"\n';

export const UNCHECKED: AcpRegistryEntry = {
  id: 'unchecked-agent',
  name: 'Unchecked Agent',
  version: '1.0.0',
  authors: ['Example'],
  website: 'https://example.com/unchecked',
  distribution: {
    binary: Object.fromEntries(
      ['darwin-aarch64', 'darwin-x86_64'].map((platform) => [
        platform,
        { archive: 'https://example.com/unchecked.tar.gz', cmd: './unchecked' },
      ]),
    ),
  },
};

function archiveOf(program: string): Buffer {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'spark-agent-archive-'));
  try {
    writeFileSync(path.join(folder, 'fixture-agent'), program, { mode: 0o755 });
    const archive = path.join(folder, 'agent.tar.gz');
    execFileSync('/usr/bin/tar', ['-czf', archive, '-C', folder, 'fixture-agent']);
    return readFileSync(archive);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export interface AgentDownloads {
  entry(version: string, program?: string): AcpRegistryEntry;
  damageNext(): void;
  close(): Promise<void>;
}

export async function startAgentDownloads(): Promise<AgentDownloads> {
  const files = new Map<string, Buffer>();
  let damaged = false;
  const tls = { key: readFileSync(AGENT_DOWNLOADS_KEY), cert: readFileSync(AGENT_DOWNLOADS_CERT) };
  const server = https.createServer(tls, (req, res) => {
    const file = files.get(req.url ?? '');
    if (!file) return void res.writeHead(404).end();
    const sent = Buffer.from(file);
    if (req.method === 'GET' && damaged) {
      damaged = false;
      sent[sent.length - 1]! ^= 0xff;
    }
    res.writeHead(200, { 'content-length': String(sent.length) });
    res.end(req.method === 'HEAD' ? undefined : sent);
  });
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    entry(version, program = WORKING_AGENT) {
      const file = archiveOf(program);
      files.set(`/${version}.tar.gz`, file);
      const build = {
        archive: `https://localhost:${port}/${version}.tar.gz`,
        sha256: createHash('sha256').update(file).digest('hex'),
        cmd: './fixture-agent',
        args: ['acp'],
      };
      return {
        id: 'fixture-agent',
        name: 'Fixture Agent',
        version,
        description: 'Answers from a local fixture',
        authors: ['Spark Tests <tests@example.com>'],
        license: 'MIT',
        distribution: { binary: { 'darwin-aarch64': build, 'darwin-x86_64': build } },
      };
    },
    damageNext() {
      damaged = true;
    },
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export async function publishAgents(
  request: APIRequestContext,
  agents: readonly AcpRegistryEntry[],
): Promise<void> {
  const url = `http://127.0.0.1:${STUB_PORT}${ACP_REGISTRY_PATH}`;
  expect((await request.post(url, { data: agents })).ok()).toBe(true);
  const db = openTestDb();
  try {
    await db.query('DELETE FROM acp_registry_cache');
  } finally {
    await db.end();
  }
  await restartApi(request);
}

export async function installedCopy(
  request: APIRequestContext,
): Promise<{ folder: string; command: string } | null> {
  const body: unknown = await (await request.get('/api/custom-agents')).json();
  const [agent] = customAgentListSchema.parse(body).agents;
  return agent?.installFolder ? { folder: agent.installFolder, command: agent.command } : null;
}
