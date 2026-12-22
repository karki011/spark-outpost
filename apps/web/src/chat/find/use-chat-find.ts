import { useDeferredValue, useEffect, useState, type RefObject } from 'react';
import type { FoundCount } from '../../ui/find-count.ts';
import { findCommandOf } from '../../ui/find-keys.ts';
import { MAC } from '../../ui/shortcuts.ts';
import { useStableCallback } from '../../ui/use-stable-callback.ts';
import { usePaneFocused } from '../split/chat-pane.ts';
import { createFindHighlights } from './find-highlights.ts';
import { createMatchSettler } from './find-settle.ts';
import {
  findMatches,
  foundCount,
  keepMatch,
  matchFrom,
  stepMatch,
  type FindDirection,
  type FindMatch,
  type FindPlace,
} from './find-model.ts';
import { useChatFindRequest } from './find-request.ts';
import {
  canReveal,
  centreRange,
  closedFolds,
  nearViewport,
  openFolds,
  readingRoot,
} from './find-reveal.ts';
import {
  findRoots,
  rangeStart,
  readRoot,
  rootsAround,
  spanRange,
  type RootText,
} from './find-text.ts';

export const CHAT_FIND_MAX = 200;

const DEFERRED_TURN = 'section[data-deferred]';
const MOST_NESTED_FOLDS = 6;
const READER_MOVES = ['wheel', 'touchmove', 'pointerdown'] as const;
const WATCHED: MutationObserverInit = {
  childList: true,
  subtree: true,
  characterData: true,
  attributes: true,
  attributeFilter: ['hidden', 'open', 'data-deferred'],
};

export interface ChatFind {
  open: boolean;
  finding: boolean;
  text: string;
  found: FoundCount | null;
  searching: boolean;
  focusRequest: number;
  setText(text: string): void;
  step(direction: FindDirection): void;
  close(): void;
}

interface ChatFindOptions {
  conversationId: string;
  scroller: RefObject<HTMLDivElement | null>;
  release: () => void;
  hold: (held: boolean) => void;
  enabled: boolean;
}

type Intent =
  | { kind: 'query' }
  | { kind: 'open' }
  | { kind: 'step'; direction: FindDirection }
  | { kind: 'selection'; range: Range | null };

interface FinderHost {
  report(found: FoundCount, searching: boolean): void;
  hold(held: boolean): void;
  release(): void;
}

function turnsLoading(view: HTMLElement): boolean {
  return view.querySelector(DEFERRED_TURN) !== null;
}

