import { AboutMeNote, storedAboutMeNote } from './about-me/AboutMeNote.tsx';
import { MemoryNoteLines } from './memory/MemoryNoteLines.tsx';
import { notesOfRuns } from './memory/memory-notes.ts';
import { memo } from 'react';
import type { ConversationDetail, Message, Project, Run } from '@spark-outpost/contracts';
import { isCrewTurn, isSparkLed } from '../crew/conversation-crew.ts';
import { MessageAttachments } from './attachments/MessageAttachments.tsx';
import { CompactionDivider, ContinuedDivider } from './compaction/CompactionDivider.tsx';
import { compactionsByRun } from './compaction/compaction-text.ts';
import { CrewTurn } from './crew/CrewTurn.tsx';
import { SparkJobs, jobMembers, mainAgentRan, pickedMembers } from './crew/SparkJobs.tsx';
import { SparkTag } from '../teammates/SparkCrewFace.tsx';
import { LinkCards } from './link-cards/LinkCards.tsx';
import { MessageActions } from './message-actions/MessageActions.tsx';
import { QuotedText } from './quotes/QuotedText.tsx';
import { turnAnchor } from './outline/outline-model.ts';
import { SoloTurn } from './SoloTurn.tsx';
import { TurnSteers } from './steer/SteeredMessage.tsx';
import { sameTurnDetail, turnRunIds } from './turn-props.ts';
import { OpenedPullRequests } from './pull-request/OpenedPullRequests.tsx';
import { PushNotices } from './pull-request/PushNotices.tsx';
import { AutomatedTurn, SentBySpark } from './automated/AutomatedTurn.tsx';
import { isAutomatedTurn } from './automated/automated-model.ts';
import { InterruptedCard } from './interruption/InterruptedCard.tsx';
import { InterruptedNote } from './interruption/InterruptedNote.tsx';
import { isWorkflowTurn } from './workflow-card/workflow-card-model.ts';
import { WorkflowLine } from './workflow-card/WorkflowLine.tsx';
import { AskLines } from './threads/AskLines.tsx';
import { CampMoveLines } from './camp-move/CampMoveLines.tsx';
import { ChatTurnStart } from './threads/ChatTurnStart.tsx';
import { StartedLines } from './threads/StartedLine.tsx';

interface TurnBodyProps {
  run: Run;
  userMessage: Message | null;
  assistantMessage: Message | null;
  laterMessages: readonly Message[];
  previous: Run | null;
  detail: ConversationDetail;
  repo: Project | null;
  onOpenChat: (conversationId: string) => void;
}

interface TurnSectionProps extends TurnBodyProps {
  deferred?: boolean;
}

function sameMessages(before: readonly Message[], after: readonly Message[]): boolean {
  return (
    before.length === after.length && before.every((message, index) => message === after[index])
  );
}

function sameSection(before: TurnSectionProps, after: TurnSectionProps): boolean {
  return (
    before.deferred === after.deferred &&
    before.run === after.run &&
    before.userMessage === after.userMessage &&
    before.assistantMessage === after.assistantMessage &&
    sameMessages(before.laterMessages, after.laterMessages) &&
    before.previous === after.previous &&
    before.repo === after.repo &&
    before.onOpenChat === after.onOpenChat &&
    sameTurnDetail(before.detail, after.detail, after.run)
  );
}

