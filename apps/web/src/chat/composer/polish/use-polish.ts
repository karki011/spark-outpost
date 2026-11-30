import { useCallback, useEffect, useRef, useState } from 'react';
import type { PolishResult, ProviderId } from '@spark-outpost/contracts';
import { polishApi } from '../../../api/polish.ts';
import { applyEdit } from '../markdown/apply-edit.ts';

export type PolishState =
  | { phase: 'idle' }
  | { phase: 'working'; from: string }
  | { phase: 'ready'; from: string; result: PolishResult }
  | { phase: 'failed'; message: string };

const IDLE: PolishState = { phase: 'idle' };

export function isPolishKey(event: KeyboardEvent): boolean {
  return (
    event.ctrlKey &&
    event.metaKey &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'p'
  );
}

export function usePolish(
  draft: string,
  provider: ProviderId | null,
  input: React.RefObject<HTMLTextAreaElement | null>,
) {
  const [state, setState] = useState<PolishState>({ phase: 'idle' });
  const running = useRef<AbortController | null>(null);
  const canPolish = provider !== null && draft.trim().length > 0;

  const stop = useCallback(() => {
    running.current?.abort();
    running.current = null;
  }, []);

  const close = useCallback(() => {
    stop();
    setState(IDLE);
    input.current?.focus({ preventScroll: true });
  }, [input, stop]);

  const start = useCallback(() => {
    if (!canPolish || provider === null) return;
    stop();
    const controller = new AbortController();
    running.current = controller;
    const from = draft;
    setState({ phase: 'working', from });
    polishApi
      .polish({ provider, draft: from }, controller.signal)
      .then((result) => {
        if (running.current === controller) setState({ phase: 'ready', from, result });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          setState((now) => (now.phase === 'working' && now.from === from ? IDLE : now));
          return;
        }
        const message = error instanceof Error ? error.message : 'Polish failed.';
        setState({ phase: 'failed', message });
      })
      .finally(() => {
        if (running.current === controller) running.current = null;
      });
  }, [canPolish, draft, provider, stop]);

  const use = useCallback(() => {
    if (state.phase !== 'ready') return;
    const textarea = input.current;
    const text = state.result.text;
    setState(IDLE);
    if (!textarea) return;
    const end = textarea.value.length;
    applyEdit(textarea, {
      start: 0,
      end,
      insert: text,
      selectStart: text.length,
      selectEnd: text.length,
    });
  }, [input, state]);

  const from = state.phase === 'working' || state.phase === 'ready' ? state.from : null;
  const stale = from !== null && draft !== from;
  useEffect(() => {
    if (stale) stop();
  }, [stale, stop]);

  useEffect(() => stop, [stop]);

  return { state: stale ? IDLE : state, canPolish, start, stop: close, use };
}

export type Polish = ReturnType<typeof usePolish>;
