import { titleFromMessage } from '@spark-outpost/contracts';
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
    const say = async (conversationId: string, content: string) => {
      await db.query(
        `INSERT INTO messages (id, conversation_id, role, content)
         VALUES ($1, $2, 'user', $3)`,
        [newId(), conversationId, content],
      );
    };
    const placeholder = await seed('Camp conversation · shop', 'shop');
    const bare = await seed('Camp conversation', 'bare');
    const renamed = await seed('Release planning', 'web');
    const talked = await seed('Camp conversation · api', 'api');
    await say(talked, 'Plan deeper Team Map hierarchies\nand split the work');
    await say(talked, 'merge when green');
    const wordy = 'Rework the delegation policy so every slice names its done criteria';
    const longWinded = await seed('Camp conversation · docs', 'docs');
    await say(longWinded, wordy);
    const unbroken = 'Investigate camp_conversation_id/parent_conversation_id pointer drift';
    const noSpace = await seed('Camp conversation · api2', 'api2');
    await say(noSpace, unbroken);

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
    expect(await read(talked)).toEqual({
      title: 'Plan deeper Team Map hierarchies',
      title_source: 'message',
    });
    expect(await read(longWinded)).toEqual({
      title: titleFromMessage(wordy),
      title_source: 'message',
    });
    expect(await read(noSpace)).toEqual({
      title: titleFromMessage(unbroken),
      title_source: 'message',
    });
  });
});
