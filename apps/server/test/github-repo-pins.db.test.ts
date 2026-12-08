import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  PIN_LIMIT_LINE,
  repoPins,
  RepoPinsError,
  saveRepoPins,
} from '../src/persistence/github-repo-pins.ts';
import { memorySecretStore } from '../src/setup/secrets.ts';
import { createTestApp, LOCAL_HEADERS, ORIGIN } from './app-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const FIVE = ['acme/a', 'acme/b', 'acme/c', 'acme/d', 'acme/e'];

let t: TestDb;
let app: ReturnType<typeof createTestApp>;

beforeEach(async () => {
  t = await createTestDb();
  app = createTestApp(t, { secrets: memorySecretStore(), fetch });
});

afterEach(async () => {
  await t.cleanup();
});

const put = (repos: unknown) =>
  request(app)
    .put('/api/github/repo-pins')
    .set(LOCAL_HEADERS)
    .set('Origin', ORIGIN)
    .send({ repos });

const get = () => request(app).get('/api/github/repo-pins').set(LOCAL_HEADERS);

describe('pinned repositories', () => {
  it('start empty and keep the order they were saved in', async () => {
    expect(await repoPins(t.db, t.workspaceId)).toEqual([]);
    await saveRepoPins(t.db, t.workspaceId, ['acme/web', 'acme/api']);
    expect(await repoPins(t.db, t.workspaceId)).toEqual(['acme/web', 'acme/api']);
  });

  it('unpin and reorder by saving the new list', async () => {
    await saveRepoPins(t.db, t.workspaceId, FIVE);
    await saveRepoPins(t.db, t.workspaceId, ['acme/e', 'acme/a', 'acme/c']);
    expect(await repoPins(t.db, t.workspaceId)).toEqual(['acme/e', 'acme/a', 'acme/c']);
    await saveRepoPins(t.db, t.workspaceId, []);
    expect(await repoPins(t.db, t.workspaceId)).toEqual([]);
  });

  it('refuse a sixth pin and keep the five', async () => {
    await saveRepoPins(t.db, t.workspaceId, FIVE);
    await expect(saveRepoPins(t.db, t.workspaceId, [...FIVE, 'acme/f'])).rejects.toThrow(
      new RepoPinsError(PIN_LIMIT_LINE),
    );
    expect(await repoPins(t.db, t.workspaceId)).toEqual(FIVE);
  });

  it('refuse the same repository twice, whatever its case', async () => {
    await saveRepoPins(t.db, t.workspaceId, ['acme/web']);
    await expect(saveRepoPins(t.db, t.workspaceId, ['acme/web', 'Acme/Web'])).rejects.toThrow(
      RepoPinsError,
    );
    expect(await repoPins(t.db, t.workspaceId)).toEqual(['acme/web']);
  });

  it('hold at most five rows per workspace in the table itself', async () => {
    await saveRepoPins(t.db, t.workspaceId, FIVE);
    await expect(
      t.db.query(
        `INSERT INTO github_repo_pins (workspace_id, repo, repo_key, position)
         VALUES ($1, 'acme/f', 'acme/f', 5)`,
        [t.workspaceId],
      ),
    ).rejects.toThrow();
  });
});

describe('repository pin routes', () => {
  it('save and return the pins', async () => {
    expect((await get().expect(200)).body).toEqual({ repos: [] });
    const saved = await put(['acme/web', 'acme/api']).expect(200);
    expect(saved.body).toEqual({ repos: ['acme/web', 'acme/api'] });
    expect((await get().expect(200)).body).toEqual({ repos: ['acme/web', 'acme/api'] });
  });

  it('refuse a sixth pin with the line the side bar shows', async () => {
    await put(FIVE).expect(200);
    const refused = await put([...FIVE, 'acme/f']).expect(400);
    expect(refused.body).toMatchObject({ error: PIN_LIMIT_LINE });
    expect((await get().expect(200)).body).toEqual({ repos: FIVE });
  });

  it('refuse names that are not owner/repository', async () => {
    await put(['not a repo']).expect(400);
    await put('acme/web').expect(400);
    expect((await get().expect(200)).body).toEqual({ repos: [] });
  });
});
