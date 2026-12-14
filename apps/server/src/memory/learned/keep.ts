import { memoryLineKey, memoryLineText, type MemoryCommandResult } from '@spark-outpost/contracts';
import { withTransaction, type Db } from '../../persistence/db.ts';
import { lockMemoryReview } from '../../persistence/memory-review.ts';
import { applyMemoryCommandIn, type CommandTarget } from '../command.ts';
import { findReceipt, resultOf } from '../receipts.ts';
import { suppress, suppressionHash } from '../review/suppress.ts';
import { storedEntries } from './entries.ts';

export interface KeepInput {
  operationId: string;
  text?: string | undefined;
}

const KEPT: ReadonlySet<MemoryCommandResult['outcome']> = new Set(['added', 'duplicate']);

export function keepLearned(
  db: Db,
  workspaceId: string,
  id: string,
  input: KeepInput,
): Promise<MemoryCommandResult | null> {
  return withTransaction(db, async (client) => {
    await lockMemoryReview(client, workspaceId);
    const [entry] = await storedEntries(client, workspaceId, 'id = $2', [id]);
    if (!entry) {
      const earlier = await findReceipt(client, workspaceId, input.operationId);
      return earlier ? resultOf(earlier) : null;
    }
    const target: CommandTarget = entry.teammate_id
      ? { kind: 'spark', sparkId: entry.teammate_id, expectedName: null }
      : { kind: 'about_me' };
    const text = input.text ?? entry.text;
    const result = await applyMemoryCommandIn(client, workspaceId, {
      operationId: input.operationId,
      target,
      text,
      origin: { conversationId: null },
    });
    if (!KEPT.has(result.outcome)) return result;
    await client.query('DELETE FROM memory_learned WHERE id = $1', [entry.id]);
    const own = memoryLineKey(entry.text);
    if (memoryLineKey(memoryLineText(text)) !== own) {
      const hash = suppressionHash(workspaceId, entry.teammate_id, own);
      await suppress(client, workspaceId, entry.teammate_id, hash, 'edited');
    }
    return result;
  });
}
