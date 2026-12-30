import { describe, expect, it, vi } from 'vitest';
import { createHistoryStack, createWatcherStack, type HistoryHost } from './back-stack.ts';

function fakeHistory() {
  const entries = [0];
  let at = 0;
  let pop: () => void = () => undefined;
  const queued: Array<() => void> = [];
  const traverse = (delta: number) => {
    at = Math.max(0, Math.min(entries.length - 1, at + delta));
    pop();
  };
  const host: HistoryHost = {
    depth: () => entries[at]!,
    push: (depth) => {
      entries.length = at + 1;
      entries.push(depth);
      at += 1;
    },
    go: (delta) => {
      queued.push(() => traverse(delta));
    },
    onPop: (listener) => {
      pop = listener;
    },
  };
  return {
    host,
    back: () => traverse(-1),
    forward: () => traverse(1),
    navigate: () => host.push(0),
    flush: () => {
      while (queued.length) queued.shift()!();
    },
    length: () => entries.length,
    position: () => at,
  };
}

describe('history back stack', () => {
  it('closes the top layer on back and stays one entry above the start for the next', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    const drawer = vi.fn();
    const sheet = vi.fn();
    stack.open(drawer);
    stack.open(sheet);
    expect(history.position()).toBe(2);
    history.back();
    expect(sheet).toHaveBeenCalledOnce();
    expect(drawer).not.toHaveBeenCalled();
    history.back();
    expect(drawer).toHaveBeenCalledOnce();
    expect(history.position()).toBe(0);
  });

  it('takes its entry back when a layer closes another way', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    const close = vi.fn();
    const release = stack.open(close);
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
    for (let round = 0; round < 5; round += 1) {
      stack.open(() => undefined)();
      history.flush();
    }
    expect(history.length()).toBe(2);
    expect(history.position()).toBe(0);
  });

  it('keeps one entry when a layer is replaced before the traversal lands', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    const first = vi.fn();
    const second = vi.fn();
    stack.open(first)();
    stack.open(second);
    history.flush();
    expect(history.position()).toBe(1);
    expect(first).not.toHaveBeenCalled();
    history.back();
    expect(second).toHaveBeenCalledOnce();
    expect(history.position()).toBe(0);
  });

  it('closes every layer above the entry a long back lands on', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    const closed: string[] = [];
    stack.open(() => closed.push('chat'));
    stack.open(() => closed.push('drawer'));
    stack.open(() => closed.push('sheet'));
    history.host.go(-3);
    history.flush();
    expect(closed).toEqual(['sheet', 'drawer', 'chat']);
  });

  it('steps back off a stale entry reached with forward', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    const close = vi.fn();
    stack.open(close);
    history.back();
    history.forward();
    history.flush();
    expect(history.position()).toBe(0);
    expect(close).toHaveBeenCalledOnce();
  });

  it('leaves an entry made by another navigation alone', () => {
    const history = fakeHistory();
    const stack = createHistoryStack(history.host);
    const close = vi.fn();
    const release = stack.open(close);
    history.navigate();
    release();
    history.flush();
    expect(history.position()).toBe(2);
    expect(close).not.toHaveBeenCalled();
  });
});

describe('close watcher back stack', () => {
  it('gives each layer a watcher and destroys it when the layer closes another way', () => {
    const watchers: Array<{ onclose: (() => void) | null; destroy: () => void }> = [];
    const stack = createWatcherStack(() => {
      const watcher = { onclose: null, destroy: vi.fn() };
      watchers.push(watcher);
      return watcher;
    });
    const close = vi.fn();
    const release = stack.open(close);
    watchers[0]!.onclose?.();
    expect(close).toHaveBeenCalledOnce();
    release();
    expect(watchers[0]!.destroy).toHaveBeenCalledOnce();
    expect(watchers[0]!.onclose).toBeNull();
  });
});
