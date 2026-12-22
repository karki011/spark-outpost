// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BROWSER_FIND_MAX } from '@spark-outpost/contracts';
import { nextFindRequest } from '../ui/find-request.ts';
import { FindBar } from './FindBar.tsx';

afterEach(cleanup);

function setup() {
  const finder = { send: vi.fn(), onFound: () => undefined };
  const onClose = () => undefined;
  let request = nextFindRequest(null, 'open');
  const view = render(<FindBar finder={finder} tabId="t1" request={request} onClose={onClose} />);
  const ask = (kind: Parameters<typeof nextFindRequest>[1], text?: string) => {
    request = nextFindRequest(request, kind, text);
    finder.send.mockClear();
    view.rerender(<FindBar finder={finder} tabId="t1" request={request} onClose={onClose} />);
    return finder.send.mock.calls.map(([command]) => command);
  };
  return { ask };
}

const input = () => screen.getByRole<HTMLInputElement>('searchbox', { name: 'Find in page' });
const find = (text: string, forward: boolean, next: boolean) => ({
  command: 'find',
  tabId: 't1',
  text,
  forward,
  next,
});

describe('the Browser find bar', () => {
  it('steps from the menu without taking focus from the page', () => {
    const { ask } = setup();
    expect(document.activeElement).toBe(input());
    fireEvent.change(input(), { target: { value: 'deploy' } });
    input().blur();
    expect(ask('next')).toEqual([find('deploy', true, true)]);
    expect(ask('previous')).toEqual([find('deploy', false, true)]);
    expect(document.activeElement).toBe(document.body);
  });

  it('asks for text when there is nothing to step to', () => {
    const { ask } = setup();
    input().blur();
    expect(ask('next')).toEqual([]);
    expect(document.activeElement).toBe(input());
  });

  it('finds the selection, cut to what the page accepts, without taking focus', () => {
    const { ask } = setup();
    input().blur();
    expect(ask('selection', 'rollout')).toEqual([find('rollout', true, false)]);
    expect(input().value).toBe('rollout');
    ask('selection', 'x'.repeat(BROWSER_FIND_MAX + 5));
    expect(input().value).toHaveLength(BROWSER_FIND_MAX);
    expect(document.activeElement).toBe(document.body);
  });
});
