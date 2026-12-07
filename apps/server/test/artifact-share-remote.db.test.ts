import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HTML, PASSCODE, ShareHarness } from './artifact-share-support.ts';
import { pairDevice, remoteClient, setSwitches, turnRemoteOn } from './remote-support.ts';

let h: ShareHarness;
let app: ReturnType<ShareHarness['app']>;
let phone: ReturnType<typeof remoteClient>;
let path: string;

beforeEach(async () => {
  h = await ShareHarness.create();
  const id = await h.publish('html', HTML);
  path = `/api/artifacts/${id}/versions/1/share`;
  app = h.app();
  await turnRemoteOn(app);
  phone = remoteClient(app, (await pairDevice(app)).cookie);
});

afterEach(async () => {
  await h.close();
});

describe('sharing an artifact from a paired device', { timeout: 30_000 }, () => {
  it('uploads nothing while Share artifacts is off', async () => {
    await setSwitches(app, { artifacts: true, artifactShare: false });
    await phone.send('post', path, { expiresInDays: 1, passcode: false }).expect(403);
    expect(h.fake.shares.size).toBe(0);
    expect(await h.states()).toEqual([]);
  });

  it('creates a link with a passcode, shows it as shared and stops it', async () => {
    await setSwitches(app, { artifacts: true, artifactShare: true });
    const status = await phone.get(path).expect(200);
    expect(status.body).toMatchObject({ available: true, share: null });

    const created = await phone
      .send('post', path, { expiresInDays: 1, passcode: true })
      .expect(201);
    expect(created.headers['cache-control']).toBe('no-store');
    expect(created.body.passcode).toMatch(PASSCODE);
    expect(created.body.share.url.startsWith(`${h.origin}/a/`)).toBe(true);
    expect(h.fake.shares.size).toBe(1);

    const shared = await phone.get(path).expect(200);
    expect(shared.body.share.url).toBe(created.body.share.url);
    expect(JSON.stringify(shared.body)).not.toContain(created.body.passcode);

    await phone.send('delete', path).expect(204);
    expect(h.fake.shares.size).toBe(0);
    expect((await phone.get(path).expect(200)).body.share).toBeNull();
  });

  it('stops for the device as soon as the switch is turned off, and the link stays', async () => {
    await setSwitches(app, { artifacts: true, artifactShare: true });
    await phone.send('post', path, { expiresInDays: 1, passcode: false }).expect(201);
    await setSwitches(app, { artifactShare: false });
    await phone.send('delete', path).expect(403);
    expect(h.fake.shares.size).toBe(1);
    expect(await h.states()).toEqual(['live']);
  });
});
