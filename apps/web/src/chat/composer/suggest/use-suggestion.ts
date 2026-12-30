import { useEffect, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Project } from '@spark-outpost/contracts';
import { createPhrasesApi, phrasesKey } from '../../../api/phrases.ts';
import { createSetupApi, setupKey } from '../../../api/setup.ts';
import { usePaneRemote } from '../../../phone/use-pane-remote.ts';
import { usePlaceApi } from '../../../places/PlaceScope.tsx';
import { useFileSearch } from '../../project/use-file-search.ts';
import { usePaneFocused } from '../../split/chat-pane.ts';
import { applyEdit } from '../markdown/apply-edit.ts';
import { MAC } from '../../../ui/shortcuts.ts';
import { firstWord, lastToken, looksLikePath, suggestRest } from './suggest.ts';

const PHRASES_FRESH_MS = 60_000;
const NO_PHRASES = [] as const;

interface Caret {
  focused: boolean;
  atEnd: boolean;
  composing: boolean;
}

const AWAY: Caret = { focused: false, atEnd: false, composing: false };

function useCaret(input: React.RefObject<HTMLTextAreaElement | null>): Caret {
  const [caret, setCaret] = useState<Caret>(AWAY);
  useEffect(() => {
    const textarea = input.current;
    if (!textarea) return;
    let composing = false;
    const read = () => {
      const focused = document.activeElement === textarea;
      const end = textarea.value.length;
      const atEnd = textarea.selectionStart === end && textarea.selectionEnd === end;
      setCaret((now) =>
        now.focused === focused && now.atEnd === atEnd && now.composing === composing
          ? now
          : { focused, atEnd, composing },
      );
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(read, 0);
    };
    const compose = (on: boolean) => () => {
      composing = on;
      later();
    };
    const events = ['focus', 'blur', 'input', 'select', 'keyup', 'pointerup'] as const;
    for (const name of events) textarea.addEventListener(name, later);
    const start = compose(true);
    const end = compose(false);
    textarea.addEventListener('compositionstart', start);
    textarea.addEventListener('compositionend', end);
    document.addEventListener('selectionchange', later);
    read();
    return () => {
      clearTimeout(timer);
      for (const name of events) textarea.removeEventListener(name, later);
      textarea.removeEventListener('compositionstart', start);
      textarea.removeEventListener('compositionend', end);
      document.removeEventListener('selectionchange', later);
    };
  }, [input]);
  return caret;
}

function isWordKey(event: KeyboardEvent): boolean {
  if (event.key !== 'ArrowRight' || event.shiftKey || event.metaKey) return false;
  return MAC ? event.altKey && !event.ctrlKey : event.ctrlKey && !event.altKey;
}

function isTakeKey(event: KeyboardEvent): boolean {
  return (
    event.key === 'Tab' && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey
  );
}

export interface SuggestionOptions {
  text: string;
  input: React.RefObject<HTMLTextAreaElement | null>;
  repos: readonly Project[];
  conversationId: string;
  off: boolean;
}

export function useSuggestion({ text, input, repos, conversationId, off }: SuggestionOptions) {
  const setupApi = usePlaceApi(createSetupApi);
  const phrasesApi = usePlaceApi(createPhrasesApi);
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get });
  const { session } = usePaneRemote();
  const paneFocused = usePaneFocused();
  const caret = useCaret(input);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const on = setup.data?.profile.suggestAsYouType === true && session?.remote === false;
  const live = on && !off && paneFocused && caret.focused && caret.atEnd && !caret.composing;
  const token = lastToken(text);
  const files = useFileSearch(repos, token, live && looksLikePath(token));
  const projectIds = repos.map((repo) => repo.id);
  const phrases = useQuery({
    queryKey: phrasesKey(conversationId, projectIds),
    queryFn: ({ signal }) => phrasesApi.list(conversationId, projectIds, signal),
    staleTime: PHRASES_FRESH_MS,
    enabled: on,
  });
  const paths = files.files.map((file) => file.path);
  const rest =
    live && dismissed !== text
      ? suggestRest(text, paths, phrases.data?.phrases ?? NO_PHRASES)
      : null;

  const take = (part: string) => {
    const textarea = input.current;
    if (!textarea) return;
    const end = textarea.value.length;
    const at = end + part.length;
    applyEdit(textarea, { start: end, end, insert: part, selectStart: at, selectEnd: at });
  };

  const handleKey = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (rest === null || event.nativeEvent.isComposing) return false;
    const { selectionStart, selectionEnd, value } = event.currentTarget;
    if (selectionStart !== value.length || selectionEnd !== value.length) return false;
    if (isTakeKey(event)) {
      event.preventDefault();
      take(rest);
      return true;
    }
    if (isWordKey(event)) {
      event.preventDefault();
      take(firstWord(rest));
      return true;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setDismissed(text);
      return true;
    }
    return false;
  };

  return { ghost: rest, handleKey };
}
