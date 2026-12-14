import {
  teammateFaceSchema,
  type AssistantIdentity,
  type AssistantIdentityPatch,
  type TeammateFace,
} from '@spark-outpost/contracts';
import { sparkNameTaken } from '../crew/crew-drafts.ts';
import type { Queryable } from '../persistence/db.ts';

export class AssistantNameTakenError extends Error {}

interface IdentityRow {
  name: string | null;
  shape: string | null;
  color: string | null;
}

function faceOf(row: IdentityRow): TeammateFace | null {
  return teammateFaceSchema.safeParse({ shape: row.shape, color: row.color }).data ?? null;
}

export async function assistantIdentity(
  db: Queryable,
  workspaceId: string,
): Promise<AssistantIdentity> {
  const { rows } = await db.query<IdentityRow>(
    `SELECT assistant_name AS name, assistant_face_shape AS shape, assistant_face_color AS color
     FROM profiles WHERE workspace_id = $1`,
    [workspaceId],
  );
  const row = rows[0];
  return row ? { name: row.name, face: faceOf(row) } : { name: null, face: null };
}

export async function saveAssistantIdentity(
  db: Queryable,
  workspaceId: string,
  patch: AssistantIdentityPatch,
): Promise<void> {
  const { name, face } = patch;
  if (typeof name === 'string') {
    const clash = await sparkNameTaken(db, { workspaceId, conversationId: '', name });
    if (clash) throw new AssistantNameTakenError(clash);
  }
  await db.query(
    `UPDATE profiles SET
       assistant_name = CASE WHEN $2::boolean THEN $3 ELSE assistant_name END,
       assistant_face_shape = CASE WHEN $4::boolean THEN $5 ELSE assistant_face_shape END,
       assistant_face_color = CASE WHEN $4::boolean THEN $6 ELSE assistant_face_color END,
       updated_at = now()
     WHERE workspace_id = $1`,
    [
      workspaceId,
      name !== undefined,
      name ?? null,
      face !== undefined,
      face?.shape ?? null,
      face?.color ?? null,
    ],
  );
}
