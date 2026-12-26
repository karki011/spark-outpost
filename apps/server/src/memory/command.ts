import { createHash } from 'node:crypto';
import {
  memoryLineProblem,
  memoryLineText,
  sparkNameKey,
  type MemoryCommandResult,
  type MemoryDestination,
  type MemoryOutcome,
  type MemoryReason,
  type MemoryUndoResult,
} from '@spark-outpost/contracts';
import { addLine, removeLine, updateLine } from '../about-me/store.ts';
import { withTransaction, type Db, type Queryable } from '../persistence/db.ts';
import { lockMemoryReview } from '../persistence/memory-review.ts';
import { newId } from '../persistence/ids.ts';
import { learnedOperation, undoLearned } from './learned/entries.ts';
import {
  findReceipt,
  insertReceipt,
  lockOperation,
  markUndone,
  resultOf,
  type ReceiptRow,
} from './receipts.ts';
import { restoreReplaced } from './review/replace.ts';
import { liftSuppression, suppressUndoneSuggestion, suppressionHash } from './review/suppress.ts';
import { campLines, saveForCamp, type CampTarget } from './camp/lines.ts';
import { sparkLines } from './spark-lines.ts';
import { addLineTo, lockLines, removeLineOf, replaceLineOf, type LineEdit } from './line-store.ts';

export class MemoryOperationReusedError extends Error {
  constructor() {
    super('That save was already used for something else. Try again.');
  }
}

export class MemoryOperationExpiredError extends Error {
  constructor() {
    super('That save is too old to repeat. Save it again.');
  }
}

export type CommandTarget =
  | { kind: 'spark'; sparkId: string; expectedName: string | null }
  | { kind: 'about_me' }
  | CampTarget;

export interface AppliedCommand {
  operationId: string;
  target: CommandTarget;
  text: string;
  origin: { conversationId: string | null };
  runId?: string | null;
  messageId?: string | null;
  replace?: { lineId: string };
}

export interface Applied {
  target: MemoryDestination;
  outcome: MemoryOutcome;
  reason: MemoryReason | null;
  lineId: string | null;
  lineRevision: number | null;
}

function namedIn(target: CommandTarget): (string | null)[] {
  if (target.kind === 'about_me') return [];
  if (target.kind === 'camp') return [target.campId, target.expectedName, target.section];
  return [target.sparkId, target.expectedName === null ? null : sparkNameKey(target.expectedName)];
}

function inputHash(command: AppliedCommand): string {
  const { target } = command;
  return createHash('sha256')
    .update(
      JSON.stringify([
        target.kind,
        namedIn(target),
        command.text,
        command.origin.conversationId,
        ...(command.replace ? [command.replace.lineId] : []),
      ]),
    )
    .digest('hex');
}

async function ownConversation(
  db: Queryable,
  workspaceId: string,
  conversationId: string | null,
): Promise<string | null> {
  if (!conversationId) return null;
  const { rows } = await db.query(
    'SELECT 1 FROM conversations WHERE id = $1 AND workspace_id = $2',
    [conversationId, workspaceId],
  );
  return rows.length > 0 ? conversationId : null;
}

const refused = (
  target: MemoryDestination,
  outcome: MemoryOutcome,
  reason: MemoryReason | null = null,
): Applied => ({ target, outcome, reason, lineId: null, lineRevision: null });

async function saveAboutMe(
  db: Queryable,
  workspaceId: string,
  command: AppliedCommand,
  conversationId: string | null,
): Promise<Applied> {
  const target: MemoryDestination = { kind: 'about_me' };
  const problem = memoryLineProblem(command.text);
  if (problem) return refused(target, 'invalid', problem);
  if (command.replace) {
    const { lineId } = command.replace;
    const outcome = await updateLine(db, workspaceId, lineId, memoryLineText(command.text));
    if (outcome === 'missing') return refused(target, 'invalid');
    if (outcome === 'hidden') return refused(target, 'invalid', 'hidden');
    if (outcome !== 'updated') return refused(target, outcome);
    return { target, outcome, reason: null, lineId, lineRevision: null };
  }
  const lineId = newId();
  const outcome = await addLine(db, workspaceId, {
    id: lineId,
    text: memoryLineText(command.text),
    conversationId,
    messageId: command.messageId ?? null,
  });
  if (outcome === 'hidden') return refused(target, 'invalid', 'hidden');
  if (outcome !== 'added') return refused(target, outcome);
  return { target, outcome, reason: null, lineId, lineRevision: null };
}

const EDIT_OUTCOMES: Record<LineEdit['outcome'], MemoryOutcome> = {
  saved: 'updated',
  conflict: 'invalid',
  missing: 'invalid',
  duplicate: 'duplicate',
  full: 'full',
  secret: 'secret',
  invalid: 'invalid',
};

async function replaceForSpark(
  db: Queryable,
  workspaceId: string,
  target: MemoryDestination & { kind: 'spark'; sparkId: string },
  lineId: string,
  text: string,
): Promise<Applied> {
  const edited = await replaceLineOf(db, sparkLines(workspaceId, target.sparkId), {
    lineId,
    text,
  });
  const outcome = EDIT_OUTCOMES[edited.outcome];
  if (outcome !== 'updated') return refused(target, outcome, edited.reason);
  return { target, outcome, reason: null, lineId, lineRevision: edited.revision };
}

