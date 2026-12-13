import {
  teammateFaceSchema,
  type AssistantIdentity,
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
  identity: AssistantIdentity,
): Promise<void> {
  if (identity.name !== null) {
    const clash = await sparkNameTaken(db, {
      workspaceId,
      conversationId: '',
      name: identity.name,
    });
    if (clash) throw new AssistantNameTakenError(clash);
  }
  await db.query(
    `UPDATE profiles SET assistant_name = $2, assistant_face_shape = $3,
       assistant_face_color = $4, updated_at = now()
     WHERE workspace_id = $1`,
    [workspaceId, identity.name, identity.face?.shape ?? null, identity.face?.color ?? null],
  );
}
