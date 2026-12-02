import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { JIRA_EMAIL, JIRA_ME, JIRA_TOKEN } from '../../test/fake-jira.ts';
import { LINEAR_KEY, LINEAR_ME } from '../../test/fake-linear.ts';
import { startTicketStubs, type TicketStubs } from '../../test/ticket-support.ts';
import { jiraSource } from './jira.ts';
import { linearSource } from './linear.ts';

let stubs: TicketStubs;

beforeAll(async () => {
  stubs = await startTicketStubs();
});

afterAll(async () => {
  await stubs.close();
});

const NO_MOVES = { statusMap: {}, moveStatuses: {} };
const linear = () => linearSource(LINEAR_KEY, NO_MOVES, fetch, stubs.linearUrl);
const jira = () =>
  jiraSource({ siteUrl: stubs.jiraUrl, email: JIRA_EMAIL, apiToken: JIRA_TOKEN }, NO_MOVES, fetch);

describe('Linear search and assign', () => {
  it('searches every visible ticket and reports its assignee', async () => {
    const found = await linear().search({ q: '', assignee: 'anyone' });
    expect(found.map((ticket) => [ticket.key, ticket.assignedTo?.name ?? null])).toEqual([
      ['ENG-12', 'Alex Example'],
      ['ENG-13', 'Alex Example'],
      ['ENG-15', 'Jordan Lee'],
      ['ENG-16', null],
      ['OPS-4', 'Alex Example'],
    ]);
    expect((await linear().search({ q: 'upload', assignee: 'anyone' })).map((t) => t.key)).toEqual([
      'ENG-16',
    ]);
    expect((await linear().search({ q: 'eng-15', assignee: 'anyone' })).map((t) => t.key)).toEqual([
      'ENG-15',
    ]);
    expect((await linear().search({ q: '', assignee: 'unassigned' })).map((t) => t.key)).toEqual([
      'ENG-16',
    ]);
    expect((await linear().search({ q: '', assignee: 'others' })).map((t) => t.key)).toEqual([
      'ENG-15',
    ]);
  });

  it('reads the extra summary fields and assigns or clears the assignee', async () => {
    const summary = await linear().getSummary('ENG-12');
    expect(summary).toMatchObject({
      priorityRank: 2,
      priority: 'High',
      labels: ['bug'],
      assignedTo: { id: 'user-1', name: 'Alex Example' },
    });
    await linear().assign('ENG-16', 'user-1');
    expect((await linear().getSummary('ENG-16')).assignedTo?.id).toBe('user-1');
    await linear().assign('ENG-16', null);
    expect((await linear().getSummary('ENG-16')).assignedTo).toBeNull();
  });

  it('lists open tickets the user created, whoever they are assigned to', async () => {
    for (const key of ['ENG-14', 'ENG-15', 'ENG-16']) {
      stubs.linear.issues.find((item) => item.identifier === key)!.creatorId = LINEAR_ME;
    }
    const found = await linear().search({ q: '', assignee: 'anyone', createdBy: 'me' });
    expect(found.map((ticket) => ticket.key)).toEqual(['ENG-15', 'ENG-16']);
  });

  it('lists tickets done recently', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-09-30T12:00:00Z') });
    const done = await linear()
      .listAssigned({ status: 'done', doneWithinDays: 7 })
      .finally(() => vi.useRealTimers());
    expect(done.map((ticket) => [ticket.key, ticket.doneAt])).toEqual([
      ['ENG-14', '2026-09-27T08:00:00.000Z'],
    ]);
  });
});

describe('Jira search and assign', () => {
  it('searches everyone by default and filters by assignee', async () => {
    const found = await jira().search({ q: 'upload', assignee: 'anyone' });
    expect(found.map((ticket) => [ticket.key, ticket.assignedTo?.id ?? null])).toEqual([
      ['WEB-437', 'acc-2'],
      ['API-95', null],
    ]);
    expect((await jira().search({ q: '', assignee: 'unassigned' })).map((t) => t.key)).toEqual([
      'API-95',
    ]);
  });

  it('lists open tickets the user reported, whoever they are assigned to', async () => {
    for (const key of ['WEB-420', 'WEB-437', 'API-95']) {
      stubs.jira.issues.find((item) => item.key === key)!.reporter = JIRA_ME;
    }
    const found = await jira().search({ q: '', assignee: 'anyone', createdBy: 'me' });
    expect(found.map((ticket) => ticket.key).sort()).toEqual(['API-95', 'WEB-437']);
    expect(stubs.jira.jql.at(-1)).toBe(
      'statusCategory != Done AND reporter = currentUser() ORDER BY updated DESC',
    );
  });

  it('assigns through the assignee endpoint and explains a refusal', async () => {
    await jira().assign('API-95', 'acc-1');
    expect((await jira().getSummary('API-95')).assignedTo).toEqual({
      id: 'acc-1',
      name: 'Alex Example',
    });
    stubs.jira.denyAssign.add('WEB');
    await expect(jira().assign('WEB-437', 'acc-1')).rejects.toMatchObject({ status: 403 });
  });
});
