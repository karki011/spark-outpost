import { randomUUID } from 'node:crypto';
import {
  SPARK_ACTION_KIND,
  askSparkAuditFacts,
  atlassianAuditFacts,
  atlassianCardSubject,
  calendarAuditFacts,
  crewEditAuditFacts,
  isAtlassianAction,
  isCalendarAction,
  isServiceNowAction,
  pluginsEditAuditFacts,
  rulesEditAuditFacts,
  sendToChatAuditFacts,
  threadActionAuditFacts,
  workflowControlAuditFacts,
  serviceNowAuditFacts,
  SPARK_ACTION_OPTION,
  sparkActionLabels,
  sparkActionQuestion,
  sparkResultFinished,
  type Approval,
  type ApprovalOption,
  type SparkAction,
} from '@spark-outpost/contracts';
import { redactValue } from '../../audit/redact.ts';
import { getApproval, insertApproval, notifyApprovalChanged } from '../../persistence/approvals.ts';
import type { Queryable } from '../../persistence/db.ts';
import { LeaseLostError } from '../../persistence/run-events.ts';
import { recordStepRefusal } from '../../crew-flows/step-results.ts';
import { lastFailedAttempt, WAITING_RESULT } from '../../persistence/spark-results.ts';
import { UNATTENDED_NEVER_WAITS } from '../../workflow/card-waits.ts';
import { runEvents } from '../../workflow/run-events.ts';
import type { SparkActionHooks, SparkScope } from '../deps.ts';
import { SparkToolError, type SparkToolContext } from '../tool.ts';
import { actionFacts, actionPath, modeAsks, type ActionPath } from './action-policy.ts';
import { assistantPath, assistantRefusal } from './ask-spark-limits.ts';

export const ASK_SPARK_ACTOR = 'Ask Spark';

export const RESULT_WAIT_MS = 40_000;

export const WAITING_MESSAGE =
  'Spark showed the user a confirm card in the chat and will do it as soon as they confirm; the result appears on that card. Do not call this again and do not ask the user to do it by hand. Tell them it is waiting for their confirmation.';

const LAST_ATTEMPT_FAILED =
  'The last time the user confirmed this it failed, and nothing has retried it. Tell the user why, and fix the cause if it is yours, before relying on this card:';

export const IN_PROGRESS_MESSAGE =
  'Spark is still doing it; the result appears on the card in the chat. Do not call this again.';

const SENDS_TO: Partial<Record<SparkAction['action'], string>> = {
  create_ticket: 'to your ticket tracker',
  comment_ticket: 'to your ticket tracker',
  transition_ticket: 'to your ticket tracker',
  assign_ticket: 'to your ticket tracker',
  share_artifact: 'to a public link',
  jira_edit: 'to Jira',
  confluence_edit: 'to Confluence',
  servicenow_edit: 'to ServiceNow',
};

export interface ActionRun {
  runId: string;
  hooks: SparkActionHooks;
  scope: SparkScope;
}

export function actionRun(scope: SparkScope): ActionRun {
  if (!scope.runId || !scope.actions) {
    throw new SparkToolError(
      'This session cannot ask the user to confirm, so Spark cannot take actions here.',
    );
  }
  return { runId: scope.runId, hooks: scope.actions, scope };
}

async function quietly(work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } catch (error) {
    if (!(error instanceof LeaseLostError)) throw error;
  }
}

