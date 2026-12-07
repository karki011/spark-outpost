import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { forgetAvatars } from '../src/github-inbox/avatars.ts';
import { saveGitHubToken } from '../src/persistence/github-tokens.ts';
import { memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { createTestApp, LOCAL_HEADERS, ORIGIN } from './app-support.ts';
import { TOKEN_LOGIN } from './fake-github.ts';
import { repoWithRemote, startGitHubStub, type GitHubStub } from './ship-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const AVATAR_HOST = 'avatars.githubusercontent.com';

let t: TestDb;
let github: GitHubStub;
let secrets: SecretStore;
let app: ReturnType<typeof createTestApp>;
let base: string;
let avatarAsks: string[];

const withAvatars: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname !== AVATAR_HOST) return fetch(input, init);
  avatarAsks.push(url.pathname);
  if (url.pathname === '/broken') return new Response('nope', { status: 500 });
  return new Response(new Uint8Array(PNG), { headers: { 'content-type': 'image/png' } });
};

beforeEach(async () => {
  t = await createTestDb();
  github = await startGitHubStub();
  secrets = memorySecretStore();
  avatarAsks = [];
  forgetAvatars();
  base = await realpath(await mkdtemp(join(tmpdir(), 'spark-github-avatar-')));
  app = createTestApp(t, { secrets, fetch: withAvatars, githubApiUrl: github.url });
});

afterEach(async () => {
  await github.close();
  await t.cleanup();
  await rm(base, { recursive: true, force: true });
});

async function connectAndLoad(openedBy: string) {
  await secrets.set('github', 'ghp_test_token');
  await saveGitHubToken(t.db, t.workspaceId, {
    host: 'github.com',
    login: TOKEN_LOGIN,
    scopes: ['repo'],
    expiresAt: null,
    repos: [],
  });
  const repo = await repoWithRemote(base, 'widgets');
  await request(app)
    .post('/api/projects')
    .set(LOCAL_HEADERS)
    .set('Origin', ORIGIN)
    .send({ rootPath: repo.root })
    .expect(201);
  github.github.pulls.push({
    number: 1,
    owner: 'acme',
    repo: 'widgets',
    title: 'Change 1',
    body: '',
    head: 'change-1',
    base: 'main',
    draft: false,
    state: 'open',
    html_url: 'https://github.com/acme/widgets/pull/1',
    openedBy,
    openedByAvatar: `https://${AVATAR_HOST}/${openedBy}`,
    via: 'token',
    sha: 'a'.repeat(40),
    updated_at: new Date().toISOString(),
    requestedReviewers: [TOKEN_LOGIN],
  });
  await request(app).get('/api/github/inbox').set(LOCAL_HEADERS).expect(200);
}

const avatar = (query: string) =>
  request(app).get(`/api/github/inbox/avatar?${query}`).set(LOCAL_HEADERS);

describe('GitHub inbox avatars', () => {
  it("serves an inbox author's picture as an image, asking GitHub once", async () => {
    await connectAndLoad('mira_acme');
    const first = await avatar('host=github.com&login=mira_acme').expect(200);
    expect(first.headers['content-type']).toBe('image/png');
    expect(first.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(first.body as Buffer)).toEqual(PNG);
    await avatar('host=github.com&login=MIRA_ACME').expect(200);
    expect(avatarAsks).toEqual(['/mira_acme']);
  });

  it('answers 404 for someone not in the inbox, another host or a failed download', async () => {
    await connectAndLoad('broken');
    await avatar('host=github.com&login=nobody').expect(404);
    await avatar('host=ghe.acme.dev&login=broken').expect(404);
    await avatar('host=github.com&login=broken').expect(404);
    expect(avatarAsks).toEqual(['/broken']);
  });

  it('refuses a malformed host or login', async () => {
    await avatar('host=github.com&login=a/b').expect(400);
    await avatar('host=git%20hub&login=alice').expect(400);
    await avatar('login=alice').expect(400);
  });
});
