import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { TABLET_QUERY, useMediaQuery } from '../../ui/breakpoints.ts';
import {
  closePane,
  dropChat,
  expandPane,
  focusPane,
  leaveChat,
  openBeside,
  openThread,
  readSavedSplit,
  restoredSplit,
  saveSplit,
  showChat,
  showOverThread,
  type ChatSplit,
  type PaneSide,
  unlistedChats,
} from './chat-split.ts';
import { useApi } from '../../api/client.ts';

export interface ChatSplitControl {
  primary: string | null;
  secondary: string | null;
  places: Record<PaneSide, string>;
  restored: boolean;
  focus: PaneSide;
  ratio: number;
  canSplit: boolean;
  show(id: string, place?: string): void;
  showIfEmpty(id: string): void;
  openBeside(id: string, current: string | null, place?: string): void;
  openThread(threadId: string, parentId: string): void;
  close(side: PaneSide): void;
  expand(side: PaneSide): void;
  focusPane(side: PaneSide): void;
  setRatio(ratio: number): void;
  leave(id: string): boolean;
}

export function useChatSplit(chats: readonly ConversationSummary[] | undefined): ChatSplitControl {
  const api = useApi();
  const [split, setSplit] = useState<ChatSplit>(readSavedSplit);
  const latest = useRef(split);
  const listed = useRef(chats);
  useEffect(() => {
    latest.current = split;
    listed.current = chats;
  }, [split, chats]);
  const narrow = useMediaQuery(TABLET_QUERY);
  const [restored, setRestored] = useState(false);
  const [unchecked, setUnchecked] = useState<string[]>([]);
  const [picked, setPicked] = useState<readonly string[]>([]);

  if (!restored && chats) {
    setRestored(true);
    const next = restoredSplit(split, chats, picked);
    setSplit(next);
    setUnchecked(unlistedChats(next, chats).filter((id) => !picked.includes(id)));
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
  }, [unchecked, api]);

  useEffect(() => saveSplit(split), [split]);

  const pick = useCallback(
    (id: string) => {
      if (!restored) setPicked((ids) => [...ids, id]);
    },
    [restored],
  );
  const show = useCallback(
    (id: string, place?: string) => {
      pick(id);
      setSplit((s) => showOverThread(s, id, narrow, listed.current ?? [], place));
    },
    [narrow, pick],
  );
  const beside = useCallback(
    (id: string, current: string | null, place?: string) => {
      if (narrow) return;
      pick(id);
      setSplit((s) => openBeside(s, id, current, place));
    },
    [narrow, pick],
  );
  const thread = useCallback(
    (threadId: string, parentId: string) => {
      pick(parentId);
      pick(threadId);
      setSplit((s) => openThread(s, threadId, parentId, narrow));
    },
    [narrow, pick],
  );
  const close = useCallback(
    (side: PaneSide) => {
      const kept = closePane(latest.current, side).primary;
      if (kept && latest.current.secondary !== null) pick(kept);
      setSplit((s) => closePane(s, side));
    },
    [pick],
  );
  const expand = useCallback(
    (side: PaneSide) => {
      const kept = expandPane(latest.current, side).primary;
      if (kept && latest.current.secondary !== null) pick(kept);
      setSplit((s) => expandPane(s, side));
    },
    [pick],
  );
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
      places: split.places,
      restored,
      focus: secondary === null ? 'primary' : split.focus,
      ratio: split.ratio,
      canSplit: !narrow,
      show,
      showIfEmpty(id: string) {
        setSplit((current) => (current.primary === null ? showChat(current, id, narrow) : current));
      },
      openBeside: beside,
      openThread: thread,
      close,
      expand,
      focusPane: focus,
      setRatio,
      leave,
    }),
    [
      split,
      secondary,
      restored,
      narrow,
      show,
      beside,
      thread,
      close,
      expand,
      focus,
      setRatio,
      leave,
    ],
  );
}