function cardTitle(action: SparkAction): string {
  if (action.action === 'db_write') return sparkActionQuestion(action);
  if (action.action === 'ask_spark') return action.summary;
  if (
    action.action === 'rules_edit' ||
    action.action === 'plugins_edit' ||
    action.action === 'crew_edit' ||
    action.action === 'create_teammate' ||
    action.action === 'update_teammate' ||
    action.action === 'delete_teammate' ||
    action.action === 'workflow_control' ||
    action.action === 'link_repo' ||
    action.action === 'github_read' ||
    action.action === 'clone_repo' ||
    action.action === 'send_to_chat' ||
    action.action === 'start_threads' ||
    action.action === 'stop_thread' ||
    action.action === 'settle_thread'
  ) {
    return sparkActionQuestion(action);
  }
  const question = sparkActionQuestion(action);
  if (
    action.action === 'browser_sign_in' ||
    action.action === 'browser_handoff' ||
    action.action === 'mac_use_app' ||
    action.action === 'mac_act' ||
    action.action === 'mac_draft' ||
    action.action === 'mac_press'
  ) {
    return question;
  }
  if (
    action.action === 'calendar_read' ||
    action.action === 'atlassian_read' ||
    action.action === 'servicenow_read'
  ) {
    return question;
  }
  if (action.action === 'servicenow_edit') {
    return `${question} ${action.record.number} ${action.record.title}`;
  }
  if (action.action === 'jira_edit' || action.action === 'confluence_edit') {
    return `${question} ${atlassianCardSubject(action)}`;
  }
  if (action.action === 'calendar_edit') {
    return `${question} ${action.after?.title ?? action.before?.title ?? ''}`.trim();
  }
  if (action.action === 'create_ticket') return `${question} ${action.title}`;
  if (action.action === 'publish_artifact' || action.action === 'share_artifact') {
    return `${question} ${action.title}`;
  }
  if (action.action === 'open_pr') return `${question} ${action.title}`;
  if (action.action === 'save_map_note') return `${question} ${action.area}`;
  if ('name' in action) return `${question} ${action.name}`;
  if (
    action.action === 'read_page' ||
    action.action === 'open_page' ||
    action.action === 'act_page'
  ) {
    return `${question} ${action.origin}${action.path}`;
  }
  if (
    action.action === 'pr_check' ||
    action.action === 'pr_follow_up' ||
    action.action === 'pr_follow_up_round'
  ) {
    return `${question} ${action.repo}#${action.number}`;
  }
  if (action.action === 'transition_ticket' && action.to) {
    return `${question} ${action.ticket.key} → ${action.to}`;
  }
  return `${question} ${action.ticket.key}`;
}

export interface CardPlan {
  path: ActionPath;
  requested: boolean;
  askedFor?: boolean;
  observed: readonly string[];
  secretSend?: readonly string[];
  confirmName?: string;
  declineName?: string;
  options?: readonly ApprovalOption[];
}

function cardOptions(action: SparkAction, plan: CardPlan): ApprovalOption[] {
  if (plan.options) return [...plan.options];
  return [
    {
      optionId: SPARK_ACTION_OPTION.confirm,
      name: plan.confirmName ?? sparkActionLabels[action.action].confirm,
      kind: 'allow_once',
    },
    {
      optionId: SPARK_ACTION_OPTION.decline,
      name: plan.declineName ?? 'Don’t',
      kind: 'reject_once',
    },
  ];
}

export const REVIEW_NO_CARD =
  'a review never waits on a card, and nobody watches a review to answer one';

export async function refuseInReview(
  db: Queryable,
  run: ActionRun,
  action: SparkAction,
  why = REVIEW_NO_CARD,
): Promise<never> {
  const title = cardTitle(action);
  await recordStepRefusal(db, run.runId, { what: `${action.action}: ${title}`, reason: why });
  auditAction(run, action, { outcome: 'refused', reason: why, review: true });
  throw new SparkToolError(
    `In a review Spark refused ${action.action} (“${title}”): ${why}. Do not try again; carry on without it and list what you could not check in your result.`,
  );
}

export async function refuseUnattended(
  db: Queryable,
  run: ActionRun,
  action: SparkAction,
): Promise<never> {
  const title = cardTitle(action);
  const why = UNATTENDED_NEVER_WAITS;
  await recordStepRefusal(db, run.runId, { what: `${action.action}: ${title}`, reason: why });
  auditAction(run, action, { outcome: 'refused', reason: why, unattended: true });
  throw new SparkToolError(
    `Spark refused ${action.action} (“${title}”) without asking: ${why} Nobody is there to confirm it. Do not try again; carry on without it and say in your result what you left undone.`,
  );
}