function TurnBody({
  run,
  userMessage,
  assistantMessage,
  laterMessages,
  previous,
  detail,
  repo,
  onOpenChat,
}: TurnBodyProps) {
  const orchestration = detail.orchestrations?.[run.id] ?? null;
  const sparkLed = isSparkLed(orchestration) ? orchestration : null;
  const crew = !sparkLed && isCrewTurn(orchestration) ? orchestration : null;
  const handedTo = jobMembers(orchestration);
  const compactions = compactionsByRun(detail.compactions).get(run.id) ?? [];
  const automated = isAutomatedTurn(run);
  const workflow = isWorkflowTurn(detail, run);
  const jobsShown = sparkLed !== null && (!workflow || handedTo.length > 0);
  const steersPlacedIn = jobsShown
    ? pickedMembers(sparkLed, workflow ? 'jobs' : 'all').map((member) => member.runId)
    : [];
  const runIds = turnRunIds(detail, run.id);
  const soloHidden = run.workflowLane === true || (sparkLed !== null && !mainAgentRan(sparkLed));
  const work = (
    <>
      {run.agentCycle && <p className="on-its-own">Continued on its own</p>}
      {workflow && (
        <WorkflowLine run={run} detail={detail} orchestration={orchestration} repo={repo} />
      )}
      {sparkLed && jobsShown && (
        <SparkJobs
          run={run}
          detail={detail}
          orchestration={sparkLed}
          repo={repo}
          pick={workflow ? 'jobs' : 'all'}
          placeSteers
        />
      )}
      {soloHidden ? null : crew ? (
        <CrewTurn run={run} detail={detail} orchestration={crew} repo={repo} />
      ) : (
        <SoloTurn
          run={run}
          detail={detail}
          assistantMessage={assistantMessage}
          laterMessages={laterMessages}
          previous={previous}
          repo={repo}
          steersPlacedIn={steersPlacedIn}
          onOpenChat={onOpenChat}
        />
      )}
      {soloHidden && <TurnSteers detail={detail} run={run} placedIn={steersPlacedIn} />}
      <StartedLines
        parentId={detail.conversation.id}
        starts={detail.threadStarts}
        runIds={runIds}
        onOpenChat={onOpenChat}
      />
      <AboutMeNote note={storedAboutMeNote(detail.aboutMeNotes, runIds)} />
      <MemoryNoteLines
        notes={notesOfRuns(detail.memoryNotes, runIds)}
        conversationId={detail.conversation.id}
      />
      <CampMoveLines moves={detail.campMoves} runIds={runIds} />
      <AskLines
        asks={detail.asks}
        chatId={detail.conversation.id}
        runIds={runIds}
        steeredShown={soloHidden || crew !== null}
        onOpenChat={onOpenChat}
      />
      <OpenedPullRequests conversationId={detail.conversation.id} runIds={runIds} />
      <PushNotices conversationId={detail.conversation.id} runIds={runIds} />
    </>
  );
  return (
    <>
      {compactions.map((compaction) => (
        <CompactionDivider key={compaction.id} compaction={compaction} onOpenChat={onOpenChat} />
      ))}
      {automated ? (
        <AutomatedTurn run={run} detail={detail} message={userMessage?.content ?? ''}>
          {work}
        </AutomatedTurn>
      ) : (
        <>
          {run.workflowStarted && userMessage?.content ? (
            <SentBySpark text={userMessage.content} />
          ) : run.fromChat && userMessage?.content ? (
            <ChatTurnStart
              detail={detail}
              fromChat={run.fromChat}
              sparkNote={run.sparkNote === true}
              message={userMessage}
              onOpenChat={onOpenChat}
            />
          ) : (
            userMessage && (
              <div className="msg me" data-message-id={userMessage.id}>
                <MessageAttachments attachments={userMessage.attachments} />
                {userMessage.content && (
                  <>
                    <div className="bubble">
                      <QuotedText text={userMessage.content} />
                    </div>
                    <LinkCards text={userMessage.content} />
                    <MessageActions
                      text={userMessage.content}
                      createdAt={userMessage.createdAt}
                      copyLabel="Copy message"
                      side="user"
                    />
                  </>
                )}
                {handedTo.length > 0 && (
                  <p className="msg-sparks">
                    Handed to
                    {handedTo.map((member) => (
                      <SparkTag
                        key={member.runId}
                        sparkId={member.spark?.id ?? ''}
                        name={member.name}
                        role={member.spark?.role ?? ''}
                      />
                    ))}
                  </p>
                )}
              </div>
            )
          )}
          {work}
        </>
      )}
      <InterruptedNote run={run} detail={detail} />
      {detail.interruption?.runId === run.id && (
        <InterruptedCard
          interruption={detail.interruption}
          conversationId={detail.conversation.id}
        />
      )}
      {detail.continuedIn
        ?.filter((continuation) => continuation.runId === run.id)
        .map((continuation) => (
          <ContinuedDivider
            key={continuation.conversationId}
            continuation={continuation}
            onOpenChat={onOpenChat}
          />
        ))}
    </>
  );
}

export const TurnSection = memo(function TurnSection({
  deferred = false,
  ...turn
}: TurnSectionProps) {
  return (
    <section
      id={turnAnchor(turn.run.id)}
      data-turn={turn.run.id}
      tabIndex={-1}
      aria-label="Turn"
      aria-busy={deferred || undefined}
      data-deferred={deferred ? '' : undefined}
      data-assistant-message-id={turn.assistantMessage?.id}
    >
      {!deferred && <TurnBody {...turn} />}
    </section>
  );
}, sameSection);
