import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { TABLET_QUERY, useMediaQuery } from '../../ui/breakpoints.ts';
import {
  closePane,
  dropChat,
  focusPane,
  leaveChat,
  openBeside,
  readSavedSplit,
  restoredSplit,
  saveSplit,
  showChat,
  type ChatSplit,
  type PaneSide,
  unlistedChats,
} from './chat-split.ts';
import { api } from '../../api/client.ts';

export interface ChatSplitControl {
  primary: string | null;
  secondary: string | null;
  restored: boolean;
  focus: PaneSide;
  ratio: number;
  canSplit: boolean;
  show(id: string): void;
  openBeside(id: string, current: string | null): void;
  close(side: PaneSide): void;
  focusPane(side: PaneSide): void;
  setRatio(ratio: number): void;
  leave(id: string): boolean;
}

export function useChatSplit(chats: readonly ConversationSummary[] | undefined): ChatSplitControl {
  const [split, setSplit] = useState<ChatSplit>(readSavedSplit);
  const latest = useRef(split);
  useEffect(() => {
    latest.current = split;
  }, [split]);
  const narrow = useMediaQuery(TABLET_QUERY);
  const [restored, setRestored] = useState(false);
  const [unchecked, setUnchecked] = useState<string[]>([]);

  if (!restored && chats) {
    setRestored(true);
    const next = restoredSplit(split, chats);
    setSplit(next);
    setUnchecked(unlistedChats(next, chats));
  }

  useEffect(() => {
    for (const id of unchecked) {
      void api
        .conversationGone(id)
        .then((gone) => {
          if (gone) setSplit((current) => dropChat(current, id));
        })
        .catch(() => undefined);
    }
  }, [unchecked]);

  useEffect(() => saveSplit(split), [split]);

  const show = useCallback(
    (id: string) => {
      setRestored(true);
      setSplit((s) => showChat(s, id, narrow));
    },
    [narrow],
  );
  const beside = useCallback(
    (id: string, current: string | null) => {
      setRestored(true);
      if (!narrow) setSplit((s) => openBeside(s, id, current));
    },
    [narrow],
  );
  const close = useCallback((side: PaneSide) => {
    setRestored(true);
    setSplit((s) => closePane(s, side));
  }, []);
  const focus = useCallback((side: PaneSide) => setSplit((s) => focusPane(s, side)), []);
  const setRatio = useCallback((ratio: number) => setSplit((s) => ({ ...s, ratio })), []);
  const leave = useCallback((id: string) => {
    const next = leaveChat(latest.current, id);
    if (next) setSplit(next);
    return next !== null;
  }, []);

  const secondary = narrow ? null : split.secondary;
  return useMemo(
    () => ({
      primary: split.primary,
      secondary,
      restored,
      focus: secondary === null ? 'primary' : split.focus,
      ratio: split.ratio,
      canSplit: !narrow,
      show,
      openBeside: beside,
      close,
      focusPane: focus,
      setRatio,
      leave,
    }),
    [split, secondary, restored, narrow, show, beside, close, focus, setRatio, leave],
  );
}
