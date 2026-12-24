import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { githubInboxSchema, type GithubInbox } from '@spark-outpost/contracts';
import { cachedPulls } from '../src/github-inbox/cached.ts';
import { decorate } from '../src/github-inbox/load.ts';
import { gitHubDeps } from './pr-tracking-support.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { saveGitHubToken } from '../src/persistence/github-tokens.ts';
import { memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { createTestApp, LOCAL_HEADERS, ORIGIN } from './app-support.ts';
import { TOKEN_LOGIN, type FakePull } from './fake-github.ts';
import { repoWithRemote, startGitHubStub, type GitHubStub } from './ship-support.ts';
import { createTestDb, type TestDb } from './support.ts';

const SHA = 'a'.repeat(40);
const NEW_SHA = 'b'.repeat(40);

let t: TestDb;
let github: GitHubStub;
let secrets: SecretStore;
let app: ReturnType<typeof createTestApp>;
let base: string;
let conversationId: string;

beforeEach(async () => {
  t = await createTestDb();
  github = await startGitHubStub();
  secrets = memorySecretStore();
  base = await realpath(await mkdtemp(join(tmpdir(), 'spark-github-ready-')));
  app = createTestApp(t, { secrets, fetch, githubApiUrl: github.url });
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
  conversationId = (await createConversation(t.db, t.workspaceId, randomUUID())).id;
});

afterEach(async () => {
  await github.close();
  await t.cleanup();
  await rm(base, { recursive: true, force: true });
});

async function inbox(): Promise<GithubInbox> {
  const answer = await request(app)
    .get('/api/github/inbox?refresh=1')
    .set(LOCAL_HEADERS)
    .expect(200);
  return githubInboxSchema.parse(answer.body);
}

function pull(number: number, fields: Partial<FakePull> = {}): FakePull {
  const created: FakePull = {
    number,
    owner: 'acme',
    repo: 'widgets',
    title: `Change ${number}`,
    body: '',
    head: `spark/change-${number}`,
    base: 'main',
    draft: false,
    state: 'open',
    html_url: `https://github.com/acme/widgets/pull/${number}`,
    openedBy: TOKEN_LOGIN,
    via: 'token',
    sha: SHA,
    updated_at: new Date().toISOString(),
    checkRuns: [{ name: 'ci', status: 'completed', conclusion: 'success' }],
    ...fields,
  };
  github.github.pulls.push(created);
  return created;
}

interface WatchFields {
  branch?: string;
  base?: string;
  checks?: string;
  phase?: string;
  clean?: boolean;
}

async function chatOwns(number: number, fields: WatchFields = {}) {
  const clean = fields.clean ?? true;
  await t.db.query(
    `INSERT INTO pr_watches (id, workspace_id, conversation_id, host, owner, repo, number, url,
       branch, base, follow_up, checks, phase, head_sha, clean_head_sha, clean_since,
       last_polled_at)
     VALUES ($1, $2, $3, 'github.com', 'acme', 'widgets', $4, $5, $6, $7, true, $8, $9, $10,
       $11, $12, now())`,
    [
      randomUUID(),
      t.workspaceId,
      conversationId,
      number,
      `https://github.com/acme/widgets/pull/${number}`,
      fields.branch ?? `spark/change-${number}`,
      fields.base ?? 'main',
      fields.checks ?? 'passing',
      fields.phase ?? 'watching',
      SHA,
      clean ? SHA : null,
      clean ? new Date('2026-12-07T09:00:00Z') : null,
    ],
  );
}

const itemOf = (shown: GithubInbox, number: number) =>
  shown.items.find((item) => item.number === number);

describe('ready to merge on the Reviews page', () => {
  it('lists a chat’s clean pull request and drops it when a new head arrives', async () => {
    const created = pull(21);
    await chatOwns(21);

    expect(itemOf(await inbox(), 21)).toMatchObject({
      group: 'ready_to_merge',
      conversationId,
      ready: {
        state: 'ready',
        blockers: [],
        since: '2026-12-07T09:00:00.000Z',
        checkedHeadSha: SHA,
        stackedOn: null,
      },
    });

    created.sha = NEW_SHA;
    expect(itemOf(await inbox(), 21)).toMatchObject({
      group: 'waiting',
      ready: { state: 'almost', blockers: ['head'], since: null },
    });
  });

  it('holds back a pull request stacked on another open one', async () => {
    pull(22);
    pull(23, { base: 'spark/change-22' });
    await chatOwns(22);
    await chatOwns(23, { base: 'spark/change-22' });

    const shown = await inbox();
    expect(itemOf(shown, 22)).toMatchObject({ group: 'ready_to_merge' });
    expect(itemOf(shown, 23)).toMatchObject({
      group: 'waiting',
      ready: { state: 'almost', blockers: ['stacked'], stackedOn: 22 },
    });
  });

  it('names a running follow-up and leaves a pull request with more in its way out', async () => {
    pull(24);
    pull(25, { checkRuns: [{ name: 'ci', status: 'completed', conclusion: 'failure' }] });
    await chatOwns(24, { phase: 'fixing', clean: false });
    await chatOwns(25, { checks: 'failing', phase: 'fixing', clean: false });

    const shown = await inbox();
    expect(itemOf(shown, 24)).toMatchObject({
      group: 'waiting',
      ready: { state: 'almost', blockers: ['follow_up'] },
    });
    expect(itemOf(shown, 25)).toMatchObject({
      group: 'needs_fixes',
      ready: { state: 'waiting', blockers: ['checks', 'follow_up'] },
    });
  });

  it('keeps GitHub’s own grouping for a pull request no chat owns', async () => {
    pull(26);
    const shown = await inbox();
    expect(itemOf(shown, 26)).toMatchObject({ group: 'ready_to_merge', ready: null });
    expect(shown.repos).toEqual(['acme/widgets']);
  });
});

it('applies a repository score to own PRs even without a chat', async () => {
  pull(51);
  pull(52, {
    reviews: [
      ...Array.from({ length: 100 }, (_, i) => ({
        user: { login: 'reviewer' + i },
        state: 'COMMENTED',
        commit_id: SHA,
      })),
      { user: { login: 'judge[bot]' }, state: 'COMMENTED', commit_id: SHA, body: 'Score: 5/5' },
    ],
  });
  pull(53, {
    reviews: [
      { user: { login: 'judge[bot]' }, state: 'COMMENTED', commit_id: SHA, body: 'Score: 4/5' },
    ],
  });
  const passing = {
    user: { login: 'judge[bot]' },
    state: 'COMMENTED',
    commit_id: SHA,
    body: 'Score: 5/5',
  };
  pull(54, { reviews: [passing, { ...passing, state: 'DISMISSED' }] });
  pull(55, { reviews: Array.from({ length: 500 }, () => passing) });
  expect(itemOf(await inbox(), 53)?.group).toBe('ready_to_merge');
  await request(app)
    .patch('/api/profile')
    .set(LOCAL_HEADERS)
    .set('Origin', ORIGIN)
    .send({
      prFollowUpBots: ['judge[bot]'],
      prGoalEdit: {
        target: 'github.com/acme/widgets',
        goal: { score: { bot: 'judge[bot]', minimum: 5 }, cap: null },
      },
    })
    .expect(200);
  const read = await request(app).get('/api/github/inbox').set(LOCAL_HEADERS).expect(200);
  const fresh = githubInboxSchema.parse(read.body);
  expect(itemOf(fresh, 54)?.ready?.score?.actual).toBeNull();
  expect(itemOf(fresh, 55)?.ready?.score?.actual).toBeNull();
  expect(itemOf(fresh, 52)?.group).toBe('ready_to_merge');
  expect(itemOf(fresh, 53)?.ready?.score?.actual).toBe(4);
  expect(itemOf(fresh, 51)).toMatchObject({
    group: 'waiting',
    ready: { blockers: ['score'], score: { actual: null } },
  });
  const deps = gitHubDeps(t, github, secrets);
  const stored = {
    ...fresh,
    items: [
      { ...itemOf(fresh, 52)!, host: 'github.com', repoId: null, scores: { 'judge[bot]': 5 } },
    ],
  };
  await t.db.query(
    "INSERT INTO github_inbox_cache(workspace_id,scope,snapshot) VALUES($1,'saved',$2) ON CONFLICT(workspace_id) DO UPDATE SET scope=EXCLUDED.scope,snapshot=EXCLUDED.snapshot",
    [t.workspaceId, JSON.stringify(stored)],
  );
  const saved = await cachedPulls(deps, 'saved', fresh.windowDays);
  expect((await decorate(deps, saved!, []))[0]).toMatchObject({
    group: 'waiting',
    ready: { score: { actual: 5, unavailable: true } },
  });
  github.github.searchFailure = { status: 503, message: 'Unavailable' };
  expect(itemOf(await inbox(), 52)).toMatchObject({
    group: 'waiting',
    ready: { score: { actual: 5, unavailable: true } },
  });
});

it('wakes only changed watches once and preserves rate limits and disabled follow-up', async () => {
  const pulls = [31, 32, 33, 34].map((n) => pull(n));
  for (const p of pulls) await chatOwns(p.number);
  await t.db.query(
    "UPDATE pr_watches SET next_poll_at=now()+interval '5 minutes',rate_limit_until=case when number=33 then now()+interval '1 hour' end, follow_up=number<>34",
  );
  const due = async () =>
    (await t.db.query('SELECT number FROM pr_watches WHERE next_poll_at<=now()')).rows;
  await inbox();
  expect(await due()).toEqual([]);
  for (const p of pulls) if (p.number !== 32) p.sha = NEW_SHA;
  await inbox();
  expect(await due()).toEqual([{ number: 31 }]);
  await t.db.query("UPDATE pr_watches SET next_poll_at=now()+interval '5 minutes'");
  await inbox();
  expect(await due()).toEqual([]);
});
