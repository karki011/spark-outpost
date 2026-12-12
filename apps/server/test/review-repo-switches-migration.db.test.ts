import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ensureLocalWorkspace } from '../src/persistence/conversations.ts';
import { runMigrations } from '../src/persistence/migrate.ts';
import { migratedUpTo } from './migration-support.ts';

const SWITCHES_MIGRATION = '0344_review_repo_switches.sql';

describe('review repository switches', () => {
  const state = migratedUpTo(SWITCHES_MIGRATION);

  async function oldSettings(defaultLevel: string, reviewer = true) {
    const workspaceId = await ensureLocalWorkspace(state.db);
    await state.db.query(
      `INSERT INTO github_review_settings (workspace_id, reviewer_kind, reviewer_id, default_level)
       VALUES ($1, $2, $3, $4)`,
      [
        workspaceId,
        reviewer ? 'workflow' : null,
        reviewer ? 'deep-review' : null,
        reviewer ? defaultLevel : 'off',
      ],
    );
    return workspaceId;
  }

  const oldRepo = (workspaceId: string, repo: string, level: string, updatedAt: string) =>
    state.db.query(
      `INSERT INTO github_review_repos (workspace_id, repo_key, repo, level, updated_at)
       VALUES ($1, lower($2), $2, $3, $4)`,
      [workspaceId, repo, level, updatedAt],
    );

  const oldProject = (workspaceId: string, repo: string) =>
    state.db.query(
      `INSERT INTO projects (id, workspace_id, name, root_path, repo_host, repo, repo_key,
         repo_remote_key)
       VALUES ($1, $2, $3, $4, 'github.com', $5, lower('github.com/' || $5),
         lower('github.com/' || $5))`,
      [randomUUID(), workspaceId, repo, `/tmp/${randomUUID()}`, repo],
    );

  async function migrated(workspaceId: string) {
    await runMigrations(state.db);
    const settings = await state.db.query<{ auto_review: boolean }>(
      'SELECT auto_review FROM github_review_settings WHERE workspace_id = $1',
      [workspaceId],
    );
    const repos = await state.db.query<{ repo: string; slot: number | null }>(
      'SELECT repo, slot FROM github_review_repos WHERE workspace_id = $1 ORDER BY slot, repo',
      [workspaceId],
    );
    return {
      autoReview: settings.rows[0]?.auto_review,
      on: repos.rows.filter((row) => row.slot !== null).map((row) => row.repo),
      off: repos.rows.filter((row) => row.slot === null).map((row) => row.repo),
    };
  }

  it('switches on every repository whose level was above Off and turns Review automatically on', async () => {
    const workspaceId = await oldSettings('off');
    await oldRepo(workspaceId, 'Acme/Widgets', 'approve', '2026-11-01');
    await oldRepo(workspaceId, 'acme/docs', 'review', '2026-11-02');
    await oldRepo(workspaceId, 'acme/quiet', 'off', '2026-11-03');

    expect(await migrated(workspaceId)).toEqual({
      autoReview: true,
      on: ['acme/docs', 'Acme/Widgets'],
      off: [],
    });
  });

  it('leaves everything off when no repository was above Off', async () => {
    const workspaceId = await oldSettings('off');
    await oldRepo(workspaceId, 'acme/quiet', 'off', '2026-11-03');
    await oldProject(workspaceId, 'acme/widgets');

    expect(await migrated(workspaceId)).toEqual({ autoReview: false, on: [], off: [] });
  });

  it('switches on linked repositories that only had the default level', async () => {
    const workspaceId = await oldSettings('comment');
    await oldProject(workspaceId, 'acme/widgets');
    await oldProject(workspaceId, 'acme/widgets');
    await oldRepo(workspaceId, 'acme/docs', 'off', '2026-11-03');
    await oldProject(workspaceId, 'acme/docs');

    expect(await migrated(workspaceId)).toEqual({
      autoReview: true,
      on: ['acme/widgets'],
      off: [],
    });
  });

  it('keeps the 10 with the newest review activity when more were on', async () => {
    const workspaceId = await oldSettings('off');
    for (let index = 0; index < 12; index += 1) {
      await oldRepo(workspaceId, `acme/repo-${index}`, 'review', `2026-11-${10 + index}`);
    }
    await state.db.query(
      `INSERT INTO github_reviews (id, workspace_id, pull_id, pull_key, head_sha, reviewer_kind,
         reviewer_id, reviewer_name, source, state, due_at, requested_at)
       VALUES ($1, $2, 'acme/repo-0#3', 'acme/repo-0#3', 'abc', 'workflow', 'deep-review',
         'Deep review', 'manual', 'done', now(), now())`,
      [randomUUID(), workspaceId],
    );

    const after = await migrated(workspaceId);
    expect(after.autoReview).toBe(true);
    expect(after.on).toHaveLength(10);
    expect(after.on[0]).toBe('acme/repo-0');
    expect(after.off.toSorted()).toEqual(['acme/repo-1', 'acme/repo-2']);
  });

  it('switches nothing on without a reviewer', async () => {
    const workspaceId = await oldSettings('off', false);
    await oldRepo(workspaceId, 'acme/widgets', 'review', '2026-11-01');

    expect(await migrated(workspaceId)).toEqual({ autoReview: false, on: [], off: [] });
  });
});
