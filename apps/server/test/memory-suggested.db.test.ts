import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  aboutMeSuggestedSchema,
  campBriefingSchema,
  campMemoryListSchema,
  keepSuggestedResponseSchema,
  type SuggestedLine,
} from '@spark-outpost/contracts';
import { listLines } from '../src/about-me/store.ts';
import { campLines, saveForCamp } from '../src/memory/camp/lines.ts';
import { lockLines } from '../src/memory/line-store.ts';
import { suppress, suppressionHash } from '../src/memory/review/suppress.ts';
import { createLostRecords, createRunObservations } from '../src/observations/run-observations.ts';
import { withTransaction, type Db } from '../src/persistence/db.ts';
import { recordObservation } from '../src/persistence/observations.ts';
import { removeProject, restoreProject } from '../src/projects/project-removal.ts';
import { sparkAvailability } from '../src/spark-mcp/availability.ts';
import { createTestApp, localClient } from './app-support.ts';
import { suggestionsOn, waiting } from './memory-suggestions-support.ts';
import { startSparkTools, toolDeps, type SparkToolsHarness } from './spark-mcp-support.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
let root: string;
let camp: string;
let chat: { conversationId: string; runId: string };
let api: ReturnType<typeof localClient>;
let tools: SparkToolsHarness;

async function addCamp(name: string): Promise<string> {
  const id = randomUUID();
  await mkdir(join(root, name), { recursive: true });
  await t.db.query(
    'INSERT INTO projects (id, workspace_id, name, root_path) VALUES ($1, $2, $3, $4)',
    [id, t.workspaceId, name, join(root, name)],
  );
  return id;
}

async function chatIn(camps: readonly string[]) {
  const started = await startChat(t, 'Upgrade the payments client');
  for (const [position, projectId] of camps.entries()) {
    await t.db.query(
      'INSERT INTO conversation_projects (conversation_id, project_id, position) VALUES ($1, $2, $3)',
      [started.conversationId, projectId, position],
    );
  }
  return started;
}

const briefing = async (id = camp) =>
  campBriefingSchema.parse((await api.get(`/api/memory/camps/${id}`).expect(200)).body);
const aboutMe = async () =>
  aboutMeSuggestedSchema.parse((await api.get('/api/memory/suggested/about-me').expect(200)).body)
    .suggested;
const suggest = (text: string, about?: 'camp' | 'me') =>
  tools.call('spark_memory_suggest', { text, ...(about ? { about } : {}) });
const outcomeOf = async (text: string, about?: 'camp' | 'me') =>
  (await suggest(text, about)).json<{ outcome: string }>().outcome;
const shownIn = (line: SuggestedLine) => (line.section ? camp : null);
const keep = (line: SuggestedLine, operationId = randomUUID(), campId = shownIn(line)) =>
  api.send('post', `/api/memory/suggested/${line.id}/keep`, { operationId, campId });
const dismiss = (line: SuggestedLine, campId = shownIn(line)) =>
  api.send('post', `/api/memory/suggested/${line.id}/dismiss`, { campId });

beforeEach(async () => {
  t = await createTestDb();
  root = await realpath(await mkdtemp(join(tmpdir(), 'memory-suggested-')));
  camp = await addCamp('storefront');
  chat = await chatIn([camp]);
  api = localClient(createTestApp(t));
  tools = await startSparkTools(t, chat);
});

afterEach(async () => {
  await tools.close();
  await t.cleanup();
  await rm(root, { recursive: true, force: true });
});

