// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CampLessonItem, CampMemoryAction } from '@spark-outpost/contracts';
import { serve, withClient } from '../memory-test-support.tsx';
import { uuid } from '../../sparks-page/spark-test-support.ts';
import { MAC } from '../../ui/shortcuts.ts';
import { CampLessons } from './CampLessons.tsx';

const camps = [
  { id: uuid(1), name: 'Web' },
  { id: uuid(2), name: 'API' },
];
const web = `/api/memory/camps/${uuid(1)}`;
const test = { kind: 'test', fingerprint: 'a'.repeat(64) } as const;
const lesson = {
  ...test,
  text: 'Use pnpm run test for tests.',
  evidence: 'package.json → scripts.test',
};

function show(initial: CampLessonItem['status'] | 'off', conflict = false) {
  let version = 100;
  let enabled = initial !== 'off';
  let status: CampLessonItem['status'] = initial === 'off' ? 'pending' : initial;
  const calls = serve(({ url, method, body }) => {
    if (url.endsWith('/memory/camps')) return { body: { camps } };
    if (!url.endsWith(web)) return { body: { revision: uuid(200), enabled: false, lessons: [] } };
    if (method === 'POST') {
      version++;
      const { action } = body as CampMemoryAction;
      if (conflict && version === 101) {
        enabled = false;
        return { status: 409, body: { error: 'Camp lessons changed.' } };
      }
      if (action === 'enable' || action === 'disable') enabled = action === 'enable';
      else if (action === 'remove' && status === 'stale')
        return { body: { revision: uuid(version), enabled, lessons: [] } };
      else status = action === 'keep' ? 'kept' : action === 'dismiss' ? 'dismissed' : 'pending';
    }
    return {
      body: { revision: uuid(version), enabled, lessons: enabled ? [{ ...lesson, status }] : [] },
    };
  });
  render(withClient(<CampLessons />).tree);
  return calls;
}

const button = (name: string) => screen.findByRole('button', { name });
const press = async (name: string) => fireEvent.click(await button(name));
const toggle = () => screen.findByRole('switch', { name: 'Use lessons in this camp' });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Camp lessons', () => {
  it('only loads expanded camps, keeps decisions scoped and hides disabled lessons', async () => {
    const calls = show('off');
    await button('Web');
    expect(calls.map(({ url }) => url)).toEqual(['/api/memory/camps']);
    await press('Web');
    expect((await toggle()).getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByText(lesson.text)).toBeNull();
    fireEvent.click(await toggle());
    expect(await screen.findByText(lesson.evidence)).toBeTruthy();
    await press('Dismiss');
    await press('Restore');
    await press('Keep');
    await press('Remove');
    await press('Cancel');
    expect(document.activeElement).toBe(await button('Remove'));
    await press('Remove');
    await press('Remove lesson');
    await button('Keep');
    fireEvent.click(await toggle());
    await waitFor(() => expect(screen.queryByText(lesson.text)).toBeNull());
    await press('API');
    expect((await button('Web')).getAttribute('aria-expanded')).toBe('false');
    expect((await toggle()).getAttribute('aria-checked')).toBe('false');
    expect(calls.filter((call) => call.method === 'POST')).toEqual(
      [
        { action: 'enable' },
        { ...test, action: 'dismiss' },
        { ...test, action: 'restore' },
        { ...test, action: 'keep' },
        { ...test, action: 'remove' },
        { action: 'disable' },
      ].map((body, index) => ({
        method: 'POST',
        url: web,
        body: { ...body, revision: uuid(100 + index) },
      })),
    );
  });

  it('cancels a slow verification before disabling lessons', async () => {
    const calls = show('kept');
    await press('Web');
    const control = await toggle();
    const fetch = globalThis.fetch;
    const events: string[] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      if (init.method === 'POST') {
        events.push('write');
        return fetch(url, init);
      }
      return new Promise<Response>((_, reject) => {
        init.signal?.addEventListener('abort', () => {
          events.push('aborted');
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });
    await press('Check again');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Remove' }).hasAttribute('disabled')).toBe(true),
    );
    expect(control.hasAttribute('disabled')).toBe(false);
    fireEvent.click(control);
    await waitFor(() => expect(control.getAttribute('aria-checked')).toBe('false'));
    expect(events).toEqual(['aborted', 'write']);
    expect(calls.at(-1)?.body).toEqual({ action: 'disable', revision: uuid(100) });
  });

  it('lets the user clear an unverifiable lesson only after confirmation', async () => {
    const calls = show('stale');
    await press('Web');
    expect(await screen.findByText(/Couldn’t verify/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Keep' })).toBeNull();
    await press('Remove');
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    await press('Remove lesson');
    const empty = await screen.findByText(/No lessons verified/);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.contains(empty)).toBe(true);
  });

  it('refreshes outdated state after a conflict and clears the error on recheck', async () => {
    const calls = show('pending', true);
    await press('Web');
    await press('Keep');
    expect((await screen.findByRole('alert')).textContent).toBe('Camp lessons changed.');
    expect((await toggle()).getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByText(lesson.text)).toBeNull();
    await press('Check again');
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    await waitFor(() => expect(screen.getByRole('switch').hasAttribute('disabled')).toBe(false));
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
    fireEvent.click(await toggle());
    await button('Keep');
    expect(calls.filter((call) => call.method === 'POST').map((call) => call.body)).toEqual([
      { ...test, action: 'keep', revision: uuid(100) },
      { action: 'enable', revision: uuid(101) },
    ]);
  });

  it('shows six of many camps, finds one by name with ⌘F and shows all on request', async () => {
    const many = Array.from({ length: 9 }, (_, index) => ({
      id: uuid(index + 1),
      name: `Camp ${index + 1}`,
    }));
    serve(() => ({ body: { camps: many } }));
    render(withClient(<CampLessons />).tree);
    const find = await screen.findByRole('searchbox', { name: 'Find a camp' });
    expect(screen.queryByRole('button', { name: 'Camp 7' })).toBeNull();
    fireEvent.keyDown(document.body, { code: 'KeyF', metaKey: MAC, ctrlKey: !MAC });
    expect(document.activeElement).toBe(find);
    fireEvent.change(find, { target: { value: 'camp 8' } });
    expect(screen.getAllByRole('button').map((item) => item.textContent)).toEqual(['Camp 8']);
    expect(screen.getByRole('status').textContent).toBe('1 of 9 camps');
    fireEvent.change(find, { target: { value: '' } });
    await press('Show all 9 camps');
    expect(await button('Camp 9')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show all 9 camps' })).toBeNull();
  });

  it('keeps the search clearable when a refresh leaves six camps', async () => {
    let count = 7;
    const camps = () =>
      Array.from({ length: count }, (_, index) => ({
        id: uuid(index + 1),
        name: `Camp ${index + 1}`,
      }));
    serve(() => ({ body: { camps: camps() } }));
    const { tree, client } = withClient(<CampLessons />);
    render(tree);
    const find = await screen.findByRole('searchbox', { name: 'Find a camp' });
    fireEvent.change(find, { target: { value: 'camp 7' } });
    count = 6;
    await client.invalidateQueries({ queryKey: ['camp-memory'] });
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('0 of 6 camps'));
    fireEvent.change(find, { target: { value: '' } });
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(6);
  });
});