export async function postCard(
  db: Queryable,
  run: ActionRun,
  action: SparkAction,
  plan: CardPlan,
): Promise<Approval> {
  if (run.scope.reviewRun) await refuseInReview(db, run, action);
  if (run.scope.unattended && plan.path === 'confirm') await refuseUnattended(db, run, action);
  const { path, requested, observed, secretSend } = plan;
  const card = await insertApproval(
    db,
    {
      runId: run.runId,
      toolCallId: `spark:${action.action}:${randomUUID()}`,
      rpcId: null,
      kind: SPARK_ACTION_KIND,
      title: cardTitle(action),
      payload: {
        command: null,
        cwd: null,
        paths: [],
        diffs: [],
        truncated: false,
        sparkAction: action,
        sparkResult: WAITING_RESULT,
        ...(requested ? { sparkRequested: true } : {}),
        ...(path === 'perform' && plan.askedFor ? { sparkAskedFor: true } : {}),
        ...(observed.length > 0 ? { observed: [...observed] } : {}),
        ...(secretSend && secretSend.length > 0 ? { secretSend: [...secretSend] } : {}),
      },
      options: cardOptions(action, plan),
      reason: null,
    },
    path === 'perform'
      ? { status: 'allowed', decidedBy: 'level', optionId: SPARK_ACTION_OPTION.confirm }
      : null,
  );
  await quietly(run.hooks.append(runEvents.approvalRequested(card)));
  if (path === 'perform') await quietly(run.hooks.append(runEvents.approvalDecided(card)));
  await notifyApprovalChanged(db, card.id);
  return card;
}

export function auditedAction(action: SparkAction): unknown {
  if (action.action === 'mac_draft')
    return {
      action: action.action,
      bundleId: action.bundleId,
      ref: action.ref,
      length: action.text.length,
    };
  if (action.action === 'calendar_read' || action.action === 'calendar_edit') {
    return calendarAuditFacts(action);
  }
  if (
    action.action === 'atlassian_read' ||
    action.action === 'jira_edit' ||
    action.action === 'confluence_edit'
  ) {
    return atlassianAuditFacts(action);
  }
  if (action.action === 'servicenow_read' || action.action === 'servicenow_edit') {
    return serviceNowAuditFacts(action);
  }
  if (action.action === 'rules_edit') return rulesEditAuditFacts(action);
  if (action.action === 'plugins_edit') return pluginsEditAuditFacts(action);
  if (action.action === 'crew_edit') return crewEditAuditFacts(action);
  if (action.action === 'workflow_control') return workflowControlAuditFacts(action);
  if (action.action === 'link_repo') return { action: action.action, path: action.path };
  if (action.action === 'github_read') return { action: action.action, repo: action.repo };
  if (action.action === 'clone_repo') {
    return { action: action.action, repo: action.repo, parentPath: action.parentPath };
  }
  if (action.action === 'send_to_chat') return sendToChatAuditFacts(action);
  if (action.action === 'start_threads' || action.action === 'settle_thread') {
    return threadActionAuditFacts(action);
  }
  if (action.action === 'ask_spark') return askSparkAuditFacts(action);
  return action;
}

export function auditAction(
  run: ActionRun,
  action: SparkAction,
  outcome: Record<string, unknown>,
): void {
  run.hooks.audit?.message('harness', {
    method: `spark/${action.action}`,
    params: redactValue({
      action: auditedAction(action),
      ...(run.scope.assistant ? { by: ASK_SPARK_ACTOR } : {}),
      ...outcome,
    }),
  });
}

async function awaitResult(
  context: SparkToolContext,
  run: ActionRun,
  id: string,
): Promise<Approval | null> {
  const signal = context.signal
    ? AbortSignal.any([run.hooks.signal, context.signal])
    : run.hooks.signal;
  const deadline = Date.now() + RESULT_WAIT_MS;
  for (;;) {
    const current = await getApproval(context.deps.db, id);
    if (!current || sparkResultFinished(current.payload.sparkResult)) return current;
    const remaining = deadline - Date.now();
    if (signal.aborted || remaining <= 0) return null;
    await run.hooks.waiters.wait(id, Math.min(run.hooks.pollMs, remaining), signal);
  }
}