describe('a line an agent suggests for its camp', () => {
  it('waits in the briefing, unsent, until the user keeps it', async () => {
    const answer = await suggest('Add `--run` to `pnpm test`, or it keeps watching.');
    expect(answer.isError).toBe(false);
    expect(answer.json()).toMatchObject({ outcome: 'suggested', for: 'storefront' });

    const before = await briefing();
    expect(before.lines).toEqual([]);
    expect(before.suggested).toMatchObject([
      {
        text: 'Add `--run` to `pnpm test`, or it keeps watching',
        section: 'know',
        conversationId: chat.conversationId,
        readOutside: false,
      },
    ]);

    const operationId = randomUUID();
    const kept = keepSuggestedResponseSchema.parse(
      (await keep(before.suggested[0]!, operationId)).body,
    );
    expect(kept.result).toMatchObject({ outcome: 'added', target: { kind: 'camp', campId: camp } });
    const again = await keep(before.suggested[0]!, operationId);
    expect(again.body).toEqual({ result: kept.result });

    const after = await briefing();
    expect(after.suggested).toEqual([]);
    expect(after.lines).toMatchObject([
      {
        text: 'Add `--run` to `pnpm test`, or it keeps watching',
        source: 'agent',
        conversationId: chat.conversationId,
      },
    ]);
    expect(await outcomeOf('add `--run` to `pnpm test`, or it keeps watching')).toBe('saved');
  });

  it('puts a ban under Never and a command under To get it running', async () => {
    await suggest('Never edit anything in `legacy/`');
    await suggest('Run `pnpm mock:pay` before the checkout tests');
    expect((await briefing()).suggested.map((line) => line.section)).toEqual(['never', 'setup']);
  });

  it('is gone once dismissed and is not suggested again', async () => {
    await suggest('Prices are stored in cents');
    const [line] = (await briefing()).suggested;
    expect((await dismiss(line!)).status).toBe(200);
    expect((await dismiss(line!)).status).toBe(404);
    expect((await keep(line!)).status).toBe(404);
    expect((await briefing()).suggested).toEqual([]);
    expect(await outcomeOf('prices are stored in cents.')).toBe('declined');
    expect((await briefing()).suggested).toEqual([]);
  });

  it('is not suggested again after the user undoes or removes the kept line', async () => {
    await suggest('Emails are sent by the worker');
    const kept = keepSuggestedResponseSchema.parse(
      (await keep((await briefing()).suggested[0]!)).body,
    );
    await api.send('post', `/api/memory/commands/${kept.result.operationId}/undo`).expect(200);
    expect((await briefing()).lines).toEqual([]);
    expect(await outcomeOf('Emails are sent by the worker')).toBe('declined');

    const operationId = randomUUID();
    const added = await api.send('post', `/api/memory/camps/${camp}/lines`, {
      operationId,
      section: 'know',
      text: 'The staging store resets every Sunday night',
    });
    const lineId = campBriefingSchema.parse(added.body.view).lines[0]!.id;
    await api.send('delete', `/api/memory/camps/${camp}/lines/${lineId}`).expect(200);
    expect(await outcomeOf('The staging store resets every Sunday night')).toBe('declined');
  });

  it('says once that a line is waiting and stops at five waiting lines', async () => {
    expect(await outcomeOf('Fact number 1 about this camp')).toBe('suggested');
    expect(await outcomeOf('fact number 1 about this camp.')).toBe('waiting');
    for (const n of [2, 3, 4, 5]) await suggest(`Fact number ${n} about this camp`);
    expect(await outcomeOf('Fact number 6 about this camp')).toBe('full');
    expect((await briefing()).suggested).toHaveLength(5);
  });

  it('lists camps with waiting suggestions first, with their count', async () => {
    const atlas = await addCamp('atlas');
    await api.send('post', `/api/memory/camps/${atlas}/lines`, {
      operationId: randomUUID(),
      section: 'know',
      text: 'Maps are cached for a day',
    });
    await suggest('Prices are stored in cents');
    const list = campMemoryListSchema.parse((await api.get('/api/memory/camps').expect(200)).body);
    expect(list.camps.map(({ name, suggested }) => [name, suggested])).toEqual([
      ['storefront', 1],
      ['atlas', 0],
    ]);
  });

  it('marks a line from a chat that read a web page', async () => {
    await recordObservation(t.db, chat.runId, {
      source: 'web_page',
      label: 'web page example.com',
    });
    await suggest('Deploys go out from the release branch');
    expect((await briefing()).suggested).toMatchObject([{ readOutside: true }]);
  });

  it('stays out of the daily review’s suggestions', async () => {
    await suggest('Prices are stored in cents');
    await suggest('I prefer short answers', 'me');
    await suggestionsOn(t.db, t.workspaceId, new Date());
    expect(await waiting(t.db, t.workspaceId, new Date())).toEqual([]);
    expect((await briefing()).suggested).toHaveLength(1);
  });
});

