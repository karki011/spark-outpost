import { useAside, type AsideSource } from './aside/AskAside.tsx';
import { useRef } from 'react';
import { ChatHeaderMenu, type ChatMenuPane } from '../audit/ChatHeaderMenu.tsx';
import { GlobeIcon } from '../browser/BrowserIcons.tsx';
import { useBrowserShortcut } from '../browser/browser-shortcut.ts';
import { useAgentTv } from '../crew/agent-tv-store.ts';
import type { CrewAgent } from '../crew/crew-model.ts';
import { tvMenuPane } from '../crew/tv-menu-pane.tsx';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { requestSettings } from '../settings/settings-request.ts';
import { useTerminalPane } from '../terminal/dock/terminal-pane.tsx';
import { ThemePicker } from '../theme/ThemePicker.tsx';
import { usePhone } from '../ui/breakpoints.ts';
import { SearchIcon, SlidersIcon } from '../ui/icons.tsx';
import { BROWSER_KEYS, FIND_KEYS } from '../ui/Keys.tsx';
import { MAC } from '../ui/shortcuts.ts';
import { requestChatFind } from './find/find-request.ts';
import { usePaneId } from './split/chat-pane.ts';
import { useHeaderCampMove } from './camp-move/HeaderCampMove.tsx';
import { WORK_PANEL_ID } from '../tasks/WorkPanel.tsx';

interface ChatHeadToolsProps {
  asideSource?: AsideSource | undefined;
  conversationId: string;
  agents: CrewAgent[];
  browser: { open: boolean; onToggle: () => void } | null;
  onAudit?: (() => void) | undefined;
  onStartFresh: () => void;
  terminalDock?: boolean;
  canStartFresh?: boolean;
  compact?: boolean;
}

export function ChatHeadTools({
  conversationId,
  agents,
  asideSource,
  browser,
  onAudit,
  onStartFresh,
  compact = false,
  terminalDock = true,
  canStartFresh = true,
}: ChatHeadToolsProps) {
  const phone = usePhone();
  const themeInMenu = compact || phone;
  const { remote } = useRemoteClient();
  const aside = useAside(remote || !terminalDock ? undefined : asideSource);
  const tv = useAgentTv();
  const menuButton = useRef<HTMLButtonElement>(null);
  const workPanelId = usePaneId(WORK_PANEL_ID);
  const browserPane = browser && !remote ? browser : null;
  useBrowserShortcut(browserPane ? browserPane.onToggle : null);
  const terminalPane = useTerminalPane(conversationId, menuButton, !remote && terminalDock);
  const tvPane = tvMenuPane(conversationId, agents, tv.sourceId);
  const campMove = useHeaderCampMove(conversationId, menuButton);
  const theme = { label: 'Theme', icon: <SlidersIcon />, onSelect: () => requestSettings('look') };
  const find = {
    label: 'Find in chat',
    icon: <SearchIcon />,
    keys: FIND_KEYS,
    ariaKeys: MAC ? 'Meta+F' : 'Control+F',
    onSelect: () => requestChatFind(conversationId),
  };
  const panes: ChatMenuPane[] = [
    ...(tvPane ? [tvPane] : []),
    ...(browserPane
      ? [
          {
            label: 'Browser',
            icon: <GlobeIcon />,
            open: browserPane.open,
            keys: BROWSER_KEYS,
            ariaKeys: MAC ? 'Meta+Shift+B' : 'Control+Shift+B',
            controls: workPanelId,
            onToggle: browserPane.onToggle,
          },
        ]
      : []),
    ...(terminalPane ? [terminalPane] : []),
  ];
  return (
    <>
      {(onAudit || phone || panes.length > 0 || campMove.extra) && (
        <ChatHeaderMenu
          chatId={conversationId}
          onAudit={onAudit}
          onStartFresh={onAudit && canStartFresh ? onStartFresh : undefined}
          panes={panes}
          extras={[
            ...(terminalDock && onAudit ? [find] : []),
            ...(aside ? [aside.item] : []),
            ...(campMove.extra ? [campMove.extra] : []),
            ...(themeInMenu ? [theme] : []),
          ]}
          buttonRef={menuButton}
        />
      )}
      {!themeInMenu && <ThemePicker />}
      {campMove.element}
      {aside?.panel}
    </>
  );
}
