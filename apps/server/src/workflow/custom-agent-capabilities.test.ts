import { describe, expect, it } from 'vitest';
import type { Db } from '../persistence/db.ts';
import { getCapabilities } from '../persistence/chat-settings.ts';
import { recordCapabilities } from './run-metadata.ts';

function recordingDb() {
  const queries: string[] = [];
  const db = {
    query: async (text: string) => {
      queries.push(text);
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Db;
  return { db, queries };
}

const report = {
  models: [{ id: 'sonnet', label: 'Sonnet', description: null }],
  efforts: [],
  defaultModel: null,
};

describe('capabilities of a custom agent', () => {
  it('are not saved under the shared acp provider after a turn', async () => {
    const { db, queries } = recordingDb();
    await recordCapabilities(db, { workspaceId: 'w', provider: 'acp' }, report);
    expect(queries).toEqual([]);
  });

  it('read as none, so a later message in the chat still finds its run target', async () => {
    const { db, queries } = recordingDb();
    await expect(getCapabilities(db, 'w', 'acp')).resolves.toBeNull();
    expect(queries).toEqual([]);
  });

  it('are still read for a gated provider', async () => {
    const { db, queries } = recordingDb();
    await expect(getCapabilities(db, 'w', 'claude')).resolves.toBeNull();
    expect(queries.length).toBeGreaterThan(0);
  });
});