function createFinder(host: FinderHost) {
  const highlights = createFindHighlights();
  const settler = createMatchSettler(() => {
    const match = current === null ? undefined : matches[current];
    const range = match && rangeOf(match);
    if (!scroller || !match || !range) return null;
    return { view: scroller, root: match.id, range, loading: turnsLoading(scroller) };
  });
  const observer = new MutationObserver((records) => {
    forget(records);
    schedule();
  });
  let scroller: HTMLElement | null = null;
  let read = new WeakMap<Element, RootText>();
  let query = '';
  let roots: Element[] = [];
  let matches: FindMatch<Element>[] = [];
  let current: number | null = null;
  let place: FindPlace<Element> | null = null;
  let visited = false;
  let awaitingMatch = false;
  let painting = false;
  let intents: Intent[] = [];
  let scanFrame = 0;
  let paintFrame = 0;

  function forget(records: readonly MutationRecord[]) {
    for (const { type, target } of records) {
      if (type === 'attributes') continue;
      for (const root of rootsAround(target)) read.delete(root);
    }
  }

  function textOf(root: Element): RootText {
    let known = read.get(root);
    if (!known) {
      known = readRoot(root);
      read.set(root, known);
    }
    return known;
  }

  function rangeOf(match: FindMatch<Element>): Range | null {
    return spanRange(textOf(match.id).segments, match);
  }

  function scan(view: HTMLElement) {
    forget(observer.takeRecords());
    const folds = closedFolds(view);
    roots = findRoots(view).filter((root) => canReveal(root, view, folds));
    matches = findMatches(
      roots.map((id) => ({ id, text: textOf(id).text })),
      query,
    );
  }

  function moveTo(index: number | null) {
    current = index;
    if (index !== null) place = matches[index]!;
  }

  function nearest(view: HTMLElement, from: FindPlace<Element> | null): number | null {
    if (from && roots.includes(from.id)) return matchFrom(matches, roots, from);
    const reading = readingRoot(view, roots);
    return matchFrom(matches, roots, reading && { id: reading, start: 0 });
  }

  function keepPlace(view: HTMLElement) {
    if (current !== null) {
      moveTo(keepMatch(matches, current, place));
      return;
    }
    moveTo(nearest(view, null));
    visited = false;
  }

  function visit(view: HTMLElement, index: number | null) {
    let target = index;
    for (let depth = 0; target !== null && depth < MOST_NESTED_FOLDS; depth += 1) {
      const range = rangeOf(matches[target]!);
      if (!range || !openFolds(range.startContainer, view)) break;
      scan(view);
      target = matches.length === 0 ? null : Math.min(target, matches.length - 1);
    }
    moveTo(target);
    if (target === null) return;
    visited = true;
    host.hold(true);
    host.release();
    const range = rangeOf(matches[target]!);
    if (!range) return;
    centreRange(matches[target]!.id, range, view);
    settler.start();
    schedule();
  }

  function readerMoved() {
    awaitingMatch = false;
    settler.stop();
  }

  function selected(range: Range | null): FindPlace<Element> | null {
    const start = range?.startContainer;
    const id = start && roots.find((root) => root.contains(start));
    if (!id) return null;
    const at = rangeStart(textOf(id).segments, range);
    return at === null ? null : { id, start: at };
  }

  function act(view: HTMLElement, intent: Intent) {
    awaitingMatch = false;
    if (intent.kind === 'query') {
      visit(view, nearest(view, place));
      awaitingMatch = current === null;
    } else if (intent.kind === 'open') {
      moveTo(nearest(view, null));
      visited = false;
    } else if (intent.kind === 'selection') {
      const from = selected(intent.range);
      moveTo(nearest(view, from));
      visited = from !== null;
    } else {
      keepPlace(view);
      const waiting = intent.direction === 1 && !visited;
      visit(view, waiting ? current : stepMatch(matches.length, current, intent.direction));
    }
  }

  function run() {
    scanFrame = 0;
    if (!scroller) return;
    const view = scroller;
    scan(view);
    const wanted = intents;
    intents = [];
    const loading = turnsLoading(view);
    if (wanted.length === 0) {
      if (awaitingMatch && matches.length > 0) act(view, { kind: 'query' });
      else keepPlace(view);
    }
    for (const intent of wanted) act(view, intent);
    if (!loading) awaitingMatch = false;
    host.report(foundCount(matches.length, current), loading);
    paint();
  }

  function paint() {
    if (!scroller || !painting) return;
    const near = nearViewport(scroller);
    const close = new Map<Element, boolean>();
    const others: Range[] = [];
    for (const [index, match] of matches.entries()) {
      if (index === current) continue;
      let shown = close.get(match.id);
      if (shown === undefined) {
        shown = near(match.id);
        close.set(match.id, shown);
      }
      const range = shown ? rangeOf(match) : null;
      if (range) others.push(range);
    }
    highlights.paint(others, current === null ? null : rangeOf(matches[current]!));
  }

  function schedule() {
    if (scroller && scanFrame === 0) scanFrame = requestAnimationFrame(run);
  }

  function onScroll() {
    if (paintFrame !== 0 || scanFrame !== 0) return;
    paintFrame = requestAnimationFrame(() => {
      paintFrame = 0;
      if (scanFrame === 0) paint();
    });
  }

  return {
    start(view: HTMLElement) {
      scroller = view;
      read = new WeakMap();
      observer.observe(view, WATCHED);
      view.addEventListener('scroll', onScroll, { passive: true });
      for (const type of READER_MOVES) view.addEventListener(type, readerMoved, { passive: true });
      schedule();
    },
    stop() {
      scroller?.removeEventListener('scroll', onScroll);
      for (const type of READER_MOVES) scroller?.removeEventListener(type, readerMoved);
      scroller = null;
      observer.disconnect();
      cancelAnimationFrame(scanFrame);
      cancelAnimationFrame(paintFrame);
      scanFrame = 0;
      paintFrame = 0;
      intents = [];
      awaitingMatch = false;
      settler.stop();
      roots = [];
      matches = [];
      highlights.clear();
    },
    forgetPlace() {
      current = null;
      place = null;
      visited = false;
    },
    want(text: string, intent: Intent) {
      query = text;
      if (intent.kind === 'query' && intents.at(-1)?.kind === 'query') intents.pop();
      intents.push(intent);
      schedule();
    },
    setPainting(on: boolean) {
      painting = on;
      if (on) schedule();
      else highlights.clear();
    },
  };
}

interface FindBarState {
  chatId: string;
  open: boolean;
  text: string;
  found: FoundCount | null;
  searching: boolean;
  focusRequest: number;
}

