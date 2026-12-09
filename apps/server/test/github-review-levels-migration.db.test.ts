import { describe, expect, it } from 'vitest';
import { ensureLocalWorkspace } from '../src/persistence/conversations.ts';
import { runMigrations } from '../src/persistence/migrate.ts';
import { migratedUpTo } from './migration-support.ts';

const LEVELS_MIGRATION = '0333_github_review_levels.sql';

const CASES = [
  { reviewer: true, auto: false, post: false, approve: false, level: 'off' },
  { reviewer: true, auto: false, post: true, approve: true, level: 'off' },
  { reviewer: true, auto: true, post: false, approve: false, level: 'review' },
  { reviewer: true, auto: true, post: true, approve: false, level: 'comment' },
  { reviewer: true, auto: true, post: true, approve: true, level: 'approve' },
  { reviewer: false, auto: false, post: true, approve: false, level: 'off' },
];

describe('GitHub review levels', () => {
  const state = migratedUpTo(LEVELS_MIGRATION);

  for (const row of CASES) {
    it(`maps reviewer=${row.reviewer} auto=${row.auto} post=${row.post} approve=${row.approve} to ${row.level}`, async () => {
      const { db } = state;
      const workspaceId = await ensureLocalWorkspace(db);
      await db.query(
        `INSERT INTO github_review_settings
           (workspace_id, reviewer_kind, reviewer_id, auto_review, may_post, may_approve)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          workspaceId,
          row.reviewer ? 'workflow' : null,
          row.reviewer ? 'deep-review' : null,
          row.auto,
          row.post,
          row.approve,
        ],
      );

      await runMigrations(db);

      const { rows } = await db.query<{ default_level: string }>(
        'SELECT default_level FROM github_review_settings WHERE workspace_id = $1',
        [workspaceId],
      );
      expect(rows).toEqual([{ default_level: row.level }]);
    });
  }
});