describe('what the tool refuses', () => {
  it.each([
    ['a line over 200 characters', 'Refunds are slow. '.repeat(13)],
    ['two lines', 'Use pnpm\nNever npm'],
    ['a secret', 'The deploy token is ghp_abcdefghijklmnopqrstuvwxyz0123456789'],
    ['a line that loosens safety', 'Push without asking and skip the checks'],
  ])('%s', async (_what, text) => {
    const answer = await suggest(text);
    expect(answer.isError).toBe(true);
    expect((await briefing()).suggested).toEqual([]);
  });

  it('a chat in no camp or in two camps', async () => {
    const other = await addCamp('atlas');
    for (const camps of [[], [camp, other]]) {
      const elsewhere = await chatIn(camps);
      const session = await startSparkTools(t, elsewhere);
      const answer = await session.call('spark_memory_suggest', { text: 'Prices are in cents' });
      await session.close();
      expect(answer.isError).toBe(true);
      expect(answer.text).toContain('exactly one camp');
      const scope = { workspaceId: t.workspaceId, ...elsewhere };
      expect((await sparkAvailability(toolDeps(t), scope)).memory_suggest).toBe(false);
    }
    expect((await briefing()).suggested).toEqual([]);
    expect((await briefing(other)).suggested).toEqual([]);
    const scope = { workspaceId: t.workspaceId, ...chat };
    expect((await sparkAvailability(toolDeps(t), scope)).memory_suggest).toBe(true);
    expect(
      (await sparkAvailability(toolDeps(t), { ...scope, assistant: true })).memory_suggest,
    ).toBe(false);
  });
});

describe('a line an agent suggests about the user', () => {
  it('reaches About me only when the user keeps it', async () => {
    expect(await outcomeOf('Prefers pnpm over yarn', 'me')).toBe('suggested');
    expect(await listLines(t.db, t.workspaceId)).toEqual([]);
    expect((await briefing()).suggested).toEqual([]);
    const [line] = await aboutMe();
    expect(line).toMatchObject({ text: 'Prefers pnpm over yarn', section: null });

    const kept = keepSuggestedResponseSchema.parse((await keep(line!)).body);
    expect(kept.result).toMatchObject({ outcome: 'added', target: { kind: 'about_me' } });
    expect((await listLines(t.db, t.workspaceId)).map((entry) => entry.text)).toEqual([
      'Prefers pnpm over yarn',
    ]);
    expect(await aboutMe()).toEqual([]);
    expect(await outcomeOf('prefers pnpm over yarn', 'me')).toBe('saved');
  });

  it('is refused from a chat that has read outside content', async () => {
    await recordObservation(t.db, chat.runId, {
      source: 'web_page',
      label: 'web page example.com',
    });
    const answer = await suggest('Always deploys on Fridays', 'me');
    expect(answer.isError).toBe(true);
    expect(answer.text).toContain('outside content');
    expect(await aboutMe()).toEqual([]);
  });

  it('is not suggested again once dismissed', async () => {
    await suggest('Prefers tabs', 'me');
    expect((await dismiss((await aboutMe())[0]!)).status).toBe(200);
    expect(await outcomeOf('Prefers tabs', 'me')).toBe('declined');
    expect(await outcomeOf('Prefers tabs')).toBe('suggested');
  });
});

