import type { Queryable } from './db.ts';

export interface SignInRow {
  id: string;
  project_id: string;
  label: string;
  origin: string;
  sites: string[];
  purpose: string;
  refused_site: string | null;
  keychain_ref: string;
  created_at: Date;
  updated_at: Date;
}

export interface NewSignInRow {
  id: string;
  projectId: string;
  label: string;
  origin: string;
  sites: readonly string[];
  purpose: string;
  keychainRef: string;
}

const COLUMNS =
  'id, project_id, label, origin, sites, purpose, refused_site, keychain_ref, created_at, updated_at';
const UNIQUE_VIOLATION = '23505';

export class SignInLabelTakenError extends Error {
  constructor() {
    super('This camp already has a sign-in with that label.');
  }
}

async function labelChecked<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if ((error as { code?: string }).code === UNIQUE_VIOLATION) throw new SignInLabelTakenError();
    throw error;
  }
}

export async function listSignInRows(db: Queryable, projectId: string): Promise<SignInRow[]> {
  const { rows } = await db.query<SignInRow>(
    `SELECT ${COLUMNS} FROM browser_sign_ins WHERE project_id = $1 ORDER BY lower(label)`,
    [projectId],
  );
  return rows;
}

export async function getSignInRow(
  db: Queryable,
  projectId: string,
  id: string,
): Promise<SignInRow | null> {
  const { rows } = await db.query<SignInRow>(
    `SELECT ${COLUMNS} FROM browser_sign_ins WHERE project_id = $1 AND id = $2`,
    [projectId, id],
  );
  return rows[0] ?? null;
}

export async function insertSignInRow(db: Queryable, row: NewSignInRow): Promise<SignInRow> {
  const { rows } = await labelChecked(
    db.query<SignInRow>(
      `INSERT INTO browser_sign_ins (id, project_id, label, origin, sites, keychain_ref, purpose)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLUMNS}`,
      [row.id, row.projectId, row.label, row.origin, [...row.sites], row.keychainRef, row.purpose],
    ),
  );
  return rows[0]!;
}

export async function updateSignInRow(
  db: Queryable,
  projectId: string,
  id: string,
  change: { label: string; origin: string; sites: readonly string[]; purpose: string },
): Promise<SignInRow | null> {
  const { rows } = await labelChecked(
    db.query<SignInRow>(
      `UPDATE browser_sign_ins
       SET label = $3, origin = $4, sites = $5, purpose = $6,
           refused_site = CASE WHEN refused_site = ANY($5::text[]) OR refused_site = $4
                               THEN NULL ELSE refused_site END,
           updated_at = now()
       WHERE project_id = $1 AND id = $2 RETURNING ${COLUMNS}`,
      [projectId, id, change.label, change.origin, [...change.sites], change.purpose],
    ),
  );
  return rows[0] ?? null;
}

export async function deleteSignInRow(
  db: Queryable,
  projectId: string,
  id: string,
): Promise<SignInRow | null> {
  const { rows } = await db.query<SignInRow>(
    `DELETE FROM browser_sign_ins WHERE project_id = $1 AND id = $2 RETURNING ${COLUMNS}`,
    [projectId, id],
  );
  return rows[0] ?? null;
}

export async function countSignInRows(db: Queryable, projectId: string): Promise<number> {
  const { rows } = await db.query<{ count: string }>(
    'SELECT count(*) FROM browser_sign_ins WHERE project_id = $1',
    [projectId],
  );
  return Number(rows[0]?.count ?? 0);
}

export async function signInRefs(db: Queryable, projectId?: string): Promise<string[]> {
  const { rows } = await db.query<{ keychain_ref: string }>(
    `SELECT keychain_ref FROM browser_sign_ins
     WHERE $1::uuid IS NULL OR project_id = $1 ORDER BY keychain_ref`,
    [projectId ?? null],
  );
  return rows.map((row) => row.keychain_ref);
}

export async function noteRefusedSite(db: Queryable, id: string, site: string): Promise<void> {
  await db.query('UPDATE browser_sign_ins SET refused_site = $2 WHERE id = $1', [id, site]);
}
