import { describe, expect, it } from 'vitest';
import { ensureLocalWorkspace } from '../src/persistence/conversations.ts';
import { newId } from '../src/persistence/ids.ts';
import { runMigrations } from '../src/persistence/migrate.ts';
import { migratedUpTo } from './migration-support.ts';

const TITLE_MIGRATION = '0360_camp_chat_title.sql';

describe('upgrading a camp conversation to an ordinary title', () => {
  const state = migratedUpTo(TITLE_MIGRATION);

  it('frees one still carrying the placeholder and leaves a renamed one alone', async () => {
    const { db } = state;
    const workspaceId = await ensureLocalWorkspace(db);
    const seed = async (title: string, root: string) => {
      const id = newId();
      await db.query(
        `INSERT INTO conversations (id, workspace_id, title, title_source)
         VALUES ($1, $2, $3, 'user')`,
        [id, workspaceId, title],
      );
      await db.query(
        `INSERT INTO projects (id, workspace_id, name, root_path, camp_conversation_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [newId(), workspaceId, root, `/tmp/${root}`, id],
      );
      return id;
    };
    const placeholder = await seed('Camp conversation · shop', 'shop');
    const bare = await seed('Camp conversation', 'bare');
    const renamed = await seed('Release planning', 'web');

    await runMigrations(db);

    const read = async (id: string) => {
      const { rows } = await db.query<{ title: string; title_source: string }>(
        'SELECT title, title_source FROM conversations WHERE id = $1',
        [id],
      );
      return rows[0];
    };
    expect(await read(placeholder)).toEqual({ title: 'New chat', title_source: 'message' });
    expect(await read(bare)).toEqual({ title: 'New chat', title_source: 'message' });
    expect(await read(renamed)).toEqual({ title: 'Release planning', title_source: 'user' });
  });
});
