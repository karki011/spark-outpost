import type { HostedPublishChoice } from '@spark-outpost/contracts';
import type { Db } from '../../persistence/db.ts';
import { HostedRunConflictError, type ChatAccess, type RunActor } from '../run-access.ts';
import { auditHosted } from '../run-audit.ts';
import { publishTargetOf, setPublishChoice } from './publish-record.ts';

export async function changePublishChoice(
  db: Db,
  chat: ChatAccess,
  actor: RunActor,
  choice: HostedPublishChoice,
): Promise<void> {
  const target = await publishTargetOf(db, chat.id);
  if (!target?.repository) {
    throw new HostedRunConflictError('This run has no repository to publish to.');
  }
  await setPublishChoice(db, chat.id, choice);
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM runs WHERE conversation_id = $1 AND parent_run_id IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [chat.id],
  );
  if (rows[0]) {
    await auditHosted(db, rows[0].id, actor, { action: 'hosted_publish_choice', publish: choice });
  }
}

export async function publishChoiceOf(
  db: Db,
  conversationId: string,
): Promise<HostedPublishChoice | null> {
  const target = await publishTargetOf(db, conversationId);
  return target?.repository ? target.choice : null;
}
