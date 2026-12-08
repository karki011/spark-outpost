import { useCallback, type ReactNode } from 'react';
import type { PlanOnCard } from '@spark-outpost/contracts';
import type { WorkTab } from '../tasks/TaskDetails.tsx';
import { showPlan } from '../tasks/plan-shown.ts';
import { ViewChangesContext, type ViewChanges } from '../tasks/view-changes.ts';
import { PlanCardsContext } from './plans/CardPlan.tsx';
import { OpenPlanContext } from './plans/PlanSavedLine.tsx';
import { StatusContext } from './status/status-context.ts';
import type { StatusStore } from './status/status-store.ts';
import { AgentBoardContext, type AgentBoard } from './subagents/agent-board.ts';
import { OpenAgentsContext } from './subagents/SubagentsLine.tsx';
import { OpenSubChatsContext } from './sub-chats/StartedLine.tsx';
import { useWorkflowCardState, WorkflowCardFocusContext } from './workflow-card/card-focus.ts';

const NO_PLAN_CARDS: readonly PlanOnCard[] = [];

interface ChatContextsProps {
  viewChanges: ViewChanges | null;
  openTab: (tab: WorkTab) => void;
  hasPlan: boolean;
  planCards: readonly PlanOnCard[] | undefined;
  status: StatusStore;
  board: AgentBoard;
  openAgents: ((runId: string, workerId?: string) => void) | null;
  conversationId: string;
  children: ReactNode;
}

export function ChatContexts({
  viewChanges,
  openTab,
  hasPlan,
  planCards,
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
  const openSubChats = useCallback(() => openTab('sub-chats'), [openTab]);
  return (
    <ViewChangesContext value={viewChanges}>
      <OpenPlanContext value={hasPlan ? openPlan : null}>
        <OpenSubChatsContext value={openSubChats}>
          <StatusContext value={status}>
            <AgentBoardContext value={board}>
              <OpenAgentsContext value={openAgents}>
                <WorkflowCardFocusContext value={workflowCard}>
                  <PlanCardsContext value={planCards ?? NO_PLAN_CARDS}>{children}</PlanCardsContext>
                </WorkflowCardFocusContext>
              </OpenAgentsContext>
            </AgentBoardContext>
          </StatusContext>
        </OpenSubChatsContext>
      </OpenPlanContext>
    </ViewChangesContext>
  );
}
