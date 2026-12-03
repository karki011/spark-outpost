// @vitest-environment jsdom
import { focusManager, QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client.ts';
import { configureHostedQueries } from './deployment.ts';

function hostedClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const signIn = vi.fn();
  configureHostedQueries(client, signIn);
  return { client, signIn };
}

afterEach(() => {
  vi.restoreAllMocks();
  focusManager.setFocused(undefined);
});

describe('a hosted page', () => {
  it('goes to sign-in when any query or write is refused for want of a session', async () => {
    const { client, signIn } = hostedClient();
    await client
      .fetchQuery({
        queryKey: ['spark-run', 'board'],
        queryFn: () => Promise.reject(new ApiError(500, 'Broken.')),
      })
      .catch(() => null);
    expect(signIn).not.toHaveBeenCalled();
    await client
      .fetchQuery({
        queryKey: ['spark-run', 'board'],
        queryFn: () => Promise.reject(new ApiError(401, 'Sign in first.')),
      })
      .catch(() => null);
    expect(signIn).toHaveBeenCalledTimes(1);
    await client
      .getMutationCache()
      .build(client, { mutationFn: () => Promise.reject(new ApiError(401, 'Sign in first.')) })
      .execute(undefined)
      .catch(() => null);
    expect(signIn).toHaveBeenCalledTimes(2);
  });

  it('counts as focused only while its window has focus, and says so again on return', () => {
    hostedClient();
    const unsubscribe = focusManager.subscribe(() => undefined);
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    window.dispatchEvent(new Event('blur'));
    expect(focusManager.isFocused()).toBe(false);
    hasFocus.mockReturnValue(true);
    window.dispatchEvent(new Event('focus'));
    expect(focusManager.isFocused()).toBe(true);
    unsubscribe();
  });
});
