import { useEffect, useRef } from 'react';
import { ChatView } from '../../chat/ChatView.tsx';
import { ChatPaneContext, type ChatPane } from '../../chat/split/chat-pane.ts';
import { usePaneFocus } from '../../chat/split/use-pane-focus.ts';
import { ExternalLinkIcon, XIcon } from '../../ui/icons.tsx';

interface Props {
  id: string;
  onWorldChat: (id: string | null) => void;
  onSelect: (id: string) => void;
  onOpenChat: (id: string) => void;
  onClose: () => void;
}

export function WorldChat({ id, onWorldChat, onSelect, onOpenChat, onClose }: Props) {
  const dock = useRef<HTMLElement>(null);
  const [focused] = usePaneFocus(dock);
  useEffect(() => {
    onWorldChat(id);
    return () => onWorldChat(null);
  }, [id, onWorldChat]);
  const pane: ChatPane = {
    focused,
    split: true,
    docked: true,
    landmark: 'section',
    name: 'Camp chat',
    idSuffix: '-world',
    closer: (
      <span className="pw-chat-actions">
        <button
          className="icon-btn"
          type="button"
          title="Open in Camps"
          aria-label="Open in Camps"
          onClick={() => onOpenChat(id)}
        >
          <ExternalLinkIcon />
        </button>
        <button
          className="icon-btn"
          type="button"
          title="Close chat"
          aria-label="Close chat"
          onClick={onClose}
        >
          <XIcon />
        </button>
      </span>
    ),
  };
  return (
    <aside ref={dock} className="pw-chat" aria-label="Chat beside camp world">
      <ChatPaneContext value={pane}>
        <ChatView conversationId={id} onOpenChat={onSelect} />
      </ChatPaneContext>
    </aside>
  );
}
