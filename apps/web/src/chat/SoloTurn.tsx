import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  isTerminalRunStatus,
  STOPPED_BY_QUIT,
  type Approval,
  type ConversationDetail,
  type Message,
  type Project,
  type Run,
} from '@spark-outpost/contracts';
import { createSetupApi, setupKey } from '../api/setup.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { CacheRebuildNote } from '../usage/CacheRebuildNote.tsx';
import { RunUsageMeta } from '../usage/RunUsageMeta.tsx';
import { waitLabel } from './wait-label.ts';
import { ApprovalCard } from './approvals/ApprovalCard.tsx';
import { turnApprovals } from './approvals/turn-approvals.ts';
import { decidedFirst, hasPending } from './approvals/approval-events.ts';
import { BrowserCheckMeta } from '../browser/BrowserCheckMeta.tsx';
import { turnShots } from '../browser/browser-check.ts';
import { askedBeforeTimeout, isLatestTurn } from './approvals/timed-out.ts';
import { askedQuestions, ReplyText } from './options/ReplyOptions.tsx';
import { turnReplyOptions } from './options/reply-options.ts';
import { taskForRuns } from './changes/FilesChanged.tsx';
import { ChatFiles } from './files/ChatFiles.tsx';
import { ArtifactCards } from './artifacts/ArtifactCards.tsx';
import { CheckpointCard } from './checkpoints/CheckpointCard.tsx';
import { turnAgentTerminals } from './commands/agent-terminal-model.ts';
import { cardsLeft } from './commands/command-answers.ts';
import { useCommandAnswers } from './commands/use-command-answers.ts';
import { askedCalls } from './rows/asked-steps.ts';
import { AgentTerminalsRunning } from './commands/AgentTerminalRow.tsx';
import { runCommands, shownCommands } from './commands/command-model.ts';
import { useChatAgentTerminals } from './commands/use-agent-terminals.ts';
import { isCheckpoint } from './checkpoints/checkpoint-model.ts';
import { turnCheckpoints } from './checkpoints/turn-checkpoints.ts';
import { MessageActions } from './message-actions/MessageActions.tsx';
import { keepCardHost } from './outcomes/feedback-host.ts';
import { AgreedReplyLine } from './plans/AgreedReplyLine.tsx';
import { PlanningLine } from './plans/PlanningLine.tsx';
import { PlanSavedLine } from './plans/PlanSavedLine.tsx';
import { TurnFeedback } from './outcomes/TurnFeedback.tsx';
import { useFeedbackTurn } from './outcomes/use-feedback-turn.ts';
import { turnRunIds } from './turn-props.ts';
import { PublishResult } from './publish/PublishResult.tsx';
import { copiedReply, splitAtPublish, turnReplies } from './publish/turn-replies.ts';
import { shownSteps, streamLeads, viewSteps } from './run-projection.ts';
import { ErrorLine, ModelSwitchNote } from './ModelSwitchNote.tsx';
import { retryableMessage } from './retry-turn.ts';
import { providerName, runAgentName } from './provider-name.ts';
import { UsageHandoff } from './UsageHandoff.tsx';
import { LimitSwitch } from './LimitSwitch.tsx';
import { awaitsReply } from './prompt-wait.ts';
import { useLiveReport, useOutputAt } from './status/status-context.ts';
import { TurnActivity } from './turn/TurnActivity.tsx';
import { shownTasks } from './background/task-view.ts';
import { useWorkflowCardFocus } from './workflow-card/card-focus.ts';
import { isWorkflowTurn } from './workflow-card/workflow-card-model.ts';
import { leadStep } from './turn/live-label.ts';
import { workingSparks } from '../crew/conversation-crew.ts';
import { useLineStops } from './turn/use-line-stops.ts';
import { useReportLeadStep } from '../crew/lead-steps.ts';
import { TurnCardView } from './turn/TurnCardView.tsx';
import { turnCards, type TurnCard } from './turn/turn-cards.ts';
import { SubagentsLine } from './subagents/SubagentsLine.tsx';
import { useShowAgents } from './subagents/agent-board.ts';
import { shownSubagents } from './subagents/subagent-view.ts';
import { metaLine, runSeconds, soloChild } from './turns.ts';
import { capitalized, hideSecrets, uncapitalized } from './status/status-text.ts';
import { modelOf } from '../crew/chat-agent.ts';
import { useEndedRunRefresh } from './ended-run-refresh.ts';
import { useRunStream } from './use-run-stream.ts';
import { currentTodo, shownTodo, turnTodo } from '../todo/todo-model.ts';
import { TurnTodo } from '../todo/TurnTodo.tsx';
import { TurnRows } from './rows/TurnRows.tsx';
import { turnRowParts } from './rows/turn-rows.ts';
import { canFold } from './rows/turn-fold.ts';
import { useTurnChanges } from './rows/use-turn-changes.ts';
import { AgentMark, TurnMeta, agentChanged } from './turn/TurnParts.tsx';
import { TurnChangesLine } from './turn/TurnChangesLine.tsx';
import { turnMood } from './turn/turn-mood.ts';
import { SteerGroup } from './steer/SteeredMessage.tsx';
import {
  askMarks,
  seenAfter,
  steerMarks,
  steersReadByNone,
  turnSteers,
} from './steer/steer-model.ts';
import { SteeredAskLines } from './threads/AskLines.tsx';
import { steeredAsks } from './threads/ask-lines.ts';

