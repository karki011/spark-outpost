import type { TurnResult, TurnOptions } from './turn-result.ts';
export type { TurnResult, TurnOptions } from './turn-result.ts';
import type { MemoryDelivery } from '../memory/delivery.ts';
import { backgroundParking } from './background-parking.ts';
import type { ParkedTurns } from './parked-turns.ts';
import { STOPPED_BY_QUIT, type RunEvent } from '@spark-outpost/contracts';
import { auditSparkHandoff } from './spark-audit.ts';
import { asksThroughGate, liveTurn, promptWithBrowserCheck } from './turn-facts.ts';
import type { Db } from '../persistence/db.ts';
import type { Lease } from '../persistence/jobs.ts';
import type { AppendOptions } from '../persistence/run-events.ts';
import { LeaseLostError, RUN_SIGNAL_FALLBACK_MS, type RunStore } from '../run-store/run-store.ts';
import { isReport } from '../run-store/run-reports.ts';
import { ProviderError, type Provider } from '../providers/provider.ts';
import { createSessionTitleWatch, userTitleToSend } from '../titles/session-title.ts';
import { hidesTitleLine } from '../titles/title-line.ts';
import { withoutSecretValues } from '../audit/secret-values.ts';
import { turnSecretValues } from '../approvals/secret-send.ts';
import {
  APPROVAL_POLL_MS,
  APPROVAL_TIMEOUT_MESSAGE,
  APPROVAL_TIMEOUT_MS,
} from './approval-gate.ts';
import { ApprovalWaiters } from './approval-waiters.ts';
import { createAuditRecorder } from './audit-recorder.ts';
import { prepareAskRun, prepareDoRun, prepareQuestions, prepareSparkWorkRun } from './do-run.ts';
import { watchModeRequests } from './mode-requests.ts';
import { publishGrant, publishScope, startBasis } from './publish-context.ts';
import { openMemberInbox } from './member-inbox.ts';
import { turnNotes } from '../threads/message-prompt.ts';
import { createOutputQuiet } from './output-quiet.ts';
import { watchTurn, type TurnWatchOptions } from './turn-watch.ts';
import { guardedRun, modelSwitchEvents } from './model-guard.ts';
import { createReplyText } from './reply-text.ts';
import { createWordRelease } from './word-release.ts';
import type { RunInput } from './run-input.ts';
import { spendRecorder } from './run-metadata.ts';
import { runEvents } from './run-events.ts';
import { TEST_RUNNER_ALLOWLIST } from '../approvals/command-kinds.ts';
import { proposedPlan } from '../plans/codex-plan.ts';
import { plansThisTurn } from '../plans/plan-mode.ts';
import { createPlanRecorder, recordPlanOutput } from './plan-recorder.ts';
import { createTaskRecorder } from './task-recorder.ts';
import type { GitHubAccess } from '../tasks/agent-pull-request.ts';
import { createCommandRecorder } from './command-recorder.ts';
import { sparkCommandScope } from './command-scope.ts';
import { createTurnEvents } from './turn-events.ts';
import { backgroundTaskBridge } from './background-task-bridge.ts';
import { failedTurn, keptAfterCancel } from './turn-failure.ts';
import { createLiveCost } from '../usage/live-cost.ts';
import { fastOptionOf } from '../agents/acp/fast-option.ts';
import { turnSessionFor, type TurnSession } from './turn-session.ts';
import type { SweepLimits } from '../persistence/provider-sessions.ts';
import { commandAllowlistFromRules } from '../agent-config/allow-rules.ts';
import { fulfilled, together } from './together.ts';
import { doBaseline, startTurnReads } from './turn-preflight.ts';
import { withMoveNote } from './project-move.ts';
import { assistantPreamble, assistantScope } from '../companion/assistant.ts';
import { startAssistantTurn, type AssistantTurn } from '../companion/assistant-turn.ts';
import type { AssistantIdleCompaction } from '../companion/assistant-idle.ts';
import type { BeforeExpiry } from '../compaction/before-expiry.ts';
import { createRunObservations } from '../observations/run-observations.ts';
import { createObservedEdits } from './observed-edits.ts';
import { observeSession } from './session-audit.ts';
import { watchedSends } from '../observations/send-watch.ts';
import { scannedObserver } from '../observations/output-scan.ts';
import type { RunControl } from './run-control.ts';
import type { SlackcliFinder } from '../slackcli/find.ts';

