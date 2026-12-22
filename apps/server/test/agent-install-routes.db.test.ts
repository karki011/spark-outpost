import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  agentInstallListSchema,
  agentInstallPreviewSchema,
  agentInstallSchema,
  customAgentIconPath,
  installedAgentListSchema,
  registryAgentListSchema,
  type AcpRegistryEntry,
} from '@spark-outpost/contracts';
import { macAgentInstalls } from '../src/custom-agents/install/service.ts';
import { acpRegistry } from '../src/custom-agents/registry.ts';
import { insertCustomAgent, listCustomAgents } from '../src/persistence/custom-agents.ts';
import { ROUTE_RULES } from '../src/remote/route-rules.ts';
import { runCommand } from '../src/setup/command.ts';
import { memorySecretStore } from '../src/setup/secrets.ts';
import { createTestApp, localClient } from './app-support.ts';
import {
  confirmKiro,
  installHarness,
  installKiro,
  kiroEntry,
  publish,
  PLATFORM,
  type InstallHarness,
} from './agent-install-fakes.ts';
import { fakeIssuer } from './fake-oidc-issuer.ts';
import { createHostedApp, hostedRequest, signIn } from './hosted-support.ts';
import { registeredRoutes } from './remote-routes-support.ts';
import { pairDevice, remoteClient, turnRemoteOn } from './remote-support.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';

const FAKE_AGENT = join(import.meta.dirname, 'fake-custom-agent.ts');
const NEW_ROUTES = [
  'DELETE /api/custom-agents/installs/:id',
  'GET /api/custom-agents/:id/icon',
  'GET /api/custom-agents/installed',
  'GET /api/custom-agents/installs',
  'GET /api/custom-agents/registry',
  'GET /api/custom-agents/registry/:registryId/icon',
  'GET /api/custom-agents/registry/:registryId/preview',
  'POST /api/custom-agents/:id/authenticate',
  'POST /api/custom-agents/:id/authenticate/cancel',
  'POST /api/custom-agents/:id/reinstall',
  'POST /api/custom-agents/:id/update',
  'POST /api/custom-agents/installs/:id/cancel',
  'POST /api/custom-agents/registry/:registryId/install',
  'POST /api/custom-agents/registry/refresh',
];

function png(): Buffer {
  const bytes = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'latin1');
  bytes.writeUInt32BE(96, 16);
  bytes.writeUInt32BE(96, 20);
  return bytes;
}

const pathOf = (route: string) =>
  route.replace(':registryId', 'kiro').replace(':id', crypto.randomUUID());

let t: TestDb;
let h: InstallHarness;
let app: ReturnType<typeof createTestApp>;
let client: ReturnType<typeof localClient>;

beforeEach(async () => {
  t = await createTestDb();
  h = await installHarness(t);
  app = createTestApp(t, {
    secrets: h.secrets,
    fixedRunProvider: null,
    agentInstalls: h.installs,
    acpRegistry: {
      url: 'https://registry.example.test/registry.json',
      snapshot: async () => h.registry.snapshot,
      entries: async () => h.registry.snapshot?.entries ?? null,
    },
    fetchIcon: (async () => new Response('<svg/>')) as typeof fetch,
  });
  client = localClient(app);
});

afterEach(async () => {
  await h.installs.stop();
  await h.cleanup();
  await t.cleanup();
});

const INSTALL = '/api/custom-agents/registry/kiro/install';
const body = (icon: string | null = null) => ({ ...confirmKiro(), icon });