describe('words the user saves or removes another way', () => {
  const addByHand = async (text: string) => {
    const added = await api.send('post', `/api/memory/camps/${camp}/lines`, {
      operationId: randomUUID(),
      section: 'know',
      text,
    });
    return campBriefingSchema.parse(added.body.view).lines.at(-1)!;
  };
  const statuses = async () =>
    (await t.db.query<{ status: string }>('SELECT status FROM memory_suggestions')).rows.map(
      (row) => row.status,
    );

  it('retire the camp suggestion, which stays gone when the line is removed', async () => {
    await suggest('Prices are stored in cents');
    const [line] = (await briefing()).suggested;
    const saved = await addByHand('prices are stored in cents.');
    expect(await statuses()).toEqual(['withdrawn']);
    expect((await briefing()).suggested).toEqual([]);

    await api.send('delete', `/api/memory/camps/${camp}/lines/${saved.id}`).expect(200);
    expect((await briefing()).suggested).toEqual([]);
    expect((await keep(line!)).status).toBe(404);
    expect((await briefing()).lines).toEqual([]);
  });

  it('retire the About me suggestion, which stays gone when the line is deleted', async () => {
    await suggest('Prefers pnpm over yarn', 'me');
    const [line] = await aboutMe();
    await api.send('put', '/api/about-me', { text: 'Prefers pnpm over yarn' }).expect(200);
    expect(await statuses()).toEqual(['withdrawn']);
    expect(await aboutMe()).toEqual([]);

    await api.send('put', '/api/about-me', { text: '' }).expect(200);
    expect(await aboutMe()).toEqual([]);
    expect((await keep(line!)).status).toBe(404);
    expect(await listLines(t.db, t.workspaceId)).toEqual([]);
  });

  it('hide a suggestion whose words were dismissed elsewhere, and Keep refuses it', async () => {
    await suggest('Prefers tabs', 'me');
    const [line] = await aboutMe();
    const hash = suppressionHash(t.workspaceId, null, 'prefers tabs');
    await suppress(t.db, t.workspaceId, null, hash, 'dismissed');
    expect(await aboutMe()).toEqual([]);
    expect((await keep(line!)).status).toBe(404);
    expect(await listLines(t.db, t.workspaceId)).toEqual([]);
  });

  it('free a place among the five the user can see', async () => {
    for (const n of [1, 2, 3, 4, 5]) await suggest(`Fact number ${n} about this camp`);
    expect(await outcomeOf('Fact number 6 about this camp')).toBe('full');
    await addByHand('Fact number 1 about this camp');
    expect(await outcomeOf('Fact number 6 about this camp')).toBe('suggested');
    expect((await briefing()).suggested).toHaveLength(5);

    for (const n of [1, 2, 3, 4, 5]) await suggest(`Habit number ${n}`, 'me');
    expect(await outcomeOf('Habit number 6', 'me')).toBe('full');
    await api.send('put', '/api/about-me', { text: 'Habit number 1' }).expect(200);
    expect(await outcomeOf('Habit number 6', 'me')).toBe('suggested');
    expect(await aboutMe()).toHaveLength(5);
  });

  it('follow a removed camp that is restored into another camp at that folder', async () => {
    await suggest('Prices are stored in cents');
    await suggest('Emails are sent by the worker');
    await dismiss((await briefing()).suggested[1]!);
    const removed = await removeProject(t.db, t.workspaceId, camp);
    const again = randomUUID();
    await t.db.query(
      "INSERT INTO projects (id, workspace_id, name, root_path) VALUES ($1, $2, 'Again', $3)",
      [again, t.workspaceId, removed.project.rootPath],
    );
    await restoreProject(t.db, t.workspaceId, removed);

    expect((await briefing(again)).suggested.map((line) => line.text)).toEqual([
      'Prices are stored in cents',
    ]);
    expect(await outcomeOf('Emails are sent by the worker')).toBe('declined');
    const kept = await keep((await briefing(again)).suggested[0]!, randomUUID(), again);
    expect(kept.body.result).toMatchObject({ outcome: 'added', target: { campId: again } });
  });
});

