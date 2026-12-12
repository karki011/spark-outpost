import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Teammate, TeammateList } from '@spark-outpost/contracts';
import { createTestApp, localClient } from './app-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let client: ReturnType<typeof localClient>;

beforeEach(async () => {
  t = await createTestDb();
  client = localClient(createTestApp(t));
});

afterEach(async () => {
  await t.cleanup();
});

async function create(name: string): Promise<Teammate> {
  const response = await client.send('post', '/api/teammates', { name });
  expect(response.status).toBe(201);
  return response.body as Teammate;
}

async function setSection(id: string, section: string | null) {
  return client.send('patch', `/api/teammates/${id}`, { section });
}

async function sections(): Promise<(string | null)[]> {
  const listed = (await client.get('/api/teammates')).body as TeammateList;
  return listed.teammates.map((teammate) => teammate.section);
}

it('starts a Spark with no section, sets a trimmed one and clears it', async () => {
  const pip = await create('Pip');
  expect(pip.section).toBeNull();

  const set = await setSection(pip.id, '  Code review  ');
  expect(set.status).toBe(200);
  expect(set.body).toMatchObject({ section: 'Code review' });
  expect(await sections()).toEqual(['Code review']);

  expect((await setSection(pip.id, '   ')).body).toMatchObject({ section: null });
  expect((await setSection(pip.id, 'Docs')).body).toMatchObject({ section: 'Docs' });
  expect((await setSection(pip.id, null)).body).toMatchObject({ section: null });
  expect(await sections()).toEqual([null]);
});

it('puts a Spark in an existing section whatever case it was typed in', async () => {
  const pip = await create('Pip');
  const wren = await create('Wren');
  const bolt = await create('Bolt');
  await setSection(pip.id, 'Code review');

  expect((await setSection(wren.id, 'code REVIEW')).body).toMatchObject({
    section: 'Code review',
  });
  expect((await setSection(bolt.id, 'Docs')).body).toMatchObject({ section: 'Docs' });
  expect(await sections()).toEqual(['Code review', 'Code review', 'Docs']);
});

it('lets the only Spark in a section respell it', async () => {
  const pip = await create('Pip');
  await setSection(pip.id, 'code review');

  expect((await setSection(pip.id, 'Code review')).body).toMatchObject({
    section: 'Code review',
  });
});

it('refuses a section that is too long or not on one line, and keeps the old one', async () => {
  const pip = await create('Pip');
  await setSection(pip.id, 'Docs');

  expect((await setSection(pip.id, 'x'.repeat(41))).status).toBe(400);
  expect((await setSection(pip.id, 'Docs\nand more')).status).toBe(400);
  expect((await setSection(pip.id, 'x'.repeat(40))).status).toBe(200);
  expect((await client.send('patch', `/api/teammates/${pip.id}`, { section: 7 })).status).toBe(400);
  expect(await sections()).toEqual(['x'.repeat(40)]);
});

it('leaves the section alone when another field changes', async () => {
  const pip = await create('Pip');
  await setSection(pip.id, 'Docs');

  const renamed = await client.send('patch', `/api/teammates/${pip.id}`, { role: 'Writer' });

  expect(renamed.body).toMatchObject({ role: 'Writer', section: 'Docs' });
});