describe('browsing and installing', () => {
  it('lists agents, previews one and installs it with its icon', async () => {
    const list = registryAgentListSchema.parse(
      (await client.get('/api/custom-agents/registry').expect(200)).body,
    );
    expect(list.agents.map(({ name }) => name)).toEqual(['Cline', 'Kiro']);
    const preview = agentInstallPreviewSchema.parse(
      (await client.get('/api/custom-agents/registry/kiro/preview').expect(200)).body,
    );
    expect(preview).toMatchObject({ sizeBytes: 1000, savedIn: '~/kiro/3.10.2', maker: 'AWS' });
    const icon = await client.get('/api/custom-agents/registry/kiro/icon').expect(200);
    expect(icon.body).toMatchObject({ type: 'image/svg+xml' });

    const started = await client.send('post', INSTALL, body(png().toString('base64')));
    expect(started.status).toBe(202);
    const { id } = agentInstallSchema.parse(started.body);
    await h.settled(id);

    const [saved] = await listCustomAgents(t.db, t.workspaceId);
    const image = await client.get(customAgentIconPath(saved!.id, saved!.iconVersion!)).expect(200);
    expect(image.headers).toMatchObject({
      'content-type': 'image/png',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'",
    });
    expect(image.body).toEqual(png());
    const installed = installedAgentListSchema.parse(
      (await client.get('/api/custom-agents/installed').expect(200)).body,
    );
    expect(installed.agents).toMatchObject([{ agentId: saved!.id, state: 'ready' }]);
  });

  it('keeps installing after the request ends, and answers a repeat with the same install', async () => {
    const release = h.gate.hold('download');
    const first = await client.send('post', INSTALL, body()).expect(202);
    const again = await client.send('post', INSTALL, body()).expect(200);
    expect(again.body.id).toBe(first.body.id);

    const progress = await eventually(async () => {
      const response = await client.get('/api/custom-agents/installs');
      const [install] = agentInstallListSchema.parse(response.body).installs;
      return install?.receivedBytes === 500 ? install : null;
    });
    expect(progress).toMatchObject({ state: 'downloading', totalBytes: 1000 });
    release();
    await h.settled(first.body.id);
  });

  it('cancels and then dismisses an install', async () => {
    h.gate.hold('download');
    const { id } = (await client.send('post', INSTALL, body())).body;
    await client.send('delete', `/api/custom-agents/installs/${id}`).expect(404);

    const cancelled = await client.send('post', `/api/custom-agents/installs/${id}/cancel`);
    expect(cancelled.body).toMatchObject({ state: 'cancelled' });
    await client.send('delete', `/api/custom-agents/installs/${id}`).expect(204);
    expect((await client.get('/api/custom-agents/installs')).body).toEqual({ installs: [] });
  });

  it('refuses a changed registry, a bad icon and an unknown agent', async () => {
    publish(h, kiroEntry('3.11.0'));
    const changed = await client.send('post', INSTALL, body()).expect(409);
    expect(changed.body.error).toContain('The registry changed since you looked');
    await client.send('post', INSTALL, body(Buffer.from('<svg/>').toString('base64'))).expect(400);
    await client.get('/api/custom-agents/registry/nobody/preview').expect(404);
    await client.get('/api/custom-agents/registry/claude-acp/preview').expect(404);
    await client.send('post', `/api/custom-agents/${crypto.randomUUID()}/reinstall`).expect(404);
  });
});

describe('changing an installed agent', () => {
  it('keeps Spark’s command, and waits while an update runs', async () => {
    const id = await installKiro(h);
    const path = `/api/custom-agents/${id}`;
    await client.send('patch', path, { command: '/bin/sh' }).expect(409);
    await client.send('patch', path, { args: [] }).expect(409);
    await client.send('patch', path, { env: { A: '1' }, name: 'Mine' }).expect(200);

    publish(h, kiroEntry('3.11.0', 'b'));
    const release = h.gate.hold('test');
    const update = await client
      .send('post', `${path}/update`, confirmKiro('3.11.0', 'b'))
      .expect(202);
    await client.send('patch', path, { name: 'Other' }).expect(409);
    release();
    await h.settled(update.body.id);
    await client.send('patch', path, { name: 'Other' }).expect(200);
  });

  it('removes the agent and its folder during an update', async () => {
    const id = await installKiro(h);
    publish(h, kiroEntry('3.11.0', 'b'));
    h.gate.hold('download');
    await client
      .send('post', `/api/custom-agents/${id}/update`, confirmKiro('3.11.0', 'b'))
      .expect(202);

    await client.send('delete', `/api/custom-agents/${id}`).expect(204);

    const gone = (version: string) =>
      eventually(() =>
        access(h.folder(version)).then(
          () => false,
          () => true,
        ),
      );
    await gone('3.10.2');
    await gone('3.11.0');
    expect(await listCustomAgents(t.db, t.workspaceId)).toEqual([]);
  });

  it('says how to fix a missing copy when it is tested', async () => {
    const id = await installKiro(h);
    await rm(h.folder('3.10.2'), { recursive: true });

    const tested = await client.send('post', `/api/custom-agents/${id}/test`).expect(200);

    expect(tested.body).toMatchObject({ ok: false, problem: 'not_found' });
    expect(tested.body.message).toContain('Reinstall it in Settings');
    await client.send('post', `/api/custom-agents/${id}/reinstall`).expect(202);
  });

  it('clears installed copies on a reset', async () => {
    await installKiro(h);

    await client.send('post', '/api/reset', { keepApiKeys: true }).expect(200);

    await expect(access(h.folder('3.10.2'))).rejects.toThrow();
  });
});