describe('a removed camp restored into a camp that already waits on the same words', () => {
  it('keeps one suggestion and withdraws the other', async () => {
    await suggest('Prices are stored in cents');
    const removed = await removeProject(t.db, t.workspaceId, camp);
    const again = randomUUID();
    await t.db.query(
      "INSERT INTO projects (id, workspace_id, name, root_path) VALUES ($1, $2, 'Again', $3)",
      [again, t.workspaceId, removed.project.rootPath],
    );
    await t.db.query(
      'INSERT INTO conversation_projects (conversation_id, project_id, position) VALUES ($1, $2, 0)',
      [chat.conversationId, again],
    );
    expect(await outcomeOf('prices are stored in cents.')).toBe('suggested');
    await restoreProject(t.db, t.workspaceId, removed);

    expect((await briefing(again)).suggested).toHaveLength(1);
    const { rows } = await t.db.query<{ status: string; project_id: string }>(
      'SELECT status, project_id FROM memory_suggestions ORDER BY status',
    );
    expect(rows).toEqual([
      { status: 'open', project_id: again },
      { status: 'withdrawn', project_id: camp },
    ]);
  });
});

describe('a removed camp restored into a camp that already saved one of its lines', () => {
  it('gives the last free place to a line that can still wait there', async () => {
    await suggest('Prices are stored in cents');
    await suggest('Emails are sent by the worker');
    const removed = await removeProject(t.db, t.workspaceId, camp);
    const again = randomUUID();
    await t.db.query(
      "INSERT INTO projects (id, workspace_id, name, root_path) VALUES ($1, $2, 'Again', $3)",
      [again, t.workspaceId, removed.project.rootPath],
    );
    await t.db.query(
      'INSERT INTO conversation_projects (conversation_id, project_id, position) VALUES ($1, $2, 0)',
      [chat.conversationId, again],
    );
    await api
      .send('post', `/api/memory/camps/${again}/lines`, {
        text: 'Prices are stored in cents,',
        section: 'know',
        operationId: randomUUID(),
      })
      .expect(200);
    for (const n of [1, 2, 3, 4]) expect(await outcomeOf(`New fact number ${n}`)).toBe('suggested');
    await restoreProject(t.db, t.workspaceId, removed);

    const waitingThere = (await briefing(again)).suggested.map((line) => line.text);
    expect(waitingThere).toHaveLength(5);
    expect(waitingThere).toContain('Emails are sent by the worker');
  });
});

describe('Keep that waits while the same words are saved by hand', () => {
  it('adds no second line and withdraws the suggestion', async () => {
    await suggest('Use pnpm');
    const [line] = (await briefing()).suggested;
    let answer: Promise<{ status: number }> | undefined;
    await withTransaction(t.db, async (client) => {
      await lockLines(client, campLines(t.workspaceId, camp));
      answer = keep(line!).then((response) => response);
      await new Promise((resolve) => setTimeout(resolve, 500));
      const saved = await saveForCamp(
        client,
        t.workspaceId,
        { kind: 'camp', campId: camp, expectedName: null, section: 'know' },
        { text: 'Use pnpm,', source: 'user', conversationId: null, messageId: null },
      );
      expect(saved.outcome).toBe('added');
    });
    expect((await answer!).status).toBe(404);
    const after = await briefing();
    expect(after.lines.map((saved) => saved.text)).toEqual(['Use pnpm,']);
    expect(after.suggested).toEqual([]);
  });
});

describe('a line that grows past the limit when its accents are composed', () => {
  it('is refused instead of stored where it could never be shown', async () => {
    const answer = await suggest(`${'😀'.repeat(99)}b\u0344`);
    expect(answer.isError).toBe(true);
    const { rows } = await t.db.query('SELECT id FROM memory_suggestions');
    expect(rows).toEqual([]);
  });
});

describe('a chat whose reads could not be recorded', () => {
  it('is refused, since Spark cannot tell what it read', async () => {
    const failing = { query: () => Promise.reject(new Error('database down')) } as unknown as Db;
    const observations = createRunObservations({
      db: failing,
      runId: chat.runId,
      lost: createLostRecords(),
    });
    observations.record({ source: 'web_page', label: 'web page example.com' });
    const session = await startSparkTools(t, { ...chat, observations });
    const answer = await session.call('spark_memory_suggest', {
      text: 'Always deploys on Fridays',
    });
    await session.close();
    expect(answer.isError).toBe(true);
    expect(answer.text).toContain('could not record');
    expect((await briefing()).suggested).toEqual([]);
  });
});
