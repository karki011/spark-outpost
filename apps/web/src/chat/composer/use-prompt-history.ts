import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import {
  historyStep,
  promptHistory,
  recordPrompt,
  type HistoryPosition,
} from './prompt-history.ts';

interface PromptHistoryOptions {
  conversationId: string;
  draft: string;
  setDraft: (text: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  off: boolean;
}

export function usePromptHistory({
  conversationId,
  draft,
  setDraft,
  textareaRef,
  off,
}: PromptHistoryOptions) {
  const place = useRef<{ chat: string; position: HistoryPosition | null }>({
    chat: conversationId,
    position: null,
  });
  const pendingCaret = useRef<number | null>(null);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (pendingCaret.current === null || !textarea) return;
    textarea.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [draft, textareaRef]);

  const handleKey = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (off || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return false;
    if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
    if (event.nativeEvent.isComposing) return false;
    if (place.current.chat !== conversationId) {
      place.current = { chat: conversationId, position: null };
    }
    const step = historyStep({
      key: event.key,
      draft,
      selectionStart: event.currentTarget.selectionStart,
      selectionEnd: event.currentTarget.selectionEnd,
      entries: promptHistory(conversationId),
      position: place.current.position,
    });
    if (!step) return false;
    event.preventDefault();
    place.current.position = step.position;
    pendingCaret.current = step.draft.length;
    setDraft(step.draft);
    return true;
  };

  return { handleKey, record: (typed: string) => recordPrompt(conversationId, typed) };
}
