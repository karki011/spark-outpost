import { planSettled, type ThreadRow } from '@spark-outpost/contracts';
import { insertChatAsk, latestReportAskFrom, workedSinceAsk } from '../persistence/chat-asks.ts';
import { withTransaction, type Db } from '../persistence/db.ts';
import { newId } from '../persistence/ids.ts';
import { openPlans, type PlanRow } from '../persistence/thread-plans.ts';
import { claimWrapUp, heldReasons, threadRows } from '../persistence/threads.ts';
import { storedMessage } from './asks.ts';
import { reportFacts, type ReadBranchWork } from './report-facts.ts';
import { WRAP_UP_FROM, wrapUpBody, type WrapUpPiece } from './wrap-up.ts';

interface Told {
  held: ReadonlyMap<string, string>;
  read: ReadBranchWork | undefined;
}

async function wrapUpPiece(db: Db, row: ThreadRow, told: Told): Promise<WrapUpPiece> {
  const notStarted = row.startedAt === null;
  return {
    id: row.id,
    title: row.title,
    position: row.position,
    status: notStarted ? 'held' : row.status,
    reason: notStarted ? (told.held.get(row.id) ?? row.why) : row.why,
    record: notStarted ? null : await reportFacts(db, row, told.read),
    stackedOn: row.stackedOn?.id ?? null,
    proof: row.report?.proof ?? null,
    check: row.report?.check,
  };
}

async function writeWrapUp(db: Db, pieces: readonly PlanRow[], read?: ReadBranchWork) {
  const parent = pieces[0];
  if (!parent) return false;
  const seen = new Set(pieces.map((piece) => piece.id));
  const rows = (await threadRows(db, parent.parentId)).filter((row) => seen.has(row.id));
  const held = await heldReasons(db, parent.parentId);
  const told: WrapUpPiece[] = [];
  for (const row of rows) told.push(await wrapUpPiece(db, row, { held, read }));
  const body = storedMessage(wrapUpBody(told));
  return withTransaction(db, async (client) => {
    if (!(await claimWrapUp(client, parent.parentId, [...seen]))) return false;
    await insertChatAsk(client, {
      id: newId(),
      workspaceId: parent.workspaceId,
      kind: 'wrap_up',
      fromConversationId: null,
      fromRunId: null,
      fromTitle: WRAP_UP_FROM,
      toConversationId: parent.parentId,
      body,
      replyTo: null,
      wantsReply: false,
    });
    return true;
  });
}

async function reportSaysItAll(db: Db, batch: readonly PlanRow[]): Promise<boolean> {
  const [only, ...others] = batch;
  if (!only || others.length > 0) return false;
  const report = await latestReportAskFrom(db, only.id);
  if (report?.to.id !== only.parentId) return false;
  return !(await workedSinceAsk(db, only.id, report.id));
}

export async function queueWrapUps(db: Db, read?: ReadBranchWork): Promise<number> {
  let written = 0;
  for (const pieces of await openPlans(db)) {
    const batch = pieces.filter((piece) => !piece.wrappedUp);
    if (!planSettled(batch, pieces)) continue;
    if (await reportSaysItAll(db, batch)) {
      await claimWrapUp(db, batch[0]!.parentId, [batch[0]!.id]);
      continue;
    }
    if (await writeWrapUp(db, batch, read)) written += 1;
  }
  return written;
}
