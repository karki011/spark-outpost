import { focusManager, type QueryClient } from '@tanstack/react-query';
import { DEPLOYMENT_META_NAME } from '@spark-outpost/contracts';
import { ApiError } from '../api/client.ts';
import { sparkRunKeys } from '../spark-run/spark-run-api.ts';
import { hostedKeys, signInPathFor } from './hosted-api.ts';

const REFRESH_MS = 15_000;
const FOCUS_EVENTS = ['focus', 'blur', 'visibilitychange'] as const;

export function isHostedPage(): boolean {
  const meta = document.querySelector(`meta[name="${DEPLOYMENT_META_NAME}"]`);
  return meta?.getAttribute('content') === 'hosted';
}

function windowFocused(): boolean {
  return document.visibilityState !== 'hidden' && document.hasFocus();
}

function followWindowFocus(): void {
  focusManager.setEventListener((setFocused) => {
    const update = () => setFocused(windowFocused());
    for (const name of FOCUS_EVENTS) window.addEventListener(name, update);
    update();
    return () => {
      for (const name of FOCUS_EVENTS) window.removeEventListener(name, update);
    };
  });
}

function signInOnRefusal(error: unknown, signIn: () => void): void {
  if (error instanceof ApiError && error.status === 401) signIn();
}

export function configureHostedQueries(
  client: QueryClient,
  signIn: () => void = () => window.location.assign(signInPathFor(window.location.pathname)),
): void {
  followWindowFocus();
  const polling = { staleTime: REFRESH_MS, refetchInterval: REFRESH_MS };
  client.setQueryDefaults(sparkRunKeys.all, polling);
  client.setQueryDefaults(hostedKeys.me, polling);
  client.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'error') {
      signInOnRefusal(event.action.error, signIn);
    }
  });
  client.getMutationCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'error') {
      signInOnRefusal(event.action.error, signIn);
    }
  });
}
