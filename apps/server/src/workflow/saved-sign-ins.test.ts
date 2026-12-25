import { expect, it } from 'vitest';
import type { Queryable } from '../persistence/db.ts';
import { savedSignIns } from './saved-sign-ins.ts';

const signIn = {
  id: 's1',
  project_id: 'p1',
  label: 'Staging admin',
  origin: 'https://app.example.com',
  sites: ['https://auth.example.com'],
  purpose: 'checking the admin pages',
  keychain_ref: 'browser-sign-in:s1',
};

function database(projects: readonly string[]): Queryable {
  return {
    query: async (sql: string) => {
      if (sql.includes('FROM conversation_projects')) {
        return { rows: projects.map((id) => ({ id, root_path: `/repos/${id}` })) };
      }
      if (sql.includes('FROM browser_sign_ins')) return { rows: [signIn] };
      return { rows: [] };
    },
  } as unknown as Queryable;
}

const chat = { identity: { threadId: 'chat', runId: 'run' }, provider: 'claude' } as never;

it('lists the label, sites and purpose of the camp’s saved sign-ins and nothing from the keychain', async () => {
  expect(await savedSignIns(database(['p1']), chat, true)).toEqual([
    {
      id: 's1',
      label: 'Staging admin',
      sites: ['https://app.example.com', 'https://auth.example.com'],
      purpose: 'checking the admin pages',
    },
  ]);
});

it('lists none without the Browser pane, a camp, or for a session that never gets the sign-in tool', async () => {
  expect(await savedSignIns(database(['p1']), chat, false)).toEqual([]);
  expect(await savedSignIns(database([]), chat, true)).toEqual([]);
  const custom = { ...(chat as object), provider: 'acp' } as never;
  expect(await savedSignIns(database(['p1']), custom, true)).toEqual([]);
  const review = { ...(chat as object), reviewRun: true } as never;
  expect(await savedSignIns(database(['p1']), review, true)).toEqual([]);
});
