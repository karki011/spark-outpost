import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BuilderChat } from '@spark-outpost/contracts';
import { requestChat } from '../app/chat-request.ts';
import { formatClock } from '../calendar/clock-format.ts';
import { ChatView } from '../chat/ChatView.tsx';
import { ChatPaneContext, type ChatPane } from '../chat/split/chat-pane.ts';
import { hourCycle } from '../desktop/hour-cycle.ts';
import { CheckIcon, PlusIcon, XIcon } from '../ui/icons.tsx';
import { LoadingBlob } from '../ui/loading/LoadingBlob.tsx';
import { PanelResizer } from '../ui/PanelResizer.tsx';
import { useStoredPanelWidth, type PanelWidthLimits } from '../ui/panel-width.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { builderKeys, createBuilderApi } from './builder-api.ts';

const DONE_POLL_MS = 10_000;
const DOCK_WIDTH: PanelWidthLimits = {
  key: 'spark.builderDock.width',
  min: 340,
  max: 900,
  fallback: 440,
};
const BUILDER_INTRO =
  'Say what Spark or workflow you want. The agent reads your crew and proposes each change as a card you allow here.';

export interface DockSpark {
  id: string;
  name: string;
}

function sparkIntro(name: string): string {
  return `Ask to add a skill, change a script or edit ${name}’s instructions. The agent proposes each change as a card you allow here.`;
}

function useBuilderChat(
  chatId: string | null,
  sparkId: string | null,
  onChat: (id: string | null) => void,
) {
  const client = useQueryClient();
  const builderApi = usePlaceApi(createBuilderApi);
  const current = useQuery({
    queryKey: builderKeys.current(chatId, sparkId),
    queryFn: () => builderApi.current(chatId, sparkId),
    refetchInterval: (query) => (query.state.data?.doneAt ? DONE_POLL_MS : false),
  });
  const keep = (chat: BuilderChat) =>
    client.setQueryData(builderKeys.current(chatId, sparkId), chat);
  const start = useMutation({
    mutationFn: (id: string) => builderApi.start(id, sparkId),
    onSuccess: (chat) => {
      client.setQueryData(builderKeys.current(null, sparkId), chat);
      onChat(null);
    },
  });
  const done = useMutation({ mutationFn: builderApi.done, onSuccess: keep });
  const startNew = start.mutate;
  const missing = chatId === null && current.isSuccess && current.data === null;
  useEffect(() => {
    if (missing) startNew(crypto.randomUUID());
  }, [missing, startNew]);
  return { current, start, done };
}

function useDockFocus(dock: React.RefObject<HTMLElement | null>) {
  const [focused, setFocused] = useState(true);
  useEffect(() => {
    const away = (event: Event) => {
      setFocused(dock.current?.contains(event.target as Node) ?? false);
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('focusin', away, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('focusin', away, true);
    };
  }, [dock]);
  return focused;
}

function doneLine(chat: BuilderChat): string {
  const at = chat.removeAt ? formatClock(Date.parse(chat.removeAt), hourCycle()) : '';
  return `Done · removed tomorrow at ${at} unless you send another message`;
}

interface DockControlsProps {
  chat: BuilderChat;
  closeLabel: string;
  busy: boolean;
  onDone(): void;
  onNew(): void;
  onClose(): void;
}

function DockControls({ chat, closeLabel, busy, onDone, onNew, onClose }: DockControlsProps) {
  return (
    <span className="bld-controls">
      {chat.doneAt ? (
        <button type="button" className="btn sm" disabled={busy} onClick={onNew}>
          <PlusIcon /> New chat
        </button>
      ) : (
        <button type="button" className="btn sm" disabled={busy} onClick={onDone}>
          <CheckIcon /> Done
        </button>
      )}
      <button
        type="button"
        className="icon-btn"
        aria-label={closeLabel}
        title={closeLabel}
        onClick={onClose}
      >
        <XIcon />
      </button>
    </span>
  );
}

function Shell({ children, label }: { children: ReactNode; label: string }) {
  const [width, setWidth] = useStoredPanelWidth(DOCK_WIDTH);
  const shown = { '--bld-w': `${width ?? DOCK_WIDTH.fallback}px` } as CSSProperties;
  return (
    <aside className="bld-dock" aria-label={label} style={shown}>
      <PanelResizer
        className="bld-resize"
        label={`Resize: ${label}`}
        panelSelector=".bld-dock"
        variable="--bld-w"
        cap="--bld-cap"
        side="left"
        limits={DOCK_WIDTH}
        width={width}
        onWidth={setWidth}
      />
      {children}
    </aside>
  );
}

interface BuilderDockProps {
  chatId: string | null;
  spark?: DockSpark | null;
  onChat(chatId: string | null): void;
  onClose(): void;
}

export function BuilderDock({ chatId, spark = null, onChat, onClose }: BuilderDockProps) {
  const { current, start, done } = useBuilderChat(chatId, spark?.id ?? null, onChat);
  const label = spark ? `Chat about ${spark.name}` : 'Builder chat';
  const closeLabel = spark ? `Close the chat about ${spark.name}` : 'Close builder chat';
  const intro = spark ? sparkIntro(spark.name) : BUILDER_INTRO;
  const dock = useRef<HTMLDivElement>(null);
  const focused = useDockFocus(dock);
  const chat = current.data ?? null;
  const busy = start.isPending || done.isPending;
  const markDone = done.mutate;
  const startNew = start.mutate;
  const pane = useMemo<ChatPane>(
    () => ({
      split: true,
      focused,
      idSuffix: '-builder',
      name: label,
      landmark: 'section',
      intro,
      crewChat: true,
      closer: chat ? (
        <DockControls
          chat={chat}
          closeLabel={closeLabel}
          busy={busy}
          onDone={() => markDone(chat.conversationId)}
          onNew={() => startNew(crypto.randomUUID())}
          onClose={onClose}
        />
      ) : null,
    }),
    [focused, chat, label, closeLabel, intro, busy, markDone, startNew, onClose],
  );
  const problem = current.error ?? start.error ?? done.error;

  if (!chat) {
    return (
      <Shell label={label}>
        <div className="bld-wait" aria-busy={!problem}>
          {problem ? (
            <p role="alert">{problem.message || 'The builder chat didn’t open.'}</p>
          ) : (
            <LoadingBlob size="sm" line="Opening the chat…" />
          )}
          <button type="button" className="btn sm" onClick={onClose}>
            Close
          </button>
        </div>
      </Shell>
    );
  }
  return (
    <Shell label={label}>
      <div ref={dock} className="bld-pane">
        {chat.doneAt && (
          <p className="bld-done" role="status">
            <CheckIcon /> {doneLine(chat)}
          </p>
        )}
        {done.error && (
          <p className="bld-problem" role="alert">
            {done.error.message}
          </p>
        )}
        <ChatPaneContext value={pane}>
          <ChatView
            key={chat.conversationId}
            conversationId={chat.conversationId}
            onOpenChat={requestChat}
          />
        </ChatPaneContext>
      </div>
    </Shell>
  );
}