interface SoloTurnProps {
  run: Run;
  detail: ConversationDetail;
  assistantMessage: Message | null;
  laterMessages: readonly Message[];
  previous?: Run | null;
  repo: Project | null;
  steersPlacedIn?: readonly string[];
  onOpenChat?: ((conversationId: string) => void) | undefined;
}

const NO_RUNS: readonly string[] = [];
const NO_OPTIONS: readonly string[] = [];

function useCollapseFinishedTurns(): boolean {
  const setupApi = usePlaceApi(createSetupApi);
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get });
  return setup.data?.profile.collapseFinishedTurns ?? true;
}

export function SoloTurn({
  run,
  detail,
  assistantMessage,
  laterMessages,
  previous = null,
  repo,
  steersPlacedIn = NO_RUNS,
  onOpenChat,
}: SoloTurnProps) {
  const { member, child } = soloChild(run, detail);
  const provider = member?.provider ?? run.provider;
  const agentName = member ? providerName(provider) : runAgentName(run);
  const finished = isTerminalRunStatus(run.status);
  const streamRunId = member?.runId ?? run.id;
  const stream = useRunStream(streamRunId, detail.conversation.id, !finished);
  const leads = streamLeads(stream, finished);
  const active = stream.status === 'connecting' || stream.status === 'running';
  const working = !finished && active;
  const ended = !finished && !active && streamRunId === run.id;
  useEndedRunRefresh(detail.conversation.id, ended);
  const approvals = turnApprovals(run, detail, stream, member?.runId ?? null);
  const waiting = working && hasPending(approvals);
  const cards = decidedFirst(approvals);
  const conversationId = detail.conversation.id;
  const approvalCard = (approval: Approval) =>
    isCheckpoint(approval) ? (
      <CheckpointCard key={approval.id} approval={approval} />
    ) : (
      <ApprovalCard
        key={approval.id}
        approval={approval}
        provider={provider}
        agent={agentName}
        repo={repo}
      />
    );
  const subagents = shownSubagents(stream.subagents.rows, detail.subagents?.[run.id], leads);
  const tasks = shownTasks(stream.backgroundTasks, detail.backgroundTasks?.[run.id], leads);
  useShowAgents(run.id, run.createdAt, subagents, working, modelOf(run));
  const waitingOn = working && !waiting ? stream.subagents.waitingOn : 0;
  const waitingText =
    waitingOn > 0 ? waitLabel(waitingOn, stream.subagents.background).toLowerCase() : null;

  const persistedSteps = detail.activity[run.id]?.length
    ? detail.activity[run.id]!
    : (detail.activity[member?.runId ?? ''] ?? []);
  const steps = shownSteps(stream, persistedSteps, leads);
  const todo = shownTodo(stream.todo, child?.todo ?? run.todo);
  const doingTodo = working && !waitingText ? currentTodo(todo) : null;
  const stepsRunId = !leads && detail.activity[run.id]?.length ? run.id : streamRunId;
  const persistedText =
    assistantMessage?.content ??
    detail.messages.find((message) => message.role === 'assistant' && message.runId === child?.id)
      ?.content;
  const replies = turnReplies(stream, { reply: persistedText, later: laterMessages }, leads);
  const { text } = replies;
  const replyClosedAt = laterMessages.length > 0 ? (assistantMessage?.createdAt ?? null) : null;
  const terminals = turnAgentTerminals(
    useChatAgentTerminals(detail.conversation.id).data,
    stream.terminals,
    [run.id, member?.runId],
    streamRunId,
  );
  const commands = splitAtPublish(
    shownCommands(
      runCommands(detail.commands, [run.id, member?.runId]),
      stream.commands,
      streamRunId,
    ),
    {
      streamed: stream.commands,
      streamedBeforePublish: stream.replyEnd?.commands ?? null,
      replyClosedAt,
    },
  );
  const terminalParts = splitAtPublish(terminals, {
    streamed: stream.terminals,
    streamedBeforePublish: stream.replyEnd?.terminals ?? null,
    replyClosedAt,
  });
  const publishing = replies.publishText !== '' || commands.publish.length > 0;
  const seenAt = useOutputAt(run.id);
  const lead = leadStep({
    subagents,
    commands: [...commands.reply, ...commands.publish],
    steps,
    publishing: stream.replyEnd || publishing ? { since: stream.replyEnd?.at ?? null } : null,
    sparks: workingSparks(detail.orchestrations?.[run.id]),
    outputAt: stream.lastAt ?? seenAt,
    writing: stream.writing,
    repeating: stream.repeating,
    prompt: stream.prompt,
    starting: awaitsReply(stream, {
      steps: steps.length,
      text,
      todo: (child?.todo ?? run.todo) != null,
    }),
  });
  const stops = useLineStops(detail, run);
  const cardFocus = useWorkflowCardFocus();
  const viewSparks =
    cardFocus && !cardFocus.dismissed.has(run.id) && isWorkflowTurn(detail, run)
      ? () => cardFocus.setOpenTurn(run.id)
      : undefined;
  const label = waitingText ? capitalized(waitingText) : hideSecrets(lead.label);
  useReportLeadStep(run.id, working && !waiting ? { ...lead, label } : null);
  const unstarted = steps.length === 0 && text === '';
  const before = lead.before ? uncapitalized(label) : null;
  useLiveReport(
    {
      id: run.id,
      name: agentName,
      provider,
      kind: 'agent',
      ...(waitingText ? { doing: waitingText } : before ? { doing: before } : {}),
      ...(doingTodo ? { todo: doingTodo } : {}),
      ended,
    },
    working,
    waitingText ? [] : steps,
    lead.since,
    stream.lastSeq,
  );
  const interrupted = run.status === 'outcome_unknown';
  const shown = child?.modelSwitch || child?.errorDetails ? child : run;
  const error = finished
    ? interrupted || run.status === 'cancelled'
      ? null
      : run.error
    : stream.error;
  const retryTurn = finished ? retryableMessage(detail, run) : null;
  const checkpoints = finished ? turnCheckpoints(run.id, detail) : [];
  const revertible = finished
    ? [run, child].find(
        (candidate): candidate is Run => candidate?.mode === 'do' && candidate.snapshot !== null,
      )
    : undefined;
  const host = finished ? keepCardHost(checkpoints, Boolean(revertible?.revertedAt)) : null;
  const kept = checkpoints.find((approval) => approval.id === host?.approvalId) ?? null;
  const variant = host?.variant ?? 'turn';
  const feedbackTurn = useFeedbackTurn(detail.conversation.id, turnRunIds(detail, run.id));

  const turnRuns = [run, child].filter((candidate): candidate is Run => Boolean(candidate));
  const changeRunIds = turnRuns.map((candidate) => candidate.id);
  const changeTask = turnRuns.some((candidate) => candidate.mode === 'do')
    ? taskForRuns(detail.tasks, changeRunIds)
    : null;
  const changes = useTurnChanges(changeTask?.id ?? null, changeRunIds);
  const todoEntries = turnTodo(detail.runs, run.id, todo);
  const answers = useCommandAnswers(approvals);
  const commandCalls = new Set(
    [...commands.reply, ...commands.publish].flatMap((command) =>
      command.toolCallId ? [command.toolCallId] : [],
    ),
  );
  const steers = steersReadByNone(turnSteers(detail, run.id), steersPlacedIn);
  const asks = detail.asks ?? [];
  const steered = onOpenChat ? steeredAsks(asks, conversationId, turnRunIds(detail, run.id)) : [];
  const rowInput = {
    text,
    steps: viewSteps(steps),
    liveLabel:
      working && !waiting && !waitingText && !stream.subagents.background && !lead.repeatsRow
        ? label
        : undefined,
    commands: commands.reply,
    shots: turnShots(detail, run.id),
    terminals: terminalParts.reply,
    steers: steerMarks(steers),
    asks: askMarks(steered),
    asked: askedCalls([...approvals, ...checkpoints]),
    todo: todoEntries.length > 0,
  };
  const collapse = useCollapseFinishedTurns();
  const [foldOpen, setFoldOpen] = useState(false);
  const plainParts = finished && collapse ? turnRowParts(rowInput) : null;
  const foldable = plainParts !== null && canFold(plainParts);
  const decided =
    foldable && !foldOpen ? cards.decided : cardsLeft(cards.decided, answers, commandCalls);
  const timeline = turnCards({
    approvals: [
      ...decided,
      ...checkpoints.filter((approval) => approval !== kept && approval.status !== 'pending'),
    ],
    flags: (detail.railFlags ?? []).filter((flag) => flag.turnRunId === run.id),
    approvalAt: stream.approvalAt,
    publishFrom: stream.replyEnd?.at ?? (replyClosedAt ? Date.parse(replyClosedAt) : null),
  });
  const parts =
    plainParts && timeline.marks.length === 0
      ? plainParts
      : turnRowParts({ ...rowInput, cards: timeline.marks });
  const cardView = (card: TurnCard) => (
    <TurnCardView
      key={card.id}
      card={card}
      provider={provider}
      repo={repo}
      conversationId={conversationId}
    />
  );
  const cardsAt = (ids: readonly string[]) =>
    ids.flatMap((id) => {
      const card = timeline.byId.get(id);
      return card ? [cardView(card)] : [];
    });
  const steersAt = (ids: readonly string[], index: number) => (
    <SteerGroup
      messages={steers.filter((message) => ids.includes(message.id))}
      detail={detail}
      run={run}
      crew={false}
      seen={seenAfter(parts, index, !unstarted || cards.pending.length > 0)}
    />
  );
  const mood = turnMood({
    run,
    live: stream.status,
    waiting,
    waitingText,
    before,
  });
  const fold = foldable
    ? { open: foldOpen, seconds: runSeconds(run), onToggle: () => setFoldOpen(!foldOpen) }
    : null;
  const options = turnReplyOptions(text, {
    streaming: leads && active,
    succeeded: run.status === 'succeeded',
    latest: isLatestTurn(detail, run.id),
    asked:
      cards.pending.length > 0 ||
      askedQuestions([
        ...checkpoints,
        ...detail.approvals.filter((approval) => changeRunIds.includes(approval.runId)),
      ]),
  });
  const usageRun = child?.usage ? child : run;
  const meta = metaLine(run, modelOf(usageRun) ?? modelOf(run));

  return (
    <div className="msg ai solo" data-state={finished ? run.status : 'working'}>
      <p className="sr-only">
        {agentName} <span className="mood">{mood}</span>
      </p>
      {agentChanged(run, previous) && (
        <AgentMark provider={provider} name={agentName} model={modelOf(run)} />
      )}
      <PlanningLine detail={detail} runId={run.id} />
      <PlanSavedLine detail={detail} runId={run.id} />
      <TurnRows
        parts={parts}
        context={{
          runId: stepsRunId,
          working,
          stopped: finished && run.status === 'cancelled',
          waiting,
          changes,
          todo: <TurnTodo entries={todoEntries} live={working} />,
          answers,
        }}
        steers={steersAt}
        cards={cardsAt}
        asks={(ids) =>
          onOpenChat && (
            <SteeredAskLines
              steered={ids.flatMap((id) => steered.filter((ask) => ask.id === id))}
              asks={asks}
              onOpenChat={onOpenChat}
            />
          )
        }
        fold={fold}
      >
        {(part, last, lastText) => (
          <ReplyText
            text={part}
            streaming={last && leads && active && !publishing}
            options={lastText ? options : NO_OPTIONS}
            runId={run.id}
            conversationId={conversationId}
          />
        )}
      </TurnRows>
      <ChatFiles files={(detail.chatFiles ?? []).filter((file) => file.runId === run.id)} />
      <ArtifactCards chatId={detail.conversation.id} runId={run.id} pages={detail.artifactPages} />
      {finished && (
        <TurnChangesLine
          kept={kept}
          host={host}
          changes={changes}
          revertible={revertible ?? null}
          runIds={changeRunIds}
          taskId={changeTask?.id ?? null}
          conversationId={detail.conversation.id}
        />
      )}
      <PublishResult
        text={replies.publishText}
        commands={commands.publish}
        terminals={terminalParts.publish}
        waiting={waiting}
        streaming={leads && active}
        answers={answers}
      />
      {timeline.publish.map(cardView)}
      {cards.pending.map(approvalCard)}
      {checkpoints
        .filter((approval) => approval !== kept && approval.status === 'pending')
        .map((approval) => (
          <CheckpointCard key={approval.id} approval={approval} />
        ))}
      <AgreedReplyLine detail={detail} message={assistantMessage} finished={finished} />
      {finished && <AgentTerminalsRunning terminals={terminals} />}
      {run.status === 'cancelled' && (
        <p className="ai-note">
          {run.error === STOPPED_BY_QUIT ? STOPPED_BY_QUIT : 'Stopped before finishing.'}
        </p>
      )}
      <ModelSwitchNote change={finished ? shown.modelSwitch : stream.modelSwitch} />
      <ErrorLine
        error={error}
        details={finished ? shown.errorDetails : null}
        change={finished ? shown.modelSwitch : null}
        waited={{
          asked: askedBeforeTimeout(
            detail.approvals.filter((approval) => changeRunIds.includes(approval.runId)),
          ),
          retryIn: isLatestTurn(detail, run.id) ? detail.conversation.id : null,
        }}
        retry={retryTurn ? { conversationId, content: retryTurn } : null}
      />
      {isLatestTurn(detail, run.id) && <UsageHandoff run={run} chat={conversationId} />}
      {finished && run.status === 'failed' && isLatestTurn(detail, run.id) && (
        <LimitSwitch
          compact
          conversationId={conversationId}
          provider={provider}
          chatProvider={detail.settings.provider}
          chatModel={detail.settings.model}
          error={error}
          details={shown.errorDetails ?? null}
          retryContent={retryTurn}
        />
      )}
      <TurnActivity
        run={run}
        subagents={subagents}
        tasks={tasks}
        working={working}
        waiting={waiting}
        background={waitingOn > 0 ? stream.subagents.background : null}
        lead={{ ...lead, label }}
        onViewSparks={viewSparks}
        stops={stops}
      />
      {finished && (
        <TurnMeta>
          {text && (
            <MessageActions
              text={copiedReply(replies)}
              createdAt={assistantMessage?.createdAt ?? run.finishedAt ?? run.createdAt}
              copyLabel="Copy reply"
              side="assistant"
            />
          )}
          {subagents.length > 0 && (
            <SubagentsLine runId={run.id} rows={subagents} leadModel={modelOf(run)} />
          )}
          {feedbackTurn && <TurnFeedback key={variant} runId={run.id} variant={variant} />}
          {meta && <span className="turn-meta-line">{meta}</span>}
          <RunUsageMeta run={usageRun} />
          <CacheRebuildNote rebuild={detail.promptCache?.rebuilds[run.id]} />
          <BrowserCheckMeta
            detail={detail}
            run={run}
            taskId={changeTask?.id ?? null}
            runIds={changeRunIds}
          />
        </TurnMeta>
      )}
    </div>
  );
}
