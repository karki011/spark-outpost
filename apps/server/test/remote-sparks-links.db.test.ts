import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { remoteSparkLinksSchema } from '@spark-outpost/contracts';
import { memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { localClient } from './app-support.ts';
import { pairDevice, remoteClient, setSwitches, turnRemoteOn } from './remote-support.ts';
import {
  STUDIO,
  STUDIO_COOKIE,
  THIS_MAC,
  fakeDesktop,
  pngBytes,
  iconBody,
  sparkApp,
  type FakeDesktop,
} from './remote-sparks-support.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';

const CUSTOM = 'spark.example.com';

let t: TestDb;
let secrets: SecretStore;
let desktop: FakeDesktop;
let app: ReturnType<typeof sparkApp>;
let phone: ReturnType<typeof remoteClient>;

beforeEach(async () => {
  t = await createTestDb();
  secrets = memorySecretStore();
  desktop = fakeDesktop();
  app = sparkApp(t, secrets, desktop);
  await turnRemoteOn(app);
  phone = remoteClient(app, (await pairDevice(app)).cookie);
});

afterEach(async () => {
  await t.cleanup();
});

async function added(hostname: string, name: string, trusted?: boolean): Promise<string> {
  const response = await localClient(app)
    .send('post', '/api/remote-sparks', { address: `https://${hostname}`, name, trusted })
    .expect(201);
  return (response.body as { id: string }).id;
}

async function pairedOnline(id: string, needsYou: number): Promise<void> {
  const before = desktop.watched.length;
  desktop.send({ kind: 'remote-spark:cookie', id, hostname: STUDIO, value: STUDIO_COOKIE });
  await eventually(async () => desktop.watched.length > before);
  desktop.send({ kind: 'remote-spark:status', id, status: 'online', needsYou });
}

const links = () => phone.get('/api/remote-sparks/links');

describe('other computers as links on a paired device', () => {
  it('are refused while See your other computers is off, which is the default', async () => {
    await added(STUDIO, 'Studio');
    const session = await phone.get('/api/remote/session').expect(200);
    expect(session.body.switches.otherComputers).toBe(false);
    await links().expect(403);
    await remoteClient(app).get('/api/remote-sparks/links').expect(401);
  });

  it('lists names, addresses, status and waiting counts with the switch on', async () => {
    const studio = await added(STUDIO, 'Studio');
    const custom = await added(CUSTOM, 'Cabin', true);
    await pairedOnline(studio, 2);
    await setSwitches(app, { otherComputers: true });

    await eventually(async () => (await links()).body.sparks[0]?.status === 'online');
    const body = (await links().expect(200)).body as unknown;

    expect(remoteSparkLinksSchema.parse(body)).toEqual({
      local: { name: THIS_MAC },
      sparks: [
        {
          id: studio,
          name: 'Studio',
          hostname: STUDIO,
          reach: 'tailscale',
          status: 'online',
          needsYou: 2,
        },
        {
          id: custom,
          name: 'Cabin',
          hostname: CUSTOM,
          reach: 'custom',
          status: 'not-paired',
          needsYou: 0,
        },
      ],
    });
  });

  it('uses the name the user gave this computer', async () => {
    await localClient(app).send('put', '/api/remote-sparks/local', { name: 'Desk' }).expect(200);
    await setSwitches(app, { otherComputers: true });

    expect((await links().expect(200)).body).toEqual({ local: { name: 'Desk' }, sparks: [] });
  });

  it('never carries a sign-in, an icon, the paired mark or a time', async () => {
    const studio = await added(STUDIO, 'Studio');
    await pairedOnline(studio, 0);
    await localClient(app)
      .send('put', `/api/remote-sparks/${studio}/icon`, iconBody(pngBytes(96, 96)))
      .expect(200);
    await localClient(app)
      .send('put', '/api/remote-sparks/local/icon', iconBody(pngBytes(96, 96)))
      .expect(200);
    await setSwitches(app, { otherComputers: true });

    const response = await links().expect(200);

    expect(Object.keys(response.body).sort()).toEqual(['local', 'sparks']);
    expect(Object.keys(response.body.local)).toEqual(['name']);
    expect(Object.keys(response.body.sparks[0]).sort()).toEqual([
      'hostname',
      'id',
      'name',
      'needsYou',
      'reach',
      'status',
    ]);
    expect(response.text).not.toContain(STUDIO_COOKIE);
    expect(response.text).not.toMatch(/icon|paired|cookie|createdAt|lastOpenedAt/i);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('opens no other saved-computer route with the switch on', async () => {
    const studio = await added(STUDIO, 'Studio');
    await setSwitches(app, { otherComputers: true });
    desktop.posted.length = 0;

    await phone.get('/api/remote-sparks').expect(403);
    await phone
      .send('post', '/api/remote-sparks', { address: 'https://third.tail1234.ts.net', name: 'x' })
      .expect(403);
    await phone.send('patch', `/api/remote-sparks/${studio}`, { name: 'Taken' }).expect(403);
    await phone.send('delete', `/api/remote-sparks/${studio}`).expect(403);
    await phone.send('post', `/api/remote-sparks/${studio}/open`).expect(403);
    await phone.send('put', '/api/remote-sparks/local', { name: 'Taken' }).expect(403);
    await phone.get('/api/remote-sparks/local/icon').expect(403);
    await phone.get(`/api/remote-sparks/${studio}/icon`).expect(403);
    await phone.send('post', '/api/remote-sparks/links').expect(403);

    expect(desktop.posted).toEqual([]);
  });

  it('answers this computer’s own app too', async () => {
    await added(STUDIO, 'Studio');
    const response = await localClient(app).get('/api/remote-sparks/links').expect(200);
    expect(remoteSparkLinksSchema.parse(response.body).sparks).toHaveLength(1);
  });
});

describe('the session of a paired device', () => {
  it('says what kind of device it is', async () => {
    const session = await phone.get('/api/remote/session').expect(200);
    expect(session.body.device.kind).toBe('browser');
  });
});
