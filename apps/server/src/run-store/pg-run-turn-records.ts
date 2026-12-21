import { captureFromChatTurn } from '../about-me/capture.ts';
import { linkedArtifactActivity } from '../artifacts/activity.ts';
import { noteEndedTurn } from '../crew-flows/trigger-events.ts';
import { recordKeptChanges } from '../outcomes/record.ts';
import type { Db } from '../persistence/db.ts';
import { sparkPreferences } from '../persistence/setup.ts';
import { holdForUsageLimit, usageWaitOf } from '../persistence/usage-waits.ts';
import { linkTicketForReply } from '../tickets/chat-link.ts';
import { runChanges } from '../projects/run-changes.ts';
import { keepChatFiles } from '../workflow/chat-folder.ts';
import { recordOtherRootEnds } from '../workflow/kept-record-writer.ts';
import { loadRunInput } from '../workflow/run-input.ts';
import type { RunTurnRecords } from './run-turn-records.ts';

export function pgRunTurnRecords(db: Db): RunTurnRecords {
  return {
    runInput: (runId) => loadRunInput(db, runId),
    preferences: (workspaceId) => sparkPreferences(db, workspaceId),
    runChanges: (workspaceId, runId) => runChanges(db, workspaceId, runId, true),
    recordOtherRootEnds: (workspaceId, runId) => recordOtherRootEnds(db, workspaceId, runId),
    recordKeptChanges: (workspaceId, runId, known) =>
      recordKeptChanges(db, workspaceId, runId, known),
    keepChatFiles: (base, input, lease) => keepChatFiles(db, base, input, lease),
    artifactActivity: (conversationId, link) => linkedArtifactActivity(db, conversationId, link),
    noteEndedTurn: (turn, changed) => noteEndedTurn(db, turn, changed),
    linkTicketForReply: (turn) => linkTicketForReply(db, turn),
    captureAboutMe: (workspaceId, runId) => captureFromChatTurn(db, workspaceId, runId),
    usageWait: (runId) => usageWaitOf(db, runId),
    holdForUsageLimit: (lease, hold) => holdForUsageLimit(db, lease, hold),
  };
}
