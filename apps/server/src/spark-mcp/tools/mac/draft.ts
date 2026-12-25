import {
  macDraftSchema,
  pastedSecretKinds,
  redactText,
  type MacApp,
} from '@spark-outpost/contracts';
import { SparkToolError, type SparkToolContext } from '../../tool.ts';
import { allowedNote } from '../allowed-note.ts';
import { asToolError, auditMac, pilotStep, type MacSession } from './context.ts';
import { waitFor } from './gate.ts';
import { notCleared } from './read.ts';

const TOOL = 'spark_mac_act';

function unsafe(value: string): boolean {
  return (
    /[\p{Cc}\p{Cf}]/u.test(value.replace(/[\n\t]/g, '')) ||
    pastedSecretKinds(value).length > 0 ||
    redactText(value) !== value
  );
}

export async function typeDraft(
  context: SparkToolContext,
  session: MacSession,
  app: MacApp,
  ref: string,
  text: string,
) {
  if (!context.scope.pilot || !context.scope.actions || !text.trim() || unsafe(text))
    throw new SparkToolError('Pilot requires plain draft text without secrets or hidden controls.');
  const where = {
    chatId: session.chatId,
    runId: session.runId,
    pid: app.pid!,
    expectedBundleId: app.bundleId ?? undefined,
  };
  const { target } = await session.host
    .request({ op: 'target', ...where, ref, refind: false }, context.signal)
    .catch((error: unknown) => {
      throw asToolError(error);
    });
  const draft = macDraftSchema.safeParse({
    bundleId: app.bundleId,
    windowTitle: target.window?.title,
    text,
  });
  if (
    !draft.success ||
    unsafe(draft.data.windowTitle) ||
    target.state !== 'alive' ||
    target.pid !== app.pid ||
    target.secure ||
    target.ref !== ref ||
    target.identity.role !== 'AXTextArea'
  )
    throw new SparkToolError(
      'Read a named TextEdit or Stickies document and choose its empty AXTextArea.',
    );
  const cleared = await waitFor(
    context,
    {
      action: 'mac_draft',
      pilot: true,
      app: app.name,
      bundleId: draft.data.bundleId,
      window: draft.data.windowTitle,
      ref,
      text,
    },
    context.scope.actions.timeoutMs,
    false,
  );
  if (!cleared.cleared)
    return notCleared(context, TOOL, 'draft', app, cleared.decision, cleared.approvalId);
  await pilotStep(context);
  const did = 'Inserted and verified the approved draft';
  await session.host
    .request(
      {
        op: 'act',
        ...where,
        app: app.name,
        action: 'draft',
        ref,
        expect: target.identity,
        draft: draft.data,
        did,
      },
      context.signal,
    )
    .catch((error: unknown) => {
      throw asToolError(error);
    });
  auditMac(context, {
    tool: TOOL,
    action: 'draft',
    app,
    decision: cleared.decision,
    detail: { did, approvalId: cleared.approvalId },
  });
  return {
    outcome: 'done',
    did,
    app: app.name,
    ...allowedNote(cleared.decision),
    note: 'Text verified in the editor. Nothing submitted. Do not retry or press Enter.',
  };
}
