import { macRefusalLine, redactText, type MacApp } from '@spark-outpost/contracts';
import { macRunRefusal, type MacRefusedRun } from '../../../mac-control/offered.ts';
import { MacHostError, type MacHost } from '../../../mac-control/host-client.ts';
import { SparkToolError, type SparkToolContext } from '../../tool.ts';

export class MacToolError extends SparkToolError {
  readonly reason: string;

  constructor(reason: string, message: string) {
    super(message);
    this.reason = reason;
  }
}

const audited = new WeakSet<Error>();

export function alreadyAudited<E extends Error>(error: E): E {
  audited.add(error);
  return error;
}

export interface MacSession {
  host: MacHost;
  chatId: string;
  runId: string | null;
}

const RUN_REFUSALS: Record<MacRefusedRun, string> = {
  off: 'Mac control is turned off. The user can turn on Let agents control other Mac apps in Settings → Assistant → Mac control on their Mac.',
  remote:
    'Mac control is not available in a turn started from a paired device. It works only from the Mac.',
  child: 'Mac control belongs to the chat’s own turn; a child run gets none.',
  voice: 'Mac control is never used for a spoken question. Ask by typing instead.',
  read_only: 'Mac control is not available in this read-only session.',
  no_chat: 'Mac control belongs to a chat, and this session has none.',
};

export async function macSession(context: SparkToolContext): Promise<MacSession> {
  if (context.scope.pilot) {
    context.scope.actions?.signal.throwIfAborted();
    context.signal?.throwIfAborted();
  }
  const host = context.deps.mac;
  if (!host)
    throw new MacToolError(
      'no_shell',
      'Mac control is only available in the Spark Outpost Mac app.',
    );
  const refused = await macRunRefusal(context.deps.db, context.scope);
  if (refused && context.scope.pilot)
    throw new MacToolError(refused, 'Pilot access ended. Stop here.');
  if (refused) throw new MacToolError(refused, RUN_REFUSALS[refused]);
  const { pilot, runId, conversationId } = context.scope;
  return { host, chatId: pilot ? runId! : conversationId!, runId };
}

const HOST_MESSAGES: Partial<Record<MacHostError['code'], string>> = {
  timeout: 'Mac control took too long to answer. Try again.',
  cancelled: 'The Mac control call was cancelled.',
  invalid: 'Mac control sent an answer Spark cannot read.',
  gone: 'That ref is gone: its element or window closed. Read the app again.',
  changed: 'That ref now names a different element. Read the app again.',
};

export function asToolError(error: unknown): Error {
  if (!(error instanceof MacHostError)) return error as Error;
  return new MacToolError(error.code, redactText(HOST_MESSAGES[error.code] ?? error.message));
}

export function refusalFor(app: MacApp): string | null {
  return app.refused ? macRefusalLine(app.refused, app.name) : null;
}

export type MacDecision =
  | 'mode'
  | 'allowed_earlier'
  | 'user_allowed'
  | 'waiting_for_user'
  | 'user_declined'
  | 'refused'
  | 'failed';

export interface MacAuditEntry {
  tool: string;
  action: string;
  app: Pick<MacApp, 'name' | 'bundleId'> | null;
  decision: MacDecision;
  detail?: Record<string, unknown>;
}

export function auditMac(context: SparkToolContext, entry: MacAuditEntry): void {
  context.scope.actions?.audit?.message('harness', {
    method: 'spark/mac',
    params: {
      tool: entry.tool,
      runId: context.scope.runId,
      action: entry.action,
      app: entry.app?.name ?? null,
      bundleId: entry.app?.bundleId ?? null,
      decision: entry.decision,
      ...(entry.decision === 'mode' ? { ranWithoutReview: true } : {}),
      ...entry.detail,
    },
  });
}

const REFUSAL_REASONS: ReadonlySet<string> = new Set([
  'refused',
  'not_found',
  'gone',
  'stale_ref',
  'other_app',
  'not_running',
  'one_app_per_chat',
  'no_cards',
  'no_shell',
  'invalid_input',
  ...Object.keys(RUN_REFUSALS),
]);

export function failureReason(error: unknown): string {
  if (error instanceof MacToolError) return error.reason;
  return error instanceof SparkToolError ? 'refused' : 'failed';
}

export function failureDecision(reason: string): MacDecision {
  return REFUSAL_REASONS.has(reason) ? 'refused' : 'failed';
}

export async function auditFailures<T>(
  context: SparkToolContext,
  entry: { tool: string; action: string; app: string | null },
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof Error && !audited.has(error)) {
      auditMac(context, {
        tool: entry.tool,
        action: entry.action,
        app: entry.app === null ? null : { name: entry.app.slice(0, 200), bundleId: null },
        decision: failureDecision(failureReason(error)),
        detail: { reason: failureReason(error) },
      });
    }
    throw error;
  }
}

export async function pilotStep(context: SparkToolContext): Promise<void> {
  if (!context.scope.pilot) return;
  await macSession(context);
  const step = await context.deps.db.query(
    `UPDATE runs SET pilot_steps = pilot_steps + 1
      WHERE id = $1 AND voice_pilot AND cancel_requested_at IS NULL AND pilot_steps < $2`,
    [context.scope.runId, context.scope.pilotRoute?.intent === 'open_app' ? 1 : 10],
  );
  if (!step.rowCount) throw new MacToolError('pilot_limit', 'Pilot stopped at its action limit.');
  context.scope.actions?.signal.throwIfAborted();
  context.signal?.throwIfAborted();
}