function closedBar(chatId: string): FindBarState {
  return { chatId, open: false, text: '', found: null, searching: false, focusRequest: 0 };
}

function reported(bar: FindBarState, found: FoundCount, searching: boolean): FindBarState {
  const same =
    bar.searching === searching &&
    bar.found?.active === found.active &&
    bar.found.matches === found.matches;
  return same ? bar : { ...bar, found, searching };
}

function fieldSelection(field: Element | null): string {
  const typed =
    field instanceof HTMLTextAreaElement ||
    (field instanceof HTMLInputElement && field.type !== 'password');
  if (!typed) return '';
  return field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0);
}

function findable(text: string): string {
  return (text.trim().split(/[\r\n]/)[0] ?? '').slice(0, CHAT_FIND_MAX).trim();
}

function selectionToFind(): { text: string; range: Range | null } {
  const typed = findable(fieldSelection(document.activeElement));
  if (typed !== '') return { text: typed, range: null };
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return { text: '', range: null };
  return { text: findable(selection.toString()), range: selection.getRangeAt(0).cloneRange() };
}

function inShell(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('.xterm') !== null;
}

function covered(scroller: Element): boolean {
  return scroller.closest('[hidden], .main:has(> .agent-conversation)') !== null;
}

export function useChatFind({
  conversationId,
  scroller,
  release,
  hold,
  enabled,
}: ChatFindOptions): ChatFind {
  const focused = usePaneFocused();
  const [stored, setBar] = useState(() => closedBar(conversationId));
  let bar = stored;
  if (bar.chatId !== conversationId) {
    bar = closedBar(conversationId);
    setBar(bar);
  }
  const { text } = bar;
  const open = bar.open && enabled;
  const blank = text.trim() === '';
  const finding = useDeferredValue(open) && open;
  const active = finding && !blank;

  const report = useStableCallback((found: FoundCount, searching: boolean) =>
    setBar((before) => reported(before, found, searching)),
  );
  const [finder] = useState(() => createFinder({ report, hold, release }));

  useEffect(() => {
    finder.setPainting(focused);
    return () => finder.setPainting(false);
  }, [finder, focused]);

  useEffect(() => {
    const view = scroller.current;
    if (!active || !view) return;
    finder.start(view);
    return () => {
      finder.stop();
      hold(false);
    };
  }, [finder, active, conversationId, scroller, hold]);

  useEffect(
    () => () => {
      finder.forgetPlace();
      hold(false);
    },
    [finder, conversationId, hold],
  );

  const chatShown = () => enabled && scroller.current !== null && !covered(scroller.current);

  const openBar = useStableCallback(() => {
    if (!chatShown()) return;
    if (!open && !blank) finder.want(text, { kind: 'open' });
    setBar((before) => ({ ...before, open: true, focusRequest: before.focusRequest + 1 }));
  });

  const setText = useStableCallback((typed: string) => {
    const next = typed.slice(0, CHAT_FIND_MAX);
    if (next === text) return;
    if (next.trim() !== '') finder.want(next, { kind: 'query' });
    setBar((before) => ({
      ...before,
      text: next,
      ...(next.trim() === '' ? { found: null, searching: false } : {}),
    }));
  });

  const step = useStableCallback((direction: FindDirection) => {
    if (blank) return;
    finder.want(text, { kind: 'step', direction });
    if (!open) setBar((before) => ({ ...before, open: true }));
  });

  const close = useStableCallback(() => {
    setBar((before) => ({ ...before, open: false, found: null, searching: false }));
  });

  const findSelection = (): boolean => {
    const selection = selectionToFind();
    if (selection.text === '') return false;
    finder.want(selection.text, { kind: 'selection', range: selection.range });
    setBar((before) => ({ ...before, open: true, text: selection.text }));
    return true;
  };

  const onKeyDown = useStableCallback((event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    const command = findCommandOf(event);
    if (command === null || !chatShown()) return;
    if (document.querySelector('[aria-modal="true"]')) return;
    if (!MAC && inShell(event.target)) return;
    if (command === 'find-selection') {
      if (!findSelection()) return;
    } else if (command === 'find' || (blank && open)) {
      openBar();
    } else if (blank) {
      return;
    } else {
      step(command === 'find-next' ? 1 : -1);
    }
    event.preventDefault();
  });

  useEffect(() => {
    if (!enabled || !focused) return;
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, focused, onKeyDown]);

  useChatFindRequest(conversationId, openBar);

  return {
    open,
    finding,
    text,
    found: active ? bar.found : null,
    searching: open && !blank && (!finding || bar.searching),
    focusRequest: bar.focusRequest,
    setText,
    step,
    close,
  };
}
