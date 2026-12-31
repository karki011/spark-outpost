import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isGatedProvider,
  pastedSecretKinds,
  type PolishResult,
  type ProviderId,
} from '@spark-outpost/contracts';
import { createPolishApi } from '../../../api/polish.ts';
import { usePlaceApi } from '../../../places/PlaceScope.tsx';
import { applyEdit } from '../markdown/apply-edit.ts';

export type PolishState =
  | { phase: 'idle' }
  | { phase: 'working'; from: string }
  | { phase: 'ready'; from: string; result: PolishResult }
  | { phase: 'failed'; message: string };

const IDLE: PolishState = { phase: 'idle' };

export function secretMessage(kinds: readonly string[]): string {
  return `Your draft looks like it holds a secret (${kinds.join(', ')}), so Polish won't send it. Remove it, then polish again.`;
}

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
  const polishApi = usePlaceApi(createPolishApi);
  const [state, setState] = useState<PolishState>(IDLE);
  const [seenDraft, setSeenDraft] = useState(draft);
  const [again, setAgain] = useState(false);
  const running = useRef<AbortController | null>(null);
  const runningFrom = useRef<string | null>(null);
  if (draft !== seenDraft) {
    setSeenDraft(draft);
    if (state.phase === 'ready') setAgain(true);
    if (draft.trim() === '') setAgain(false);
    if (state.phase !== 'idle') setState(IDLE);
  }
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

  const editInstead = useCallback(() => {
    if (state.phase === 'ready') setAgain(true);
    close();
  }, [close, state.phase]);

  const start = useCallback(() => {
    if (!canPolish || !isGatedProvider(provider)) return;
    stop();
    setAgain(false);
    const secrets = pastedSecretKinds(draft);
    if (secrets.length > 0) {
      setState({ phase: 'failed', message: secretMessage(secrets) });
      return;
    }
    const controller = new AbortController();
    running.current = controller;
    runningFrom.current = draft;
    const from = draft;
    setState({ phase: 'working', from });
    polishApi
      .polish({ provider, draft: from }, controller.signal)
      .then((result) => {
        if (running.current === controller) setState({ phase: 'ready', from, result });
      })
      .catch((error: unknown) => {
        if (running.current !== controller && running.current !== null) return;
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
  }, [canPolish, draft, polishApi, provider, stop]);

  const use = useCallback(() => {
    if (state.phase !== 'ready') return;
    const textarea = input.current;
    const text = state.result.text;
    setState(IDLE);
    setAgain(false);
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

  useEffect(() => {
    if (running.current && runningFrom.current !== draft) stop();
  }, [draft, stop]);

  useEffect(() => stop, [stop]);

  return { state, again, canPolish, start, stop: close, editInstead, use };
}

export type Polish = ReturnType<typeof usePolish>;