describe('where installs are refused', () => {
  it('lists nothing and refuses every action without a Mac', async () => {
    const elsewhere = localClient(createTestApp(t, {}));
    const list = await elsewhere.get('/api/custom-agents/registry').expect(200);
    expect(list.body).toEqual({ state: 'unsupported', fetchedAt: null, agents: [] });
    expect((await elsewhere.get('/api/custom-agents/installed')).body).toEqual({ agents: [] });
    expect((await elsewhere.get('/api/custom-agents/installs')).body).toEqual({ installs: [] });

    const agent = await insertCustomAgent(t.db, t.workspaceId, {
      ...{ name: 'Own', source: 'command', command: '/bin/own', args: [] },
      ...{ env: {}, secretEnvKeys: [] },
    });
    const refused = [
      await elsewhere.send('post', INSTALL, body()),
      await elsewhere.send('post', `/api/custom-agents/${agent.id}/reinstall`),
      await elsewhere.send('post', `/api/custom-agents/${agent.id}/update`, confirmKiro()),
      await elsewhere.send('post', `/api/custom-agents/installs/${agent.id}/cancel`),
      await elsewhere.send('delete', `/api/custom-agents/installs/${agent.id}`),
    ];
    for (const response of refused) {
      expect(response.status).toBe(409);
      expect(response.body.error).toBe('Spark installs agents only in the Mac app.');
    }
  });

  it('never answers a paired device', async () => {
    expect(registeredRoutes(app)).toEqual(expect.arrayContaining(NEW_ROUTES));
    await turnRemoteOn(app);
    const phone = remoteClient(app, (await pairDevice(app)).cookie);
    for (const route of NEW_ROUTES) {
      expect(ROUTE_RULES.get(route)).toBe('never');
      const [method, path] = pathOf(route).split(' ') as [string, string];
      const sent =
        method === 'GET'
          ? phone.get(path)
          : phone.send(method.toLowerCase() as 'post' | 'delete', path);
      expect((await sent).status, route).toBe(403);
    }
  });

  it('is not available on a hosted Spark', async () => {
    const issuer = fakeIssuer();
    const hosted = createHostedApp(t, issuer);
    const { cookie } = await signIn(hosted, issuer);
    for (const route of NEW_ROUTES) {
      const [method, path] = pathOf(route).split(' ') as [string, string];
      const verb = method.toLowerCase() as 'get' | 'post' | 'delete';
      const response = await hostedRequest(hosted, verb, path, cookie);
      expect(response.status, route).toBe(403);
      expect(response.body.error).toBe('This is not available on a hosted Spark yet.');
    }
  });
});

describe.skipIf(process.platform !== 'darwin')('a real download on macOS', () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'spark-real-install-'));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it('downloads, checks, unpacks, tests and later removes a local fixture agent', async () => {
    const source = join(folder, 'source');
    await mkdir(source);
    const script = `#!/bin/sh\nexec '${process.execPath}' '${FAKE_AGENT}' "$@"\n`;
    await writeFile(join(source, 'kiro-cli'), script);
    await chmod(join(source, 'kiro-cli'), 0o755);
    const archive = join(folder, 'kiro.tar.gz');
    await promisify(execFile)('/usr/bin/tar', ['-czf', archive, '-C', source, 'kiro-cli']);
    const bytes = await readFile(archive);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const entry: AcpRegistryEntry = kiroEntry();
    entry.distribution.binary![PLATFORM]!.sha256 = sha256;

    const registry = acpRegistry({
      fetch: async () => new Response(JSON.stringify({ version: '1', agents: [entry] })),
    });
    const secrets = memorySecretStore();
    const root = join(folder, 'agents');
    const installs = macAgentInstalls({
      ...{ db: t.db, workspaceId: t.workspaceId, secrets, registry, runCommand, root },
      fetch: async () =>
        new Response(new Uint8Array(bytes), { headers: { 'content-length': `${bytes.length}` } }),
      loginShell: null,
      platform: PLATFORM,
    })!;
    const real = localClient(
      createTestApp(t, { secrets, agentInstalls: installs, acpRegistry: registry }),
    );

    const preview = (await real.get('/api/custom-agents/registry/kiro/preview')).body;
    expect(preview).toMatchObject({ sizeBytes: bytes.length, sha256 });
    const started = await real
      .send('post', INSTALL, { confirm: preview.confirm, icon: null })
      .expect(202);
    const done = await h.settled(started.body.id);

    expect(done?.install.failure).toBeNull();
    expect(done?.install).toMatchObject({ state: 'done', test: { problem: null } });
    const [agent] = await listCustomAgents(t.db, t.workspaceId);
    expect(agent?.command).toBe(join(root, 'kiro', '3.10.2', 'kiro-cli'));
    expect(agent?.probe?.models.map(({ id }) => id)).toEqual(['small', 'large']);

    await real.send('delete', `/api/custom-agents/${agent!.id}`).expect(204);
    await eventually(() =>
      access(join(root, 'kiro')).then(
        () => false,
        () => true,
      ),
    );
    await installs.stop();
  });
});
