import { useState, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys, useApi } from '../../api/client.ts';
import type { ChatMenuExtra } from '../../audit/ChatHeaderMenu.tsx';
import { CampMoveItems, MOVE_TO_CAMP } from '../../conversations/CampMoveItems.tsx';
import { anchorFor } from '../../conversations/menu-anchor.ts';
import { MenuShell, type MenuAnchor } from '../../conversations/MenuShell.tsx';
import { MoveIcon } from '../../ui/icons.tsx';
import { useChatCampMove } from './use-chat-camp-move.tsx';

export function useHeaderCampMove(
  conversationId: string,
  button: RefObject<HTMLButtonElement | null>,
) {
  const api = useApi();
  const detail = useQuery({
    queryKey: queryKeys.conversation(conversationId),
    queryFn: () => api.getConversation(conversationId),
  });
  const camp = useChatCampMove();
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const chat = detail.data?.conversation;
  const movable =
    chat !== undefined &&
    chat.archivedAt === null &&
    chat.sessionType !== 'terminal' &&
    chat.assistant !== true;
  const extra: ChatMenuExtra | null = movable
    ? {
        label: MOVE_TO_CAMP,
        icon: <MoveIcon />,
        opensMenu: true,
        onSelect: () => {
          if (button.current) setAnchor(anchorFor(button.current, null));
        },
      }
    : null;
  const close = () => setAnchor(null);
  const element = (
    <>
      {anchor && chat && (
        <MenuShell anchor={anchor} label={MOVE_TO_CAMP} page="move" onClose={close}>
          <CampMoveItems
            projects={camp.projects}
            current={chat.projectIds[0] ?? null}
            newCamp={camp.newCampFor(chat).map((action) => ({
              ...action,
              onSelect: () => {
                close();
                action.onSelect();
              },
            }))}
            onMove={(projectId) => {
              close();
              void camp.move(chat, projectId);
            }}
          />
        </MenuShell>
      )}
      {camp.host}
    </>
  );
  return { extra, element };
}
