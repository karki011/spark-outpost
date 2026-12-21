import {
  APPROVAL_TIMED_OUT,
  APPROVAL_WAIT_MINUTES,
  modeKind,
  modePosture,
  type AgentModeOption,
  type ModePosture,
  type Approval,
  type RunEvent,
  ALLOWED_REASONS,
} from '@spark-outpost/contracts';
import { forcePush } from '../approvals/git-commands.ts';
import { baseUpdateRoot } from '../approvals/base-update.ts';
import { defaultBranch } from '../projects/chat-worktrees.ts';
import type { PublishGrant } from '../approvals/publish-policy.ts';
import { diskFiles } from '../approvals/file-lister.ts';
import { PLAIN_AGENT_ASK } from '../approvals/camp-file-commands.ts';
import { HELD_REASON, heldCommand, type Held } from '../crew-flows/held-sends.ts';
import { withPrefetchedFiles } from '../approvals/prefetched-files.ts';
import { readGrantedCommand } from '../approvals/readable-real.ts';
import { secretReadLabels } from '../approvals/secret-reads.ts';
import { secretSend, withoutSentSecrets } from '../approvals/secret-send.ts';
import {
  FS_WRITE_TOOL_KIND,
  decideRuled,
  secretLabels,
  type ApprovalRequest,
  type DecideOptions,
  type Decision,
  type RunRules,
} from '../approvals/decide.ts';
import type { NewApproval } from '../persistence/approvals.ts';
import type { AppendOptions } from '../persistence/run-events.ts';
import { LeaseLostError, type RunStore } from '../run-store/run-store.ts';
import type { GateRules } from '../run-store/run-gate-facts.ts';
import type { GateAnswer, PermissionGate } from '../providers/provider.ts';
import type { RunObservations } from '../observations/run-observations.ts';
import type { Append } from './agent-turn.ts';
import { waitForApproval, type ApprovalWaiters, type WaitResult } from './approval-waiters.ts';
import { chosenModeWhy } from './ask-auto.ts';
import { runEvents } from './run-events.ts';
import { approvalPayload, displayTitle, refusedSubject, subject } from './approval-payload.ts';
import { parseShell } from '../approvals/shell-parse.ts';
import { blockedNote, policyDenial } from '../approvals/policy-blocked.ts';
import { denialStreak, neverWaits, noWaitRefusal } from './card-waits.ts';
import {
  allowOption,
  askedOptions,
  rejectOption,
  toRule,
  userNote,
  type Asking,
} from './approval-options.ts';

const afterQueuedUpdates = () => new Promise<void>((resolve) => setImmediate(resolve));

interface Weighed {
  decision: Decision;
  rule: string | null;
  secretReads: string[];
  held?: Held;
}

const UNDECIDED: Weighed = {
  decision: { verdict: 'ask', reason: null },
  rule: null,
  secretReads: [],
};

export const APPROVAL_TIMEOUT_MS = APPROVAL_WAIT_MINUTES * 60 * 1000;
export const APPROVAL_POLL_MS = 1000;
export const APPROVAL_TIMEOUT_MESSAGE = APPROVAL_TIMED_OUT;

export interface ObservedDecision {
  verdict: 'allow' | 'reject' | 'ask';
  by: string | null;
  approvalId: string | null;
}

export type EditObserver = (request: ApprovalRequest, decision: ObservedDecision) => void;

export interface PlanModeHooks {
  proposed(request: ApprovalRequest & { plan: string }): Promise<string | null>;
  decided(planId: string, answer: GateAnswer): Promise<void>;
}

export interface GateDeps {
  runStore: RunStore;
  runId: string;
  provider: string;
  mode: string | null;
  modes?: readonly AgentModeOption[];
  posture?: ModePosture;
  changesProject?: boolean;
  askRun?: boolean;
  askRunReason?: string;
  askEdits?: boolean;
  readsOnly?: boolean;
  unattended?: boolean;
  steerNote?: (note: string) => Promise<unknown>;
  askBaseUpdate?: boolean;
  workRun?: boolean;
  askAuto?: () => Promise<string | null>;
  extraAllowlist?: () => readonly string[];
  append: Append;
  waiters: ApprovalWaiters;
  pollMs?: number;
  timeoutMs?: number;
  onTimeout: () => void;
  backup: (paths: readonly string[]) => Promise<void>;
  observe?: EditObserver;
  plans?: PlanModeHooks;
  observations?: RunObservations | undefined;
  publish?: PublishGrant | undefined;
  holdsSends?: boolean;
  onRefused?: (what: string, reason: string) => Promise<void>;
  readable?: readonly string[];
}

