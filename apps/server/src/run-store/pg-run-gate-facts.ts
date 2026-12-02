import { recordHeldSend } from '../crew-flows/held-sends.ts';
import {
  allowedForRun,
  chatInstructionGrants,
  projectAllowlistForRun,
  rejectedForRun,
} from '../persistence/approvals.ts';
import type { Db } from '../persistence/db.ts';
import { sparkRulesForRun } from '../persistence/spark-rules.ts';
import { outsideWriteGranted, outsideWriteSession } from '../workflow/outside-write-grant.ts';
import { publishContext } from '../workflow/publish-context.ts';
import { ownRepoFor } from '../workflow/send-context.ts';
import { stepBaseUpdate } from '../workflow/step-base.ts';
import type { GateFacts, GateFactsAsked, GateRules, RunGateFacts } from './run-gate-facts.ts';

async function gateRules(db: Db, runId: string): Promise<GateRules> {
  const [allowed, rejected, projectAllowlist, instructionGrants] = await Promise.all([
    allowedForRun(db, runId),
    rejectedForRun(db, runId),
    projectAllowlistForRun(db, runId),
    chatInstructionGrants(db, runId),
  ]);
  return { allowed, rejected, projectAllowlist, instructionGrants };
}

async function gateFacts(db: Db, asked: GateFactsAsked): Promise<GateFacts> {
  const { runId, request, baseUpdateRoot } = asked;
  const baseUpdate = baseUpdateRoot
    ? await stepBaseUpdate(db, baseUpdateRoot).catch(() => null)
    : null;
  const own = await ownRepoFor(db, runId, request);
  const outsideWriteGrant = await outsideWriteGranted(db, runId);
  const sparkRules = await sparkRulesForRun(db, runId);
  const publish = await publishContext(db, asked.publish, request);
  return { baseUpdate, own, outsideWriteGrant, sparkRules, publish };
}

export function pgRunGateFacts(db: Db): RunGateFacts {
  return {
    gateRules: (runId) => gateRules(db, runId),
    gateFacts: (asked) => gateFacts(db, asked),
    outsideWriteSession: (runId) => outsideWriteSession(db, runId),
    recordHeldSend: (runId, held) => recordHeldSend(db, runId, held),
  };
}