async function saveForSpark(
  db: Queryable,
  workspaceId: string,
  command: AppliedCommand & { target: { kind: 'spark' } },
  conversationId: string | null,
): Promise<Applied> {
  const { sparkId, expectedName } = command.target;
  await lockLines(db, sparkLines(workspaceId, sparkId));
  const { rows } = await db.query<{ name: string }>(
    'SELECT name FROM teammates WHERE id = $1 AND workspace_id = $2 FOR SHARE',
    [sparkId, workspaceId],
  );
  const spark = rows[0];
  if (!spark)
    return refused({ kind: 'spark', sparkId: null, name: null }, 'target_mismatch', 'missing');
  const target = { kind: 'spark' as const, sparkId, name: spark.name };
  if (expectedName !== null && sparkNameKey(expectedName) !== sparkNameKey(spark.name)) {
    return refused(target, 'target_mismatch', 'renamed');
  }
  if (command.replace)
    return replaceForSpark(db, workspaceId, target, command.replace.lineId, command.text);
  const added = await addLineTo(db, sparkLines(workspaceId, sparkId), {
    text: command.text,
    source: conversationId ? 'chat' : 'user',
    conversationId,
    messageId: command.messageId ?? null,
  });
  if (added.outcome === 'added') {
    return { target, outcome: 'added', reason: null, lineId: added.lineId, lineRevision: 1 };
  }
  if (added.outcome === 'duplicate')
    return { ...refused(target, 'duplicate'), lineId: added.lineId };
  return refused(target, added.outcome, added.outcome === 'invalid' ? added.reason : null);
}

function save(
  db: Queryable,
  workspaceId: string,
  command: AppliedCommand,
  conversationId: string | null,
): Promise<Applied> {
  const { target } = command;
  if (target.kind === 'about_me') return saveAboutMe(db, workspaceId, command, conversationId);
  if (target.kind === 'spark') {
    return saveForSpark(db, workspaceId, { ...command, target }, conversationId);
  }
  return saveForCamp(db, workspaceId, target, {
    text: command.text,
    source: conversationId ? 'chat' : 'user',
    conversationId,
    messageId: command.messageId ?? null,
  });
}

async function liftFor(db: Queryable, workspaceId: string, command: AppliedCommand) {
  if (command.target.kind === 'camp') return;
  const sparkId = command.target.kind === 'spark' ? command.target.sparkId : null;
  const hash = suppressionHash(workspaceId, sparkId, memoryLineText(command.text));
  await liftSuppression(db, workspaceId, sparkId, hash);
}

function replayed(receipt: ReceiptRow, hash: string): MemoryCommandResult {
  if (receipt.input_hash !== hash) throw new MemoryOperationReusedError();
  if (receipt.expired) throw new MemoryOperationExpiredError();
  return resultOf(receipt);
}

export async function applyMemoryCommandIn(
  client: Queryable,
  workspaceId: string,
  command: AppliedCommand,
): Promise<MemoryCommandResult> {
  const hash = inputHash(command);
  await lockOperation(client, workspaceId, command.operationId);
  const earlier = await findReceipt(client, workspaceId, command.operationId);
  if (earlier) return replayed(earlier, hash);
  const conversationId = await ownConversation(client, workspaceId, command.origin.conversationId);
  const applied = await save(client, workspaceId, command, conversationId);
  await insertReceipt(client, workspaceId, {
    operationId: command.operationId,
    inputHash: hash,
    ...applied,
    conversationId,
    runId: command.runId ?? null,
  });
  if (applied.outcome === 'added' || applied.outcome === 'updated') {
    await liftFor(client, workspaceId, command);
  }
  const saved = await findReceipt(client, workspaceId, command.operationId);
  return resultOf(saved!);
}

export function applyMemoryCommand(
  db: Db,
  workspaceId: string,
  command: AppliedCommand,
): Promise<MemoryCommandResult> {
  return withTransaction(db, (client) => applyMemoryCommandIn(client, workspaceId, command));
}

async function removeCreated(
  db: Queryable,
  workspaceId: string,
  receipt: ReceiptRow,
): Promise<boolean> {
  if (!receipt.line_id) return false;
  if (receipt.target_kind === 'about_me') {
    return removeLine(db, workspaceId, receipt.line_id, { forget: false, asSaved: true });
  }
  const ownerId = receipt.target_kind === 'camp' ? receipt.project_id : receipt.teammate_id;
  if (!ownerId || receipt.line_revision === null) return false;
  const owner =
    receipt.target_kind === 'camp'
      ? campLines(workspaceId, ownerId)
      : sparkLines(workspaceId, ownerId);
  return (await removeLineOf(db, owner, receipt.line_id, receipt.line_revision)) !== null;
}

export function undoMemoryCommand(
  db: Db,
  workspaceId: string,
  operationId: string,
): Promise<MemoryUndoResult | null> {
  return withTransaction(db, async (client) => {
    const learned = await learnedOperation(client, workspaceId, operationId);
    if (learned) await lockMemoryReview(client, workspaceId);
    await lockOperation(client, workspaceId, operationId);
    const receipt = await findReceipt(client, workspaceId, operationId);
    if (!receipt) return null;
    const done = (outcome: MemoryUndoResult['outcome']) => ({ operationId, outcome });
    if (receipt.outcome !== 'added' && receipt.outcome !== 'updated') return done('nothing');
    if (receipt.undone_at) return done('already_undone');
    if (receipt.expired) return done('expired');
    const removed =
      receipt.outcome === 'updated'
        ? await restoreReplaced(client, workspaceId, receipt)
        : (learned && (await undoLearned(client, workspaceId, operationId))) ||
          (await removeCreated(client, workspaceId, receipt));
    if (!removed) return done('changed');
    await markUndone(client, workspaceId, operationId);
    await suppressUndoneSuggestion(client, workspaceId, operationId);
    return done('undone');
  });
}
