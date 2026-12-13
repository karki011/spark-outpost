// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { TeammateView } from '@spark-outpost/contracts';
import { SparkStatePill, SparkWorkingIn } from './SparkNow.tsx';
import { sparkView, work } from './spark-test-support.ts';

const chat = vi.hoisted(() => ({ opened: [] as string[] }));

vi.mock('../app/chat-request.ts', () => ({
  requestChat: (conversationId: string) => chat.opened.push(conversationId),
}));

function show(spark: TeammateView) {
  render(
    <>
      <SparkStatePill spark={spark} />
      <SparkWorkingIn spark={spark} />
    </>,
  );
  return screen.getByRole('region', { name: 'Working in' });
}

const rowsIn = (region: HTMLElement) => within(region).queryAllByRole('listitem');
const many = (count: number) => Array.from({ length: count }, (_, index) => work(index));

afterEach(() => {
  cleanup();
  chat.opened.length = 0;
});

it('an idle Spark shows Idle and that nothing is running', () => {
  const region = show(sparkView('Pip'));

  expect(screen.getByText('Idle')).toBeTruthy();
  expect(within(region).getByText('0 running')).toBeTruthy();
  expect(within(region).getByText(/^Nothing running\./)).toBeTruthy();
  expect(rowsIn(region)).toHaveLength(0);
});

it('a Spark working in two places lists both, each with its kind and a way to open it', () => {
  const places = [
    work(1, { conversationTitle: 'Fix the crash' }),
    work(2, { conversationTitle: 'Nightly', kind: 'check', workflowName: 'Morning check' }),
  ];
  const region = show(sparkView('Pip', { state: 'working', running: 2, workingIn: places }));

  expect(screen.getByText('Working · 2 running')).toBeTruthy();
  const rows = rowsIn(region);
  expect(rows.map((row) => row.querySelector('b')?.textContent)).toEqual([
    'Fix the crash',
    'Nightly',
  ]);
  expect(within(rows[0]!).getByText('Chat · spark-outpost')).toBeTruthy();
  expect(within(rows[1]!).getByText('Scheduled check: Morning check · spark-outpost')).toBeTruthy();

  fireEvent.click(within(region).getByRole('button', { name: 'Open the chat Nightly' }));
  expect(chat.opened).toEqual([places[1]!.conversationId]);
});

it('needs you with two running keeps both counts', () => {
  const region = show(
    sparkView('Pip', { state: 'needs_you', needsYou: 2, running: 2, workingIn: many(2) }),
  );

  expect(screen.getByText('Needs you · 2 running')).toBeTruthy();
  expect(within(region).getByText('2 items are waiting for you')).toBeTruthy();
  expect(rowsIn(region)).toHaveLength(2);
});

it('more than 20 running lists 20 and counts them all', () => {
  const region = show(sparkView('Pip', { state: 'working', running: 23, workingIn: many(20) }));

  expect(screen.getByText('Working · 23 running')).toBeTruthy();
  expect(within(region).getByText('23 running')).toBeTruthy();
  expect(rowsIn(region)).toHaveLength(20);
  expect(within(region).getByText('and 3 more')).toBeTruthy();
});
