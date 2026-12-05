import { keepAboutMe } from '../about-me/keep.ts';
import { gateBeforePublish } from '../crew-flows/before-publish.ts';
import { userText } from '../sub-chats/user-asked.ts';
import { chatPlanInput } from '../plans/chat-plan-turn.ts';
import { linkTicketForChanges } from '../tickets/chat-link.ts';
import type { ChatTurnHooks } from './chat-turn-hooks.ts';
import { writeKeptRecord } from './kept-record-writer.ts';
import { publishStep } from './publish-step.ts';
import { hostedCheckouts } from '../hosted/checkout/layout.ts';
import { hostedPublishStep } from '../hosted/publish/publish-step.ts';

export const chatTurnSteps: ChatTurnHooks = {
  planTurn: chatPlanInput,
  async replied({ deps, lease, input, append }) {
    const { workspaceId } = input;
    const turn = { workspaceId, conversationId: input.identity.threadId, request: userText(input) };
    await deps.runStore
      .linkTicketForReply(turn)
      .catch((error: unknown) =>
        console.error('Could not link the chat to the ticket its message names', error),
      );
    await keepAboutMe(deps.runStore, { workspaceId, runId: lease.runId }, append).catch(
      (error: unknown) => console.error('Could not keep an About me line from the message', error),
    );
  },
  async changesKept({ deps, lease, input, append }, files) {
    const { workspaceId, level } = input;
    await writeKeptRecord(
      { db: deps.db, cards: deps.runStore, append },
      { runId: lease.runId, workspaceId, level },
      { files: [...files] },
    );
    await linkTicketForChanges(
      deps.db,
      { workspaceId, conversationId: input.identity.threadId, request: userText(input) },
      { files: [...files] },
    );
  },
  publish: (turn, reply) => {
    if (hostedCheckouts()) return hostedPublishStep(turn, reply);
    const { deps, lease, input, append, control } = turn;
    return publishStep(deps, { lease, input, append, control, reply }, () =>
      gateBeforePublish(turn),
    );
  },
  async turnEnded({ deps, lease, input }, changed) {
    const turn = {
      workspaceId: input.workspaceId,
      conversationId: input.identity.threadId,
      runId: lease.runId,
    };
    await deps.runStore
      .noteEndedTurn(turn, changed)
      .catch((error: unknown) =>
        console.error('Could not note the workflow triggers of a finished turn', error),
      );
  },
};
