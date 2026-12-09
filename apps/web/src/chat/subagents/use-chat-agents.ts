import { useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import type { WorkTab } from '../../tasks/work-tabs.ts';
import { createAgentBoard, type AgentBoard } from './agent-board.ts';

interface OpensWork {
  setView(view: 'work'): void;
}

export interface ChatAgents {
  board: AgentBoard;
  has: boolean;
  open(
    panel: OpensWork,
    setTab: Dispatch<SetStateAction<WorkTab>>,
    runId: string,
    workerId?: string,
  ): void;
}

function tabShowingAgents(tab: WorkTab): WorkTab {
  return tab === 'plan' ? 'links' : tab;
}

export function useChatAgents(): ChatAgents {
  const [board] = useState(createAgentBoard);
  const shown = useSyncExternalStore(board.subscribe, board.shown);
  return {
    board,
    has: (shown?.rows.length ?? 0) > 0,
    open(panel, setTab, runId, workerId) {
      setTab(tabShowingAgents);
      panel.setView('work');
      board.open(runId, workerId);
    },
  };
}