function autoAsked(deps: GateDeps, request: ApprovalRequest): boolean {
  return request.kind === 'execute' || (deps.askEdits === true && request.kind === 'edit');
}

export async function forcePushDefault(request: ApprovalRequest): Promise<string | null> {
  const root = request.roots[0]?.path;
  if (!root || !request.command || forcePush(request.command)?.kind !== 'ask') return null;
  return defaultBranch(root).catch(() => null);
}

function policyBlocked(answer: GateAnswer, denial: string): GateAnswer {
  if (answer.outcome !== 'selected') return answer;
  return { ...answer, denial };
}

export interface ApprovalGate extends PermissionGate {
  raise(
    card: NewApproval,
    request: ApprovalRequest,
    signal: AbortSignal,
    asked: (approvalId: string) => void,
  ): Promise<GateAnswer>;
}

export function createApprovalGate(deps: GateDeps): ApprovalGate {
  const store = deps.runStore;
  const codexOnWindows = deps.provider === 'codex' && process.platform === 'win32';
  const grants = new Set<string>();
  const settled = deps.steerNote ? denialStreak(deps.steerNote) : () => undefined;
  const noWait = noWaitRefusal(deps);
  let waiting = 0;

  const newApproval = (
    request: ApprovalRequest,
    reason: string | null,
    asking: Asking = {},
  ): NewApproval => ({
    runId: deps.runId,
    toolCallId: request.toolCallId,
    rpcId: request.rpcId,
    kind: request.kind,
    title: displayTitle(request),
    payload: approvalPayload(request, asking),
    options: askedOptions(request.options, asking),
    reason,
  });

  const rulesOf = (gate: GateRules): RunRules => ({
    allow: gate.allowed.flatMap((approval) => toRule(approval) ?? []),
    reject: gate.rejected.flatMap((approval) => toRule(approval) ?? []),
  });

  const modeOf = (request: ApprovalRequest) => request.mode ?? deps.mode;
  const modeLabel = (mode: string | null) =>
    deps.modes?.find((option) => option.id === mode)?.label ?? mode ?? 'default';
  const postureOf = (request: ApprovalRequest) => {
    if (deps.posture) return deps.posture;
    const mode = modeOf(request);
    return modePosture(deps.provider, mode, modeKind(deps.modes ?? [], mode));
  };

  const planningWhy = (request: ApprovalRequest) => {
    if (deps.posture || postureOf(request) !== 'read_only') return null;
    return chosenModeWhy(deps.provider, deps.mode, deps.modes ?? []);
  };

  const allowedWhy = (
    decision: Extract<Decision, { verdict: 'allow' }>,
    request: ApprovalRequest,
  ): string => {
    if (decision.why !== undefined) return decision.why;
    if (decision.by === 'allowlist') return ALLOWED_REASONS.allowlist;
    if (decision.by === 'run_rule') return ALLOWED_REASONS.runRule;
    return `${modeLabel(modeOf(request))} mode`;
  };

  const observe = (request: ApprovalRequest, decision: ObservedDecision) => {
    if (!deps.observe || request.kind !== 'edit' || request.diffs.length === 0) return;
    try {
      deps.observe(request, decision);
    } catch (error) {
      console.error('Could not observe an edit request', error);
    }
  };

  const grant = async (request: ApprovalRequest) => {
    if (request.kind !== 'edit') return;
    request.paths.forEach((target) => grants.add(target));
    await deps.backup(request.paths);
  };

  const allow = async (
    request: ApprovalRequest,
    note: string,
    approvalId?: string,
  ): Promise<GateAnswer> => {
    const option = allowOption(request.options);
    if (!option)
      return { outcome: 'cancelled', note: `Declined: ${subject(request)} (no allow option)` };
    await grant(request);
    return {
      outcome: 'selected',
      optionId: option.optionId,
      allowed: true,
      note,
      ...(approvalId ? { approvalId } : {}),
    };
  };

  const quietly = (answer: GateAnswer): GateAnswer =>
    answer.outcome === 'selected' ? { ...answer, quiet: true } : answer;

  const reject = (
    request: ApprovalRequest,
    note: string,
    approvalId?: string,
    chosen?: string | null,
  ): GateAnswer => {
    const option =
      request.options.find((candidate) => candidate.optionId === chosen) ??
      rejectOption(request.options);
    return option
      ? {
          outcome: 'selected',
          optionId: option.optionId,
          allowed: false,
          note,
          ...(approvalId ? { approvalId } : {}),
        }
      : { outcome: 'cancelled', note };
  };

  const waitForDecision = (id: string, signal: AbortSignal): Promise<WaitResult> =>
    waitForApproval(id, {
      cards: store,
      waiters: deps.waiters,
      signal,
      timeoutMs: deps.timeoutMs ?? APPROVAL_TIMEOUT_MS,
      pollMs: deps.pollMs ?? APPROVAL_POLL_MS,
    });

  const emit = async (event: RunEvent, options?: AppendOptions) => {
    try {
      await deps.append(event, options);
    } catch (error) {
      if (!(error instanceof LeaseLostError)) throw error;
    }
  };

  const settle = async (
    pending: Approval,
    result: WaitResult,
    request: ApprovalRequest,
  ): Promise<GateAnswer> => {
    const what = subject(request);
    if (result === 'aborted') {
      const cancelled = await store.settleCard(pending.id, {
        status: 'cancelled',
        decidedBy: 'stop',
        optionId: null,
      });
      if (cancelled) await emit(runEvents.approvalDecided(cancelled));
      return { outcome: 'cancelled', note: `Cancelled: ${what} (stopped while waiting for you)` };
    }
    if (result === 'timeout') {
      const expired = await store.settleCard(pending.id, {
        status: 'expired',
        decidedBy: 'timeout',
        optionId: rejectOption(request.options)?.optionId ?? null,
      });
      if (expired) {
        settled('expired');
        await emit(runEvents.approvalDecided(expired));
        deps.onTimeout();
        return reject(request, `Declined: ${what} (${APPROVAL_TIMEOUT_MESSAGE.toLowerCase()})`);
      }
      const decided = await store.getCard(pending.id);
      return settle(pending, decided ?? 'aborted', request);
    }
    await emit(
      runEvents.approvalDecided(result),
      waiting === 0 ? { transition: { status: 'running' } } : undefined,
    );
    settled(result.status);
    const note = userNote(result, what);
    if (result.status !== 'allowed' || !result.decisionOptionId) {
      return reject(request, note, result.id, result.decisionOptionId);
    }
    await grant(request);
    return {
      outcome: 'selected',
      optionId: result.decisionOptionId,
      allowed: true,
      note,
      approvalId: result.id,
    };
  };

  const raise = async (
    card: NewApproval,
    request: ApprovalRequest,
    signal: AbortSignal,
    asked: (approvalId: string) => void,
  ): Promise<GateAnswer> => {
    const pending = await store.insertCard(card);
    asked(pending.id);
    waiting += 1;
    let result: WaitResult;
    try {
      await emit(runEvents.approvalRequested(pending), {
        transition: { status: 'awaiting_approval' },
      });
      result = await waitForDecision(pending.id, signal);
    } finally {
      waiting -= 1;
    }
    return settle(pending, result, request);
  };

  const ask = async (
    request: ApprovalRequest,
    reason: string | null,
    signal: AbortSignal,
    asking: Asking,
  ): Promise<GateAnswer> => {
    const answer = await raise(newApproval(request, reason, asking), request, signal, (id) => {
      observe(request, { verdict: 'ask', by: null, approvalId: id });
      if (!asking.observed) return;
      deps.observations?.egressAsked({
        approvalId: id,
        subject: subject(request),
        reason,
        observed: asking.observed,
        sendsTo: asking.sendsTo,
      });
    });
    const secretAllowed = asking.secretFiles !== undefined && answer.outcome === 'selected';
    return secretAllowed ? readSecrets(answer, secretLabels(request)) : answer;
  };

  const readSecrets = (answer: GateAnswer, labels: readonly string[]): GateAnswer => {
    if (answer.outcome !== 'selected' || !answer.allowed) return answer;
    for (const label of labels) deps.observations?.record({ source: 'secret_file', label });
    return answer;
  };

  const decideRequest = async (
    given: ApprovalRequest,
    signal: AbortSignal,
  ): Promise<GateAnswer> => {
    const reading = await readGrantedCommand(given, deps.readable, codexOnWindows);
    const { request: asked, readAs } = reading;
    const sent = await secretSend(readAs ? { ...asked, command: readAs } : asked);
    const request = await withoutSentSecrets(asked, sent);
    const judged = readAs ? { ...request, command: readAs } : request;
    const what = subject(request);
    await afterQueuedUpdates();
    if (signal.aborted) return { outcome: 'cancelled', note: `Cancelled: ${what} (stopped)` };
    const covered =
      request.toolKind === FS_WRITE_TOOL_KIND &&
      request.paths.length > 0 &&
      request.paths.every((target) => grants.has(target));
    if (covered) return allow(request, `Wrote ${what.replace(/^Edit /, '')}`);
    const gate = await store.gateRules(deps.runId);
    const { projectAllowlist, instructionGrants } = gate;
    const runRules = rulesOf(gate);
    if (signal.aborted) return { outcome: 'cancelled', note: `Cancelled: ${what} (stopped)` };
    const allowlist = [...projectAllowlist, ...(deps.extraAllowlist?.() ?? [])];
    const facts = await store.gateFacts({
      runId: deps.runId,
      request: judged,
      baseUpdateRoot: deps.askBaseUpdate ? baseUpdateRoot(judged) : null,
      publish: deps.publish,
    });
    const options: DecideOptions = {
      changesProject: deps.changesProject === true,
      askRun: deps.askRun === true,
      ...(deps.askRunReason ? { askRunReason: deps.askRunReason } : {}),
      askEdits: deps.askEdits === true,
      readsOnly: deps.readsOnly === true,
      baseUpdate: facts.baseUpdate,
      workRun: deps.workRun === true,
      askAutoWhy: autoAsked(deps, request) && deps.askAuto ? await deps.askAuto() : null,
      planningWhy: planningWhy(request),
      defaultBranch: await forcePushDefault(judged),
      observed: (await deps.observations?.labels()) ?? [],
      own: facts.own,
      secretSend: sent,
      instructionGrants,
      outsideWriteGrant: facts.outsideWriteGrant,
      shell: request.kind === 'execute' ? await parseShell(judged.command) : null,
      agentAsks: Boolean(request.agentReason),
      agentAsksPlainly: request.agentReason === PLAIN_AGENT_ASK,
      powershell: reading.unreadable,
      readAs,
      sparkRules: facts.sparkRules,
      ...facts.publish,
    };
    const weighed = await withPrefetchedFiles(
      diskFiles,
      (files): Weighed => {
        const held = deps.holdsSends ? heldCommand(judged, files, options.own ?? null) : null;
        if (held) {
          return {
            decision: { verdict: 'reject', reason: HELD_REASON },
            rule: null,
            secretReads: [],
            held,
          };
        }
        return {
          ...decideRuled(postureOf(request), request, runRules, allowlist, { ...options, files }),
          secretReads: secretReadLabels(judged, files, options.shell ?? null),
        };
      },
      UNDECIDED,
    );
    if (weighed.held) await store.recordHeldSend(deps.runId, weighed.held);
    const { rule, secretReads } = weighed;
    const decision = noWait ? neverWaits(weighed.decision, noWait) : weighed.decision;
    if (decision.verdict === 'ask') {
      const { outsideWrite, ...asked } = decision;
      const session = outsideWrite ? await store.outsideWriteSession(deps.runId) : null;
      const asking = outsideWrite ? { ...asked, outsideWrite: session ?? (true as const) } : asked;
      return readSecrets(await ask(request, decision.reason, signal, asking), secretReads);
    }
    if (decision.verdict === 'reject') {
      const ruled = decision.sparkRule ? { sparkRule: decision.sparkRule } : {};
      const denied = await store.insertCard(newApproval(request, decision.reason, ruled), {
        status: 'denied',
        decidedBy: 'policy',
        optionId: rejectOption(request.options)?.optionId ?? null,
      });
      observe(request, { verdict: 'reject', by: 'policy', approvalId: denied.id });
      await deps.onRefused?.(what, decision.reason).catch((error: unknown) => console.error(error));
      if (decision.sparkRule) await emit(runEvents.approvalDecided(denied));
      const note = blockedNote(refusedSubject(request), decision.reason, rule ?? undefined);
      return policyBlocked(reject(request, note, denied.id), policyDenial(what, decision.reason));
    }
    const option = allowOption(request.options);
    const recorded = await store.insertCard(newApproval(request, null), {
      status: option ? 'allowed' : 'denied',
      decidedBy: decision.by,
      optionId: option?.optionId ?? null,
    });
    observe(request, {
      verdict: option ? 'allow' : 'reject',
      by: decision.by,
      approvalId: recorded.id,
    });
    const allowed = quietly(
      await allow(request, `Allowed ${what} (${allowedWhy(decision, request)})`, recorded.id),
    );
    if (decision.sent && allowed.outcome === 'selected') {
      deps.observations?.sentOut({
        toolCallId: request.toolCallId,
        subject: what,
        approvalId: recorded.id,
        ...decision.sent,
      });
    }
    return readSecrets(allowed, secretReads);
  };

  const review = async (request: ApprovalRequest, signal: AbortSignal): Promise<GateAnswer> => {
    const plan = request.plan;
    if (!plan || !deps.plans || signal.aborted) return decideRequest(request, signal);
    const planId = await deps.plans.proposed({ ...request, plan });
    const answer = await decideRequest(request, signal);
    if (planId) await deps.plans.decided(planId, answer);
    return answer;
  };

  return {
    review,
    raise,
    ...(deps.readable ? { readable: deps.readable } : {}),
    ...(deps.onRefused ? { refused: deps.onRefused } : {}),
  };
}
