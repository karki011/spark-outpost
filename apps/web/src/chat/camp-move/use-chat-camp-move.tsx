import type { Project } from '@spark-outpost/contracts';
import { ToastHost } from '../../conversations/Toast.tsx';
import { useMoveChat, type MoveChat } from '../../conversations/use-move-chat.ts';
import { useNewCampMove } from '../../conversations/use-new-camp-move.ts';
import { useToast } from '../../conversations/use-toast.ts';
import type { PickerAction } from '../../ui/ChoicePicker.tsx';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { useProjects } from '../project/use-chat-repos.ts';
import type { ReactNode } from 'react';

const NO_PROJECTS: readonly Project[] = [];

export interface ChatCampMove {
  projects: readonly Project[];
  move: MoveChat;
  newCampFor: (chat: ConversationSummary) => PickerAction[];
  host: ReactNode;
}

export function useChatCampMove(): ChatCampMove {
  const toaster = useToast();
  const projects = useProjects().data ?? NO_PROJECTS;
  const move = useMoveChat({ toaster, projects });
  const { adder, newCampFor } = useNewCampMove(
    (chat, projectId) => void move(chat, projectId),
    () => undefined,
  );
  const host = (
    <>
      <ToastHost toaster={toaster} />
      {adder.flow}
    </>
  );
  return { projects, move, newCampFor, host };
}
