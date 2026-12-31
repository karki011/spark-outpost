import { describe, expect, it, vi } from 'vitest';
import {
  createHistoryStack,
  createWatcherStack,
  type EntryMark,
  type HistoryHost,
} from './back-stack.ts';

const CHAT = 0;
const DRAWER = 1;
const SETTINGS = 2;
const SHEET = 3;

interface FakeEntry {
  mark: EntryMark;
  url: string;
}

function fakeHistory() {
  const entries: FakeEntry[] = [{ mark: null, url: '/' }];
  let at = 0;
  let pop: () => void = () => undefined;
  const queued: Array<() => void> = [];
  const traverse = (delta: number) => {
    at = Math.max(0, Math.min(entries.length - 1, at + delta));
    pop();
  };
  const add = (entry: FakeEntry) => {
    entries.length = at + 1;
    entries.push(entry);
    at += 1;
  };
  const host: HistoryHost = {
    mark: () => entries[at]!.mark,
    setBase: () => {
      entries[at]!.mark = 'base';
    },
    pushGuard: () => add({ mark: 'guard', url: entries[at]!.url }),
    url: () => entries[at]!.url,
    setUrl: (url) => {
      entries[at]!.url = url;
    },
    back: () => {
      queued.push(() => traverse(-1));
    },
    onPop: (listener) => {
      pop = listener;
    },
  };
  return {
    host,
    back: () => traverse(-1),
    forward: () => traverse(1),
    hashNavigation: (url = '/#/elsewhere') => {
      add({ mark: null, url });
      pop();
    },
    clearState: (url = entries[at]!.url) => {
      entries[at] = { mark: null, url };
    },
    flush: () => {
      while (queued.length) queued.shift()!();
    },
    length: () => entries.length,
    position: () => at,
    urlsBelow: () => entries.slice(0, at + 1).map((entry) => entry.url),
  };
}

describe('history back stack', () => {
  it('closes one layer per back press, top first, and ends on the starting entry', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    const closed: string[] = [];
    stack.open(() => closed.push('chat'), CHAT);
    stack.open(() => closed.push('drawer'), DRAWER);
    stack.open(() => closed.push('sheet'), SHEET);
    history.back();
    expect(closed).toEqual(['sheet']);
    history.back();
    expect(closed).toEqual(['sheet', 'drawer']);
    history.back();
    expect(closed).toEqual(['sheet', 'drawer', 'chat']);
    expect(history.position()).toBe(0);
    expect(history.length()).toBe(2);
  });

  it('orders layers by rank, not by when they opened', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    const closed: string[] = [];
    const chat = () => closed.push('chat');
    const leaveChat = stack.open(chat, CHAT);
    stack.open(() => closed.push('drawer'), DRAWER);
    leaveChat();
    stack.open(chat, CHAT);
    history.flush();
    history.back();
    expect(closed).toEqual(['drawer']);
    history.back();
    expect(closed).toEqual(['drawer', 'chat']);
  });

  it('keeps layers open when a hash navigation adds an entry', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    const drawer = vi.fn();
    stack.open(drawer, DRAWER);
    history.hashNavigation();
    expect(drawer).not.toHaveBeenCalled();
    history.back();
    expect(drawer).toHaveBeenCalledOnce();
  });

  it('closes a hash-routed layer once and then the layer beneath it', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    const closed: string[] = [];
    stack.open(() => closed.push('drawer'), DRAWER);
    history.hashNavigation();
    stack.open(() => {
      closed.push('settings');
      history.clearState();
    }, SETTINGS);
    history.back();
    expect(closed).toEqual(['settings']);
    history.back();
    expect(closed).toEqual(['settings', 'drawer']);
  });

  it('leaves no hash entry behind when a hash-routed layer closes by its button', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    history.hashNavigation('/#/settings/spark');
    const reopened = vi.fn();
    const release = stack.open(reopened, SETTINGS);
    history.clearState('/');
    release();
    history.flush();
    expect(history.urlsBelow()).toEqual(['/', '/']);
    history.back();
    expect(history.urlsBelow()).toEqual(['/']);
    expect(reopened).not.toHaveBeenCalled();
  });

  it('clears the hash entry under a layer that stays open', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    const drawer = vi.fn();
    stack.open(drawer, DRAWER);
    history.hashNavigation('/#/settings/spark');
    const release = stack.open(() => undefined, SETTINGS);
    history.clearState('/');
    release();
    history.flush();
    expect(history.urlsBelow()).toEqual(['/', '/', '/', '/']);
    history.back();
    expect(drawer).toHaveBeenCalledOnce();
  });

  it('takes its entry back when a layer closes another way', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    const close = vi.fn();
    const release = stack.open(close, SHEET);
    release();
    history.flush();
    expect(history.position()).toBe(0);
    expect(close).not.toHaveBeenCalled();
    release();
    history.flush();
    expect(history.position()).toBe(0);
  });

  it('does not grow history when layers open and close many times', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    stack.open(() => undefined, CHAT);
    for (let round = 0; round < 5; round += 1) {
      stack.open(() => undefined, SHEET)();
      history.flush();
    }
    expect(history.length()).toBe(2);
    expect(history.position()).toBe(1);
  });

  it('keeps one entry when a layer is replaced before the traversal lands', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    const first = vi.fn();
    const second = vi.fn();
    stack.open(first, SHEET)();
    stack.open(second, SHEET);
    history.flush();
    expect(history.position()).toBe(1);
    expect(first).not.toHaveBeenCalled();
    history.back();
    expect(second).toHaveBeenCalledOnce();
    expect(history.position()).toBe(0);
  });

  it('steps back off its spent entry when forward reaches it', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    const close = vi.fn();
    stack.open(close, SHEET);
    history.back();
    history.forward();
    history.flush();
    expect(history.position()).toBe(0);
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('close watcher back stack', () => {
  function fakeWatchers() {
    const live: Array<{ onclose: (() => void) | null; destroy: () => void }> = [];
    const watch = () => {
      const watcher = {
        onclose: null as (() => void) | null,
        destroy: () => {
          live.splice(live.indexOf(watcher), 1);
        },
      };
      live.push(watcher);
      return watcher;
    };
    const back = () => {
      const newest = live.pop();
      newest?.onclose?.();
    };
    return { watch, back, count: () => live.length };
  }

  it('closes the top-ranked layer whichever watcher the browser fires', () => {
    const watchers = fakeWatchers();
    const stack = createWatcherStack(watchers.watch);
    const closed: string[] = [];
    const chat = () => closed.push('chat');
    const leaveChat = stack.open(chat, CHAT);
    stack.open(() => closed.push('drawer'), DRAWER);
    leaveChat();
    stack.open(chat, CHAT);
    watchers.back();
    expect(closed).toEqual(['drawer']);
    watchers.back();
    expect(closed).toEqual(['drawer', 'chat']);
    expect(watchers.count()).toBe(0);
  });

  it('destroys one watcher when a layer closes another way', () => {
    const watchers = fakeWatchers();
    const stack = createWatcherStack(watchers.watch);
    const close = vi.fn();
    const release = stack.open(close, SHEET);
    release();
    release();
    expect(watchers.count()).toBe(0);
    expect(close).not.toHaveBeenCalled();
  });
});
