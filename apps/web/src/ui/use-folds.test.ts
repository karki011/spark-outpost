// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useFolds } from './use-folds.ts';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('a stored fold', () => {
  it('takes each item’s own default until it is toggled', () => {
    const { result } = renderHook(() => useFolds('chat-1'));
    expect(result.current.isOpen('a', true)).toBe(true);
    expect(result.current.isOpen('b', false)).toBe(false);
    act(() => result.current.toggle('a', true));
    expect(result.current.isOpen('a', true)).toBe(false);
    expect(result.current.isOpen('b', false)).toBe(false);
  });

  it('keeps one chat’s choice apart from another’s', () => {
    const first = renderHook(() => useFolds('chat-1'));
    act(() => first.result.current.toggle('a', false));
    const second = renderHook(() => useFolds('chat-2'));
    expect(second.result.current.isOpen('a', false)).toBe(false);
    expect(renderHook(() => useFolds('chat-1')).result.current.isOpen('a', false)).toBe(true);
  });

  it('does not lose another fold’s stored choice', () => {
    const links = renderHook(() => useFolds('chat-1'));
    const adopt = renderHook(() => useFolds('chat-1'));
    act(() => links.result.current.toggle('pull', false));
    act(() => adopt.result.current.toggle('adopt', false));
    const fresh = renderHook(() => useFolds('chat-1'));
    expect(fresh.result.current.isOpen('pull', false)).toBe(true);
    expect(fresh.result.current.isOpen('adopt', false)).toBe(true);
  });

  it('ignores stored rubbish', () => {
    localStorage.setItem('spark-outpost.panel-folds', '["nope"]');
    const { result } = renderHook(() => useFolds('chat-1'));
    expect(result.current.isOpen('a', true)).toBe(true);
  });
});
