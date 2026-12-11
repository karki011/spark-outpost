import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import type { AgentCommand, RepoDefinition } from '@spark-outpost/contracts';
import {
  effortHint,
  filterSlashItems,
  findSlashQuery,
  inlineSlashItems,
  runsInline,
  slashItems,
  type ClientCommandName,
  type SlashContext,
  type SlashItem,
  type SlashQuery,
} from './slash.ts';

interface SlashOptions {
  draft: string;
  setDraft: (text: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  agentCommands: readonly AgentCommand[];
  context: SlashContext;
  onRun: (command: ClientCommandName) => void;
}

export function slashOptionId(listId: string, index: number): string {
  return `${listId}-${index}`;
}

export function useSlash({
  draft,
  setDraft,
  textareaRef,
  agentCommands,
  context,
  onRun,
}: SlashOptions) {
  const [query, setQuery] = useState<SlashQuery | null>(null);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [selection, setSelection] = useState({ key: '', index: 0, moved: false });
  const pendingCaret = useRef<number | null>(null);
  const listId = useId();
  if (dismissedAt !== null && draft[dismissedAt] !== '/') setDismissedAt(null);
  const all = useMemo(() => slashItems(agentCommands, context), [agentCommands, context]);
  const inline = query !== null && query.start > 0;
  const items = useMemo(
    () => filterSlashItems(inline ? inlineSlashItems(all) : all, query?.query ?? ''),
    [all, inline, query],
  );
  const open = query !== null && query.start !== dismissedAt && (!inline || items.length > 0);
  const queryKey = query ? `${query.start}:${query.query}` : '';
  const current = selection.key === queryKey ? selection : { index: 0, moved: false };
  const active = Math.min(current.index, Math.max(0, items.length - 1));
  const setActive = (next: number, moved = false) =>
    setSelection({ key: queryKey, index: next, moved });

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (pendingCaret.current === null || !textarea) return;
    textarea.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [draft, textareaRef]);

  const sync = (textarea: HTMLTextAreaElement) => {
    setQuery(findSlashQuery(textarea.value, textarea.selectionStart));
  };

  const pickInline = (item: SlashItem, at: SlashQuery) => {
    const before = draft.slice(0, at.start);
    const after = draft.slice(at.end).replace(/^ /, '');
    if (runsInline(item)) {
      pendingCaret.current = before.length;
      setDraft(before + after);
      onRun(item.name as ClientCommandName);
      return;
    }
    const text = `/${item.name} `;
    pendingCaret.current = before.length + text.length;
    setDraft(before + text + after);
  };

  const pick = (item: SlashItem) => {
    setQuery(null);
    if (query && query.start > 0) {
      pickInline(item, query);
      return;
    }
    if (item.source === 'client' && item.hint === null) {
      setDraft('');
      onRun(item.name as ClientCommandName);
      return;
    }
    const text = `/${item.name} `;
    pendingCaret.current = text.length;
    setDraft(text);
  };

  const handleKey = (event: KeyboardEvent<HTMLElement>): boolean => {
    if (!open) return false;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setDismissedAt(query.start);
      return true;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (items.length === 0) return true;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((active + step + items.length) % items.length, true);
      return true;
    }
    const item = items[active];
    const enterPicks = !inline || current.moved;
    const choosing =
      event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey && enterPicks);
    if (choosing && item && !event.nativeEvent.isComposing) {
      event.preventDefault();
      pick(item);
      return true;
    }
    return false;
  };

  return {
    open,
    listId,
    all,
    items,
    active,
    setActive,
    pick,
    sync,
    handleKey,
    dismiss: () => setQuery(null),
    inputProps: open
      ? {
          'aria-controls': listId,
          'aria-activedescendant': items.length > 0 ? slashOptionId(listId, active) : undefined,
        }
      : {},
  };
}

interface SlashContextFacts {
  agentName: string;
  skills: readonly RepoDefinition[];
  pluginCommands: readonly string[];
  efforts: Parameters<typeof effortHint>[0] | undefined;
  canStartFresh: boolean;
  hasSettings: boolean;
  noPlan?: boolean;
}

export function useSlashContext({
  agentName,
  skills,
  pluginCommands,
  efforts,
  canStartFresh,
  hasSettings,
  noPlan = false,
}: SlashContextFacts): SlashContext {
  return useMemo(
    () => ({
      agentName,
      skills,
      pluginCommands,
      effortHint: effortHint(efforts ?? []),
      hidden: new Set<ClientCommandName>([
        ...(canStartFresh ? [] : (['fresh'] as const)),
        ...(hasSettings ? [] : (['model', 'effort'] as const)),
        ...(noPlan ? (['plan'] as const) : []),
      ]),
    }),
    [agentName, skills, pluginCommands, efforts, canStartFresh, hasSettings, noPlan],
  );
}
