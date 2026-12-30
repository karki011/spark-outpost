import { useTerminalStart } from '../terminal/use-terminal-start.ts';
import { useState } from 'react';
import { isDraft, useApi } from '../api/client.ts';
import { UNTITLED_CONVERSATION, type ConversationDetail } from '@spark-outpost/contracts';
import { sessionView } from './session-view.ts';
import { SessionTypeChip } from '../terminal/SessionTypeChip.tsx';
import type { SessionChoice } from '../terminal/SessionTypePicker.tsx';

export function useSessionDraft() {
  const [sessionChoice, setSessionChoice] = useState<SessionChoice>({
    sessionType: 'chat',
    terminalProvider: 'claude',
  });
  const launch = useTerminalStart();
  return { sessionChoice, setSessionChoice, launch };
}

export function useSessionChoice(
  draft: ReturnType<typeof useSessionDraft>,
  conversationId: string,
  data: ConversationDetail | undefined,
  remote: boolean,
  refresh: () => Promise<unknown>,
) {
  const { sessionChoice, setSessionChoice, launch } = draft;
  const api = useApi();
  const view = sessionView(data, launch.busy);
  const terminalSession = view === 'terminal';
  const assistantChat = data?.conversation.assistant === true;
  const newSession = view === 'draft' || (!data && isDraft(conversationId));
  const chooseSession = (choice: SessionChoice) => {
    setSessionChoice(choice);
    if (choice.sessionType === 'chat' && data?.conversation.sessionType === 'terminal')
      void api.resetSessionDraft(conversationId).then(refresh, () => null);
  };
  const terminalDraft = newSession && sessionChoice.sessionType === 'terminal' && !remote;
  const sessionPicker = newSession ? (
    <SessionTypeChip value={sessionChoice} onChange={chooseSession} disabled={launch.busy} />
  ) : null;
  return {
    welcome:
      newSession &&
      !terminalDraft &&
      !assistantChat &&
      !data?.conversation.parent &&
      !data?.conversation.teammate &&
      (!data || data.conversation.title === UNTITLED_CONVERSATION),
    terminalSession,
    assistantChat,
    newSession,
    terminalDraft,
    sessionPicker,
    sessionChoice,
    chooseSession,
  };
}
