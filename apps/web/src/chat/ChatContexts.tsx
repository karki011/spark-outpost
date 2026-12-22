import { useCallback, useMemo, type ReactNode } from 'react';
import type { ConversationDetail, PlanOnCard, TaskOverview } from '@spark-outpost/contracts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import type { WorkTab } from '../tasks/work-tabs.ts';
import { showPlan } from '../tasks/plan-shown.ts';
import { ViewChangesContext, type ViewChanges } from '../tasks/view-changes.ts';
import { PlanCardsContext } from './plans/CardPlan.tsx';
import { planTabShows } from './plans/plan-card.ts';
import { turnsRevisedByMessage } from './plans/kept-planning.ts';
import { NO_PLAN_REVIEW, PlanReviewContext } from './plans/plan-review.ts';
import { OpenPlanContext } from './plans/PlanSavedLine.tsx';
import { StatusContext } from './status/status-context.ts';
import type { StatusStore } from './status/status-store.ts';
import { AgentBoardContext, type AgentBoard } from './subagents/agent-board.ts';
import { AgentDockProvider } from './subagents/BackgroundAgents.tsx';
import { activeRun } from './turns.ts';
import { OpenAgentsContext } from './subagents/SubagentsLine.tsx';
import { OpenThreadsContext } from './threads/threads-tab-context.ts';
import { useWorkflowCardState, WorkflowCardFocusContext } from './workflow-card/card-focus.ts';

const NO_PLAN_CARDS: readonly PlanOnCard[] = [];

interface ChatContextsProps {
  viewChanges: ViewChanges | null;
  openTab: (tab: WorkTab) => void;
  panelTaken: boolean;
  task: TaskOverview | null;
  detail: ConversationDetail | undefined;
  status: StatusStore;
  board: AgentBoard;
  openAgents: ((runId: string, workerId?: string) => void) | null;
  conversationId: string;
  children: ReactNode;
}

export function ChatContexts({
  viewChanges,
  openTab,
  panelTaken,
  task,
  detail,
  status,
  board,
  openAgents,
  conversationId,
  children,
}: ChatContextsProps) {
  const workflowCard = useWorkflowCardState(conversationId);
  const openPlan = useCallback(
    (documentId?: string, body?: string) => {
      showPlan(conversationId, documentId ?? null, body ?? null);
      openTab('plan');
    },
    [openTab, conversationId],
  );
  const { remote } = useRemoteClient();
  const planPhase = detail?.conversation.planPhase ?? null;
  const approvals = detail?.approvals;
  const planCards = detail?.plans?.onCards;
  const canOpenPlan = planTabShows(task, planPhase);
  const turnId = detail?.conversation.latestRun?.id;
  const turnStartedAt = detail?.runs.find((run) => run.id === turnId)?.createdAt ?? null;
  const runs = detail?.runs;
  const revisedTurns = useMemo(() => turnsRevisedByMessage(runs ?? []), [runs]);
  const review = useMemo(
    () => ({
      phase: planPhase,
      approvals: approvals ?? NO_PLAN_REVIEW.approvals,
      remote,
      panelTaken,
      turnStartedAt,
      revisedTurns,
    }),
    [planPhase, approvals, remote, panelTaken, turnStartedAt, revisedTurns],
  );
  const openThreads = useCallback(() => openTab('threads'), [openTab]);
  return (
    <ViewChangesContext value={viewChanges}>
      <OpenPlanContext value={canOpenPlan ? openPlan : null}>
        <OpenThreadsContext value={openThreads}>
          <StatusContext value={status}>
            <AgentBoardContext value={board}>
              <OpenAgentsContext value={openAgents}>
                <AgentDockProvider runId={activeRun(detail)?.id}>
                  <WorkflowCardFocusContext value={workflowCard}>
                    <PlanCardsContext value={planCards ?? NO_PLAN_CARDS}>
                      <PlanReviewContext value={review}>{children}</PlanReviewContext>
                    </PlanCardsContext>
                  </WorkflowCardFocusContext>
                </AgentDockProvider>
              </OpenAgentsContext>
            </AgentBoardContext>
          </StatusContext>
        </OpenThreadsContext>
      </OpenPlanContext>
    </ViewChangesContext>
  );
}
