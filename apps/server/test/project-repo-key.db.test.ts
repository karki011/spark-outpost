import { mkdtemp, realpath, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { githubInboxSchema, type GithubInbox } from '@spark-outpost/contracts';
import { gitHubDepsOf } from '../src/api/ship-routes.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { setConversationProjects } from '../src/persistence/conversation-projects.ts';
import type { Queryable } from '../src/persistence/db.ts';
import { saveGitHubToken } from '../src/persistence/github-tokens.ts';
import { linkedRepos, repoLookupsSettled } from '../src/projects/repo-identity.ts';
import { memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { createTestApp, LOCAL_HEADERS, ORIGIN, testAppOptions } from './app-support.ts';
import { TOKEN_LOGIN, type FakePull } from './fake-github.ts';
import { git, repoWithRemote, startGitHubStub, type GitHubStub } from './ship-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const WIDGETS_ID = 4242;

let t: TestDb;
let github: GitHubStub;
let secrets: SecretStore;
let base: string;
let app: ReturnType<typeof createTestApp>;

const options = () => ({ secrets, fetch, githubApiUrl: github.url });

beforeEach(async () => {
  t = await createTestDb();
  github = await startGitHubStub();
  secrets = memorySecretStore();
  base = await realpath(await mkdtemp(join(tmpdir(), 'spark-repo-key-')));
  app = createTestApp(t, options());
  await secrets.set('github', 'ghp_test_token');
  await saveGitHubToken(t.db, t.workspaceId, {
    host: 'github.com',
    login: TOKEN_LOGIN,
    scopes: ['repo'],
    expiresAt: null,
    repos: [],
  });
});

afterEach(async () => {
  await repoLookupsSettled();
  await github.close();
  await t.cleanup();
  await rm(base, { recursive: true, force: true });
});

const send = (method: 'post' | 'put', url: string, body: object) =>
  request(app)[method](url).set(LOCAL_HEADERS).set('Origin', ORIGIN).send(body);

async function inbox(): Promise<GithubInbox> {
  const answer = await request(app)
    .get('/api/github/inbox?refresh=1')
    .set(LOCAL_HEADERS)
    .expect(200);
  return githubInboxSchema.parse(answer.body);
}

async function link(name: string): Promise<{ id: string; root: string }> {
  const repo = await repoWithRemote(base, name);
  git(repo.root, 'remote', 'set-url', 'origin', 'https://github.com/acme/widgets.git');
  const created = await send('post', '/api/projects', { rootPath: repo.root }).expect(201);
  return { id: (created.body as { id: string }).id, root: repo.root };
}

function pull(number: number, fields: Partial<FakePull> = {}) {
  github.github.pulls.push({
    number,
    owner: 'acme',
    repo: 'widgets',
    title: `Change ${number}`,
    body: '',
    head: `change-${number}`,
    base: 'main',
    draft: false,
    state: 'open',
    html_url: `https://github.com/acme/widgets/pull/${number}`,
    openedBy: 'alice',
    requestedReviewers: [TOKEN_LOGIN],
    via: 'token',
    sha: 'a'.repeat(40),
    updated_at: new Date().toISOString(),
    ...fields,
  });
}

async function stored(projectId: string) {
  const { rows } = await t.db.query<{
    repo_host: string | null;
    repo: string | null;
    repo_key: string | null;
    repo_id: string | null;
  }>('SELECT repo_host, repo, repo_key, repo_id FROM projects WHERE id = $1', [projectId]);
  return rows[0]!;
}

const githubDeps = () => gitHubDepsOf(testAppOptions(t, options()));

describe('the stored repository of a linked project', () => {
  it('is saved when the folder is linked and gets GitHub’s id on the next inbox load', async () => {
    github.github.repoIds.set('acme/widgets', WIDGETS_ID);
    const { id } = await link('widgets');
    expect(await stored(id)).toEqual({
      repo_host: 'github.com',
      repo: 'acme/widgets',
      repo_key: 'github.com/acme/widgets',
      repo_id: null,
    });
    pull(1);
    const shown = await inbox();
    expect(shown.items[0]).toMatchObject({ projectId: id, folder: { missing: false, clones: 1 } });
    await repoLookupsSettled();
    expect((await stored(id)).repo_id).toBe(String(WIDGETS_ID));
  });

  it('still matches when the folder is missing, and says so', async () => {
    const { id, root } = await link('widgets');
    pull(1);
    await rename(root, join(base, 'moved'));
    const shown = await inbox();
    expect(shown.items[0]).toMatchObject({
      projectId: id,
      folder: { missing: true, clones: 1 },
    });
    expect(shown.items[0]!.folder!.path).toContain('widgets');
    expect(await stored(id)).toMatchObject({ repo: 'acme/widgets' });
  });

  it('matches by id after a rename on GitHub and updates the stored name', async () => {
    github.github.repoIds.set('acme/widgets', WIDGETS_ID);
    const { id } = await link('widgets');
    await linkedRepos({ db: t.db, workspaceId: t.workspaceId, github: githubDeps() });
    await repoLookupsSettled();
    github.github.repoIds.delete('acme/widgets');
    github.github.repoIds.set('acme/gadgets', WIDGETS_ID);
    pull(1, {
      repo: 'gadgets',
      repoId: WIDGETS_ID,
      html_url: 'https://github.com/acme/gadgets/pull/1',
    });

    const shown = await inbox();

    expect(shown.items[0]).toMatchObject({ repo: 'acme/gadgets', projectId: id });
    expect(await stored(id)).toMatchObject({
      repo: 'acme/gadgets',
      repo_key: 'github.com/acme/gadgets',
      repo_id: String(WIDGETS_ID),
    });
    await inbox();
    expect((await stored(id)).repo).toBe('acme/gadgets');
  });

  it('picks the same clone every time: a present folder, then the most recently used', async () => {
    const first = await link('widgets-one');
    const second = await link('widgets-two');
    await t.db.query(`UPDATE projects SET created_at = now() - interval '2 days' WHERE id = $1`, [
      first.id,
    ]);
    pull(1);
    expect((await inbox()).items[0]).toMatchObject({
      projectId: second.id,
      folder: { clones: 2 },
    });
    await rename(second.root, join(base, 'away'));
    expect((await inbox()).items[0]).toMatchObject({
      projectId: first.id,
      folder: { missing: false, clones: 2 },
    });
  });

  it('keeps one consistent row when several loads refresh it at once', async () => {
    github.github.repoIds.set('acme/widgets', WIDGETS_ID);
    const { id } = await link('widgets');
    const deps = { db: t.db, workspaceId: t.workspaceId, github: githubDeps() };
    const results = await Promise.all([linkedRepos(deps), linkedRepos(deps), linkedRepos(deps)]);
    for (const repos of results) expect(repos).toHaveLength(1);
    await repoLookupsSettled();
    expect(await stored(id)).toMatchObject({
      repo: 'acme/widgets',
      repo_id: String(WIDGETS_ID),
    });
    const lookups = github.github.requests.filter((entry) => entry.path === '/repos/acme/widgets');
    expect(lookups.length).toBe(1);
    await linkedRepos(deps);
    await repoLookupsSettled();
    const again = github.github.requests.filter((entry) => entry.path === '/repos/acme/widgets');
    expect(again.length).toBe(lookups.length);
  });

  it('looks the repository up once when a load read its rows before another finished', async () => {
    github.github.repoIds.set('acme/widgets', WIDGETS_ID);
    await link('widgets');
    const deps = { db: t.db, workspaceId: t.workspaceId, github: githubDeps() };
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    const heldDb: Queryable = {
      query: (async (text: string, values?: unknown[]) => {
        const result = await t.db.query(text, values);
        if (!held && text.includes('repo_checked_at') && text.includes('workspace_id = $1')) {
          held = true;
          await gate;
        }
        return result;
      }) as Queryable['query'],
    };

    const stale = linkedRepos({ ...deps, db: heldDb });
    await expect.poll(() => held).toBe(true);
    await linkedRepos(deps);
    await repoLookupsSettled();
    release();
    await stale;
    await repoLookupsSettled();

    const lookups = github.github.requests.filter((entry) => entry.path === '/repos/acme/widgets');
    expect(lookups).toHaveLength(1);
  });

  it('survives a restart with the folder already gone', async () => {
    const { id, root } = await link('widgets');
    await rm(root, { recursive: true, force: true });
    app = createTestApp(t, options());
    pull(1);
    expect((await inbox()).items[0]).toMatchObject({ projectId: id, folder: { missing: true } });
  });

  it('forgets the repository when the folder no longer has a GitHub remote', async () => {
    const { id, root } = await link('widgets');
    git(root, 'remote', 'remove', 'origin');
    await linkedRepos({ db: t.db, workspaceId: t.workspaceId });
    expect(await stored(id)).toMatchObject({ repo_host: null, repo: null });
  });
});

describe('locating a moved folder', () => {
  it('re-points the same project, keeping its chats', async () => {
    const { id, root } = await link('widgets');
    const chatId = '7f0c2a52-63a8-4f35-9a7e-2a3c0e0f2b11';
    await createConversation(t.db, t.workspaceId, chatId, { title: 'Work' });
    await setConversationProjects(t.db, t.workspaceId, chatId, [id]);
    const moved = join(base, 'moved');
    await rename(root, moved);

    const answer = await send('put', `/api/projects/${id}/root`, { rootPath: moved }).expect(200);

    expect(answer.body).toMatchObject({ id, rootPath: moved });
    const chats = await t.db.query(
      'SELECT 1 FROM conversation_projects WHERE conversation_id = $1 AND project_id = $2',
      [chatId, id],
    );
    expect(chats.rowCount).toBe(1);
    pull(1);
    expect((await inbox()).items[0]).toMatchObject({ projectId: id, folder: { missing: false } });
  });

  it('refuses a folder that is a clone of another repository', async () => {
    const { id, root } = await link('widgets');
    await rename(root, join(base, 'moved'));
    const other = await repoWithRemote(base, 'notes');
    git(other.root, 'remote', 'set-url', 'origin', 'https://github.com/octo/notes.git');

    const answer = await send('put', `/api/projects/${id}/root`, { rootPath: other.root });

    expect(answer.status).toBe(400);
    expect(answer.body.error).toContain('octo/notes, not acme/widgets');
    const { rows } = await t.db.query<{ root_path: string }>(
      'SELECT root_path FROM projects WHERE id = $1',
      [id],
    );
    expect(rows[0]!.root_path).toBe(root);
  });

  it('refuses a folder another project already uses', async () => {
    const first = await link('widgets-one');
    const second = await link('widgets-two');
    const answer = await send('put', `/api/projects/${first.id}/root`, { rootPath: second.root });
    expect(answer.status).toBe(400);
    expect(answer.body.error).toContain('already linked');
  });
});