export { startControl, type RunControl, type StopReason } from './run-control.ts';

const INBOX_POLL_MS = 1000;
export type Append = (event: RunEvent, options?: AppendOptions) => Promise<number | null>;

export interface TurnDeps {
  memoryDelivery?: () => MemoryDelivery | null;
  db: Db;
  runStore: RunStore;
  providers: ReadonlyMap<string, Provider>;
  leaseSeconds: number;
  cancelPollMs?: number;
  approvalWaiters?: ApprovalWaiters;
  approvalPollMs?: number;
  approvalTimeoutMs?: number;
  sessionLimits?: SweepLimits;
  inboxPollMs?: number;
  turnWatch?: Pick<TurnWatchOptions, 'quietMs' | 'tickMs'>;
  browserPane?: boolean;
  slackcli?: SlackcliFinder;
  assistantIdle?: AssistantIdleCompaction;
  beforeExpiry?: Pick<BeforeExpiry, 'interrupt'>;
  parked?: Pick<ParkedTurns, 'park'>;
  shipAccess?: GitHubAccess;
  researchCopies?: string | undefined;
}

export async function runAgentTurn(
  deps: TurnDeps,
  lease: Lease,
  input: RunInput,
  append: Append,
  control: Pick<RunControl, 'signal' | 'reason' | 'stop'>,
  options: TurnOptions = {},
): Promise<TurnResult> {
  const store = deps.runStore;
  const reported = { runId: lease.runId, workspaceId: input.workspaceId, provider: input.provider };
  const tasks = createTaskRecorder(deps.db, lease.runId, input.prompt, append, {
    recordsPlan: options.recordsPlan ?? true,
    github: deps.shipAccess,
  });
  const plans = createPlanRecorder({
    db: deps.db,
    runId: lease.runId,
    conversationId: input.identity.threadId,
    root: input.projectRoots[0] ?? null,
    taskId: () => tasks.taskId(),
    append,
  });
  const startedAt = Date.now();
  const live = createLiveCost(
    input.provider,
    input.settings.model,
    undefined,
    fastOptionOf(input.provider),
  );
  const reads = startTurnReads(deps.db, input, options.prefs);
  const secretValues = await turnSecretValues(input.projectRoots);
  const audit = createAuditRecorder({
    write: (entries) =>
      store.writeAudit(
        lease,
        entries.map((entry) => ({
          ...entry,
          payload: withoutSecretValues(entry.payload, secretValues),
        })),
      ),
  });
  const observations = createRunObservations({
    db: deps.db,
    runId: lease.runId,
    audit,
  });
  const edits =
    input.mode === 'do' && !input.chatFolder
      ? createObservedEdits({
          db: deps.db,
          workspaceId: input.workspaceId,
          runId: lease.runId,
          root: input.projectRoots[0] ?? null,
          alsoFor: options.backupAlsoFor,
        })
      : null;
  let auditSettled = false;
  const settleAudit = async () => {
    if (auditSettled) return;
    auditSettled = true;
    await edits?.settled();
    await observations.settled();
    if (control.reason() === 'lease_lost') return audit.discard();
    await audit.close();
    const estimate = control.signal.aborted ? live.unreported() : 0;
    await store
      .recordMetrics(
        lease.runId,
        {
          ...options.clock?.metrics(),
          durationMs: Date.now() - startedAt,
          toolCallCount: audit.toolCallCount(),
          memoryDelivery: deps.memoryDelivery?.() ?? null,
        },
        estimate,
        live.standardTier(),
      )
      .catch((error: unknown) => console.error('Could not record run metrics', error));
  };
  const reply = createReplyText(append, secretValues, hidesTitleLine(input));
  const words = createWordRelease(append, reply);
  const appendCard = words.append;
  let turnSession: TurnSession | null = null;
  let assistantTurn: AssistantTurn | null = null;
  const ended = async (settled: TurnResult) => {
    await assistantTurn?.settled();
    await turnSession
      ?.finished({ ...settled, stopReason: control.reason() })
      .catch((error: unknown) => console.error('Could not record the agent session', error));
    await tasks.finished();
    return settled;
  };
  const result = (outcome: TurnResult['outcome'], error: string | null = null): TurnResult => ({
    outcome,
    error,
    ...reply.result(),
  });
  const taskBridge = backgroundTaskBridge(store, lease.runId, RUN_SIGNAL_FALLBACK_MS);
  const modeWatch =
    input.mode === 'do'
      ? watchModeRequests(store, lease.runId, deps.cancelPollMs ?? RUN_SIGNAL_FALLBACK_MS)
      : null;
  const watcher = watchTurn({
    runId: lease.runId,
    append,
    ...deps.turnWatch,
    steer: (text) => inbox?.note(text) ?? Promise.resolve(false),
    secretValues,
  });
  const inbox = input.assistant
    ? null
    : openMemberInbox(store, {
        conversationId: input.identity.threadId,
        runId: lease.runId,
        topRunId: input.parentRunId ?? lease.runId,
        provider: input.provider,
        lease,
        pollMs: deps.inboxPollMs ?? INBOX_POLL_MS,
        append,
        replySoFar: () => replySoFar(),
        observed: observations.record,
        onSteerWait: watcher.steersUnanswered,
      });
  const showTitle = (title: string) => store.applyReportedTitle(lease, title, secretValues);
  const sessionTitle = createSessionTitleWatch(secretValues, userTitleToSend(input), showTitle);
  const parking = backgroundParking(deps.parked, () => control.stop('quit'));
  const watch = { ...input, db: deps.db, runId: lease.runId, observations };
  const observer = watchedSends(scannedObserver(audit, secretValues, observations.record), watch);
  const replySoFar = reply.soFar;
  const outputQuiet = createOutputQuiet();
  const guard = { ...input, db: deps.db, runId: lease.runId, append };
  const commands = createCommandRecorder({ ...guard, steps: store, secretValues, replySoFar });
  const keepOutputFile = taskBridge.keep;
  const events = createTurnEvents({ append, secretValues, replySoFar, keepOutputFile });
  try {
    if (await store.isCancelRequested(lease.runId)) control.stop('cancelled');
    if (control.signal.aborted && control.reason() !== 'lease_lost') {
      await settleAudit();
      return result('cancelled');
    }
    const provider = deps.providers.get(input.provider);
    if (!provider) throw new ProviderError(`Provider "${input.provider}" is not available.`);
    if (!input.parentRunId && input.provider === 'claude')
      await store
        .prepareBookmark(lease, input.workspaceId, input.provider)
        .catch((error: unknown) => console.error('Initial usage checkpoint failed', error));
    const changesProject = input.mode === 'do' && input.parentRunId === null;
    const [[snapshot, rails], session, [repo, modes, extensions, spark], publish, commandScope] =
      await together([
        doBaseline({ ...input, db: deps.db, runId: lease.runId, audit }, options.keepSnapshot),
        turnSessionFor(deps, input).then((prepared) => (turnSession = prepared)),
        reads.then(fulfilled),
        publishScope(deps.db, input),
        sparkCommandScope(deps.db, lease.runId, input, { observations }),
      ]);
    const { userMcp, userPlugins } = extensions;
    options.clock?.mark('preflight');
    const trustedCommands = commandAllowlistFromRules(repo.flatMap((root) => root.allowRules));
    const gateOptions = {
      db: deps.db,
      runStore: store,
      runId: lease.runId,
      provider: input.provider,
      mode: input.agentMode,
      modes,
      extraAllowlist: () => [...trustedCommands, ...TEST_RUNNER_ALLOWLIST],
      append: appendCard,
      waiters: deps.approvalWaiters,
      pollMs: deps.approvalPollMs,
      timeoutMs: deps.approvalTimeoutMs,
      onTimeout: () => control.stop('approval_timeout'),
      observations,
      researchCopies: deps.researchCopies,
      steerNote: inbox ? (note: string) => inbox.note(note) : undefined,
    };
    const asking = asksThroughGate(input);
    const approvals =
      input.mode === 'do'
        ? await prepareDoRun({
            ...gateOptions,
            changesProject,
            projectRoots: input.projectRoots,
            keepsCopies: !input.chatFolder,
            backupAlsoFor: options.backupAlsoFor,
            observe: options.observeEdits,
            plans: plans.hooks,
            publish: publishGrant(input),
            snapshot,
          })
        : input.sparkWork && input.projectRoots.length > 0
          ? prepareSparkWorkRun(gateOptions, input)
          : asking
            ? prepareAskRun(gateOptions, input)
            : undefined;
    const asksUser = input.parentRunId === null && !input.assistant;
    const questions = asksUser ? prepareQuestions(gateOptions, approvals) : undefined;
    const recordSpend = spendRecorder(
      (usage) => store.recordUsage(lease.runId, usage),
      input.provider,
      session,
    );
    auditSparkHandoff(audit, input, spark.teammate);
    const preamble = input.assistant ? assistantPreamble(input) : withMoveNote(input);
    assistantTurn =
      input.assistant && !input.pilot
        ? await startAssistantTurn(
            deps.db,
            input.workspaceId,
            lease.runId,
            audit,
            session?.target ?? null,
          )
        : null;
    const note = assistantTurn
      ? assistantTurn.note
      : turnNotes(options.secondPrompt ? null : input.chatAsk);

    const turnPreamble = [
      note,
      input.pilotApp
        ? 'The last approved Pilot app was ' +
          input.pilotApp +
          '. This is context only. Verify it again.'
        : null,
    ]
      .filter(Boolean)
      .join('\n\n');
    if (input.modelSwitch) {
      await store.recordModelSwitch(lease.runId, input.modelSwitch);
      for (const event of modelSwitchEvents(input.modelSwitch)) await append(event);
    }
    for await (const output of outputQuiet.tracked(
      guardedRun(guard, provider, {
        prompt: promptWithBrowserCheck(input.prompt, input, deps.browserPane === true),
        ...(input.pilot && { pilotPrevious: input.pilotPrevious ?? null }),
        attachments: input.attachments,
        history: input.seed ? input.history.slice(input.seed.historyFrom) : input.history,
        settings: input.settings,
        acpV2: spark.acpV2,
        ...(input.acpAgentId !== undefined ? { acpAgentId: input.acpAgentId } : {}),
        projectRoots: input.projectRoots,
        signal: control.signal,
        observe: (output) => {
          watcher.observe(output);
          if (output.kind === 'session') session?.noteSession(output);
          assistantTurn?.see(output);
          edits?.see(output);
          options.onProduced?.(output);
        },
        audit: observer,
        ...(input.mode ? { mode: input.mode } : {}),
        ...(input.stepEdits ? { stepEdits: true } : {}),
        ...(input.sparkWork ? { sparkWork: true } : {}),
        ...(changesProject ? { changesProject: true } : {}),
        ...(changesProject && !input.chatFolder && startBasis(input) ? { publishes: true } : {}),
        ...(input.chatFolder ? { chatFolder: true } : {}),
        ...(plansThisTurn(input) ? { planning: true } : {}),
        ...(input.plansFirst ? { plansFirst: true } : {}),
        ...(approvals ? { approvals } : {}),
        ...(questions ? { questions } : {}),
        ...(approvals && modeWatch ? { modeRequests: modeWatch } : {}),
        taskStops: taskBridge.stops,
        ...(inbox ? { steering: inbox } : {}),
        ...(inbox ? { inbox } : {}),
        ...(input.askTitle ? { askTitle: true } : {}),
        ...userTitleToSend(input),
        ...(preamble ? { preamble } : {}),
        ...(turnPreamble ? { turnPreamble } : {}),
        ...(session ? { session: session.target } : {}),
        ...liveTurn(input, session),
        ...(repo.length > 0 ? { repo } : {}),
        ...(userPlugins.length > 0 ? { userPlugins } : {}),
        ...(userMcp.length > 0 ? { userMcp } : {}),
        spark,
        ...(options.clock ? { clock: options.clock } : {}),
        sparkScope: {
          codeMode: spark.codeMode,
          workspaceId: input.workspaceId,
          conversationId: input.identity.threadId,
          runId: lease.runId,
          ...assistantScope(input),
          ...(input.provider === 'acp' ? { customAgent: true } : {}),
          ...(input.testRun ? { testRun: true } : {}),
          ...(input.reviewRun ? { reviewRun: true } : {}),
          ...(input.unattended ? { unattended: true } : {}),
          observations,
          publish,
          commands: commandScope,
          actions: {
            append: appendCard,
            waiters: deps.approvalWaiters ?? new ApprovalWaiters(),
            signal: control.signal,
            timeoutMs: deps.approvalTimeoutMs ?? APPROVAL_TIMEOUT_MS,
            pollMs: deps.approvalPollMs ?? APPROVAL_POLL_MS,
            onTimeout: () => control.stop('approval_timeout'),
            audit,
            replySoFar,
            settledReply: () => outputQuiet.settled().then(replySoFar),
          },
        },
      }),
    )) {
      if (control.signal.aborted) {
        live.observe(output);
        if (output.kind === 'tokens' || output.kind === 'request_usage') {
          await store.recordReport(reported, output);
        }
        if (output.kind === 'usage') await recordSpend(output);
        if (output.kind === 'compacted') await session?.compacted();
        if (keptAfterCancel(output)) {
          await events.observe(output);
          await commands.observe(output);
        }
        continue;
      }
      options.onOutput?.(output);
      await words.before(output);
      await events.observe(output);
      if (isReport(output)) await store.recordReport(reported, output);
      if (output.kind === 'plan_limits' && !input.parentRunId)
        await store
          .prepareBookmark(lease, input.workspaceId, input.provider)
          .catch((error: unknown) => console.error('Usage checkpoint failed', error));
      if (output.kind === 'usage') await recordSpend(output);
      live.observe(output);
      await sessionTitle.see(output);
      await tasks.observe(output);
      await observeSession({ audit, input, session }, output);
      await recordPlanOutput(plans, output, input.projectRoots, secretValues);
      if (output.kind === 'session_settings') {
        for (const settled of await store.recordSessionSettings(lease.runId, output)) {
          await words.append(runEvents.approvalDecided(settled)).catch(() => undefined);
        }
      }
      if (output.kind === 'rail_flag') await rails?.record(output.flag);
      if (output.kind === 'artifact_link') {
        const shown = await store.artifactActivity(input.identity.threadId, output);
        if (shown) await append(shown);
      }
      if (output.kind === 'secret_read') {
        for (const label of output.paths) observations.record({ source: 'secret_file', label });
      }
      if (output.kind === 'web_read') {
        for (const label of output.labels) observations.record({ source: 'web_page', label });
      }
      if (output.kind === 'text_delta') await words.write(output);
      if (parking.observe(output)) await reply.flush();
      await commands.observe(output);
    }
    await events.close();
    await commands.close();
    await rails?.finish();
    await reply.flush();
    const ending = await reply.endTitle();
    if (ending) {
      const proposed = input.askTitle ? (sessionTitle.latest() ?? ending.title) : null;
      if (proposed) await store.recordSuggestedTitle(lease.runId, proposed);
    }

    if (control.reason() === 'approval_timeout') throw new ProviderError(APPROVAL_TIMEOUT_MESSAGE);
    await settleAudit();
    if (control.reason() === 'lease_lost') return result('lease_lost');
    const { text } = reply.result();
    await tasks.replied(text);
    const codexPlan = proposedPlan(text);
    if (codexPlan) await plans.propose(codexPlan, 'codex');
    if (control.reason() === 'quit') return await ended(result('cancelled', STOPPED_BY_QUIT));
    return await ended(result(control.signal.aborted ? 'cancelled' : 'succeeded'));
  } catch (error) {
    if (error instanceof LeaseLostError || control.reason() === 'lease_lost') {
      audit.discard();
      return result('lease_lost');
    }
    await reply
      .flush()
      .catch((failure: unknown) => console.error('Could not save the end of the reply', failure));
    await events.close().catch(() => undefined);
    await commands.close().catch(() => undefined);
    await settleAudit();
    const reason = control.reason();
    if (reason === 'cancelled') return ended(result('cancelled'));
    if (reason === 'quit') return ended(result('cancelled', STOPPED_BY_QUIT));
    const worked = reply.result().messageId !== null || audit.toolCallCount() > 0;
    const target = { ...input, runId: lease.runId };
    const failed = await failedTurn(store, target, { error, reason, worked });
    if (failed.quota)
      await store
        .markExhausted(lease)
        .catch((err: unknown) => console.error('Usage checkpoint failed', err));
    return ended({ ...result('failed'), ...failed });
  } finally {
    parking.release();
    await watcher.dispose();
    modeWatch?.dispose();
    taskBridge.dispose();
    await inbox
      ?.dispose(control.reason() === 'cancelled')
      .catch((error: unknown) => console.error('Could not close the message inbox', error));
    audit.discard();
  }
}
