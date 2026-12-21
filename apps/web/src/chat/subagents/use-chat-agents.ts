import { useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import type { WorkTab } from '../../tasks/work-tabs.ts';
import { createAgentBoard, type AgentBoard } from './agent-board.ts';

interface OpensWork {
  setView(view: 'work'): void;
}

export interface AgentSelection {
  runId: string;
  workerId: string;
  trigger: Element | null;
}

export interface ChatAgents {
  selection: AgentSelection | null;
  close(): void;
  board: AgentBoard;
  has: boolean;
  open(
    panel: OpensWork,
    setTab: Dispatch<SetStateAction<WorkTab>>,
    runId: string,
    workerId?: string,
  ): void;
}

export function useChatAgents(): ChatAgents {
  const [selection, select] = useState<AgentSelection | null>(null);
  const [board] = useState(createAgentBoard);
  const shown = useSyncExternalStore(board.subscribe, board.shown);
  return {
    board,
    selection,
    close: () => select(null),
    has: (shown?.rows.length ?? 0) > 0,
    open(panel, setTab, runId, workerId) {
      if (workerId !== undefined) {
        select({ runId, workerId, trigger: document.activeElement });
        return;
      }
      setTab('crew');
      panel.setView('work');
      board.open(runId, workerId);
    },
  };
}
