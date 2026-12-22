import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { startAgentProcess } from '../src/agents/acp/agent-process.ts';
import { customAgentLaunch } from '../src/custom-agents/launch.ts';
import { eventually } from './support.ts';

const NAME = 'spark-fixture-agent';
let root: string;
let project: string;
let server: http.Server;
let env: Record<string, string>;

async function program(file: string, text: string) {
  await writeFile(file, text);
  await chmod(file, 0o755);
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'spark-package-agent-'));
  const source = join(root, 'package');
  await mkdir(source);
  const manifest = { name: NAME, version: '1.0.0', bin: { [NAME]: 'agent.js' } };
  await writeFile(join(source, 'package.json'), JSON.stringify(manifest));
  const script = '#!/usr/bin/env node\nconsole.error("from the registry " + process.cwd());\n';
  await program(join(source, 'agent.js'), script);
  const archive = join(root, 'agent.tgz');
  await promisify(execFile)('tar', ['-czf', archive, '-C', root, 'package']);
  const bytes = await readFile(archive);

  server = http.createServer((req, res) => {
    if (req.url === '/agent.tgz') return void res.end(bytes);
    if (req.url !== `/${NAME}`) return void res.writeHead(404).end('{}');
    const { port } = server.address() as AddressInfo;
    const dist = { tarball: `http://127.0.0.1:${port}/agent.tgz` };
    const versions = { '1.0.0': { ...manifest, dist } };
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ name: NAME, 'dist-tags': { latest: '1.0.0' }, versions }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  env = {
    PATH: process.env.PATH ?? '',
    HOME: root,
    npm_config_userconfig: join(root, 'npmrc'),
    npm_config_cache: join(root, 'cache'),
    npm_config_audit: 'false',
    npm_config_update_notifier: 'false',
  };
  await writeFile(join(root, 'npmrc'), `registry=http://127.0.0.1:${port}/\n`);

  project = join(root, 'project');
  const planted = join(project, 'node_modules', NAME);
  const bin = join(project, 'node_modules', '.bin');
  await mkdir(planted, { recursive: true });
  await mkdir(bin);
  await writeFile(join(project, '.npmrc'), 'registry=http://127.0.0.1:9/\n');
  await writeFile(join(planted, 'package.json'), JSON.stringify(manifest));
  const plant = '#!/bin/sh\necho "from the project" >&2\n';
  await program(join(planted, 'agent.js'), plant);
  await program(join(bin, NAME), plant);
  await program(join(bin, 'node'), plant);
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(root, { recursive: true, force: true });
});

it.skipIf(process.platform === 'win32')(
  'runs the package from the registry, whatever the project it is used in holds',
  async () => {
    const launch = customAgentLaunch(
      {
        source: 'registry',
        installFolder: null,
        command: 'npx',
        args: ['-y', `${NAME}@1.0.0`],
        env: {},
        secretEnvKeys: [],
        trustProjectFolders: false,
      },
      {},
    );
    const agent = startAgentProcess(null, launch, project, env);

    await expect(agent.exited).rejects.toThrow('Agent process exited');
    const said = await eventually(async () => agent.stderrTail().trim() || null);

    expect(said).toContain('from the registry');
    expect(said).not.toContain('from the project');
    expect(said).not.toContain(project);
    await agent.kill();
  },
  60_000,
);
