import { UNTITLED_CONVERSATION } from '@spark-outpost/contracts';
import { createContext, useContext, useState, type ReactNode } from 'react';

export interface ChatPane {
  split: boolean;
  focused: boolean;
  idSuffix: string;
  name: string | null;
  landmark: 'main' | 'section';
  closer: ReactNode;
  intro?: string;
  crewChat?: boolean;
  docked?: boolean;
}

export const SINGLE_PANE: ChatPane = {
  split: false,
  focused: true,
  idSuffix: '',
  name: null,
  landmark: 'main',
  closer: null,
};

export const ChatPaneContext = createContext<ChatPane>(SINGLE_PANE);

export function useChatPane(): ChatPane {
  return useContext(ChatPaneContext);
}

export function usePaneFocused(): boolean {
  return useContext(ChatPaneContext).focused;
}

export function useInSplit(): boolean {
  return useContext(ChatPaneContext).split;
}

export function usePaneId(base: string): string {
  return base + useContext(ChatPaneContext).idSuffix;
}

export function paneLabel(pane: ChatPane, title: string): string | undefined {
  if (pane.name === null) return undefined;
  const chat = title.trim() || UNTITLED_CONVERSATION;
  return pane.focused ? `${pane.name}: ${chat}, focused` : `${pane.name}: ${chat}`;
}

const LANDMARK_ROLES = { main: 'main', section: 'region' } as const;

export function usePaneLandmark(title: string) {
  const pane = useContext(ChatPaneContext);
  const [Landmark] = useState(pane.landmark);
  const role = pane.landmark === Landmark ? undefined : LANDMARK_ROLES[pane.landmark];
  return { Landmark, landmarkProps: { role, 'aria-label': paneLabel(pane, title) } };
}

export function chatHeading(title: string, terminal: boolean): string {
  const trimmed = title.trim();
  if (trimmed !== '' && trimmed !== UNTITLED_CONVERSATION) return title;
  if (terminal) return 'New Terminal session';
  return UNTITLED_CONVERSATION;
}