function finished(approval: Approval) {
  const result = approval.payload.sparkResult!;
  if (result.state === 'failed') {
    throw new SparkToolError(`Spark could not do it: ${result.message ?? 'it failed.'}`);
  }
  return { outcome: 'done', message: result.message, url: result.url, ...result.output };
}

export interface ProposeOptions {
  alwaysAsk?: boolean;
  path?: ActionPath;
  askedFor?: boolean;
  options?: readonly ApprovalOption[];
  audit?: Record<string, unknown>;
  sendsTo?: string | null;
  sendSubject?: string;
  confirmName?: string;
  declineName?: string;
  observed?: readonly string[];
  decide?: () => Promise<{ path: ActionPath; observed: readonly string[] }>;
}

export async function proposeAction(
  context: SparkToolContext,
  action: SparkAction,
  options: ProposeOptions = {},
) {
  const run = actionRun(context.scope);
  const assistant = run.scope.assistant === true;
  if (assistant) {
    const refusal = await assistantRefusal(
      context.deps.db,
      run.scope.workspaceId,
      run.runId,
      action,
    );
    if (refusal) {
      auditAction(run, action, { outcome: 'refused', reason: refusal });
      throw new SparkToolError(refusal);
    }
  }
  let observed = options.observed
    ? [...options.observed]
    : ((await run.scope.observations?.labels()) ?? []);
  const facts = await actionFacts(context.deps.db, run.runId, action.action);
  let path = options.path
    ? options.path
    : options.alwaysAsk
      ? 'confirm'
      : assistant
        ? await assistantPath(context.deps.db, run.scope.workspaceId, run.runId, action)
        : actionPath(facts);
  const askedFor =
    options.askedFor === true ||
    (options.path === undefined && !assistant && path === 'perform' && modeAsks(facts));
  const failedBefore = await lastFailedAttempt(
    context.deps.db,
    run.scope.conversationId,
    action.action,
  );
  let audit = options.audit;
  if (options.decide) {
    const decided = await options.decide();
    path = decided.path;
    observed = [...decided.observed];
    if (observed.length > 0) audit = { ...audit, readBefore: observed };
  }
  if (facts.customAgent || action.action === 'db_write') path = 'confirm';
  const card = await postCard(context.deps.db, run, action, {
    path,
    requested: facts.requested,
    askedFor: askedFor && !options.decide,
    observed,
    ...(options.confirmName ? { confirmName: options.confirmName } : {}),
    ...(options.declineName ? { declineName: options.declineName } : {}),
    ...(options.options ? { options: options.options } : {}),
  });
  if (path === 'confirm') {
    auditAction(run, action, {
      outcome: 'waiting_for_user',
      approvalId: card.id,
      ...audit,
    });
    return {
      outcome: 'waiting_for_user',
      approvalId: card.id,
      message: WAITING_MESSAGE,
      ...(failedBefore ? { lastAttempt: `${LAST_ATTEMPT_FAILED} ${failedBefore}` } : {}),
    };
  }
  auditAction(run, action, {
    outcome: 'performing',
    approvalId: card.id,
    ...audit,
    ...(isCalendarAction(action.action) ||
    isAtlassianAction(action.action) ||
    isServiceNowAction(action.action)
      ? { ranWithoutReview: true }
      : {}),
  });
  const target = options.sendsTo === undefined ? SENDS_TO[action.action] : options.sendsTo;
  if (target && observed.length > 0) {
    run.scope.observations?.sentOut({
      toolCallId: null,
      subject: options.sendSubject ?? card.title,
      target,
      observed,
      approvalId: card.id,
    });
  }
  const settled = await awaitResult(context, run, card.id);
  if (!settled)
    return { outcome: 'in_progress', approvalId: card.id, message: IN_PROGRESS_MESSAGE };
  return finished(settled);
}
