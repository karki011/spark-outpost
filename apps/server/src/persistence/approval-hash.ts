import { createHash } from 'node:crypto';
import type { ApprovalKind, ApprovalPayload } from '@spark-outpost/contracts';

export function payloadHash(kind: ApprovalKind, title: string, payload: ApprovalPayload): string {
  const canonical = JSON.stringify({
    kind,
    title,
    command: payload.command,
    cwd: payload.cwd,
    paths: payload.paths,
    diffs: payload.diffs.map((diff) => [diff.path, diff.oldText, diff.newText]),
    ...(payload.sparkAction?.action === 'db_write'
      ? {
          write: [
            payload.sparkAction.sql,
            payload.sparkAction.rows.map((r) => [r.id, r.field, r.before, r.after, r.version]),
          ],
        }
      : {}),
    ...(payload.checkpoint ? { checkpoint: payload.checkpoint } : {}),
  });
  return `sha256:${createHash('sha256').update(canonical).digest('hex')}`;
}
