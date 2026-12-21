// @vitest-environment jsdom
import { useEffect } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { emptySubagentRecord, type SubagentRow } from '@spark-outpost/contracts';
import { afterEach, expect, it, vi } from 'vitest';
import { AgentConversation } from './AgentConversation.tsx';
import { useChatAgents } from './use-chat-agents.ts';

afterEach(cleanup);

const rows: SubagentRow[] = ['a', 'b'].map((id) => ({
  ...emptySubagentRecord,
  id,
  name: 'Builder: push changes ' + id,
  task: 'Task ' + id,
  parentId: null,
  state: 'working',
  step: null,
  startedAt: null,
  endedAt: null,
}));

const panel = {
  setView: () => {
    throw Error('Opened work panel');
  },
};

function Chat({
  send,
  live = true,
}: {
  send: (text: string) => Promise<'direct' | 'relay'>;
  live?: boolean;
}) {
  const agents = useChatAgents();
  const { board } = agents;
  useEffect(() => {
    board.show({ runId: 'run', order: '1', rows, live, leadModel: null });
  }, [board, live]);
  return (
    <main className="main">
      {rows.map((row) => (
        <button
          type="button"
          key={row.id}
          onClick={() => agents.open(panel, vi.fn(), 'run', row.id)}
        >
          {row.id}
        </button>
      ))}
      <AgentConversation agents={agents} send={send} />
    </main>
  );
}

const button = (name: string) => screen.getByRole('button', { name });
const input = () => screen.getByRole<HTMLTextAreaElement>('textbox');
const draft = (value: string) => fireEvent.change(input(), { target: { value } });

it('restores drafts, scroll and focus across switches without opening Work', async () => {
  render(<Chat send={vi.fn()} />);
  button('a').focus();
  fireEvent.click(button('a'));
  expect(document.activeElement).toBe(button('Back to lead'));
  expect(screen.getByText('Task a')).toBeTruthy();
  const history = document.querySelector('.agent-history')!;
  Object.defineProperty(history, 'scrollHeight', { value: 800 });
  history.scrollTop = 125;
  fireEvent.scroll(history);
  draft('A draft');
  fireEvent.keyDown(input(), { key: 'Escape' });
  await waitFor(() => expect(document.activeElement).toBe(button('a')));
  fireEvent.click(button('b'));
  expect(input().value).toBe('');
  draft('B draft');
  fireEvent.click(button('Back to lead'));
  fireEvent.click(button('a'));
  expect(input().value).toBe('A draft');
  expect(document.querySelector('.agent-history')?.scrollTop).toBe(125);
});

it('routes to the exact worker without copying untrusted agent text and keeps failed drafts', async () => {
  const send = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue('direct');
  render(<Chat send={send} />);
  fireEvent.click(button('b'));
  draft('Try another test');
  fireEvent.keyDown(input(), { key: 'Enter', shiftKey: true });
  expect(send).not.toHaveBeenCalled();
  fireEvent.keyDown(input(), { key: 'Enter' });
  expect((await screen.findByRole('alert')).textContent).toBe('Offline');
  expect(input().value).toBe('Try another test');
  fireEvent.click(button('Send'));
  expect(await screen.findByText('You · Received by agent')).toBeTruthy();
  expect(send).toHaveBeenLastCalledWith('run', 'b', 'Try another test');
  expect(input().value).toBe('');
});

it('keeps the draft readable but prevents a stale request after the turn ends', () => {
  const send = vi.fn();
  const { rerender } = render(<Chat send={send} />);
  fireEvent.click(button('a'));
  draft('Keep this');
  rerender(<Chat send={send} live={false} />);
  expect(input().value).toBe('Keep this');
  expect(input().readOnly).toBe(true);
  fireEvent.keyDown(input(), { key: 'Enter' });
  expect(send).not.toHaveBeenCalled();
});

it('distinguishes a queued relay from a worker receipt', async () => {
  render(<Chat send={vi.fn().mockResolvedValue('relay')} />);
  fireEvent.click(button('a'));
  draft('Verify the fix');
  fireEvent.click(button('Send'));
  expect(await screen.findByText('You · Sent for relay')).toBeTruthy();
  expect(screen.queryByText(/Received by agent/)).toBeNull();
});
