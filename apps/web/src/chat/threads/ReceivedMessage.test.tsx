// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ChatAsk } from '@spark-outpost/contracts';
import { SteeredAskLines } from './AskLines.tsx';
import { isLongMessage, ReceivedMessage } from './ReceivedMessage.tsx';

afterEach(cleanup);

const LEAD = '11111111-1111-4111-8111-111111111111';
const THREAD = '22222222-2222-4222-8222-222222222222';
const RUN = '33333333-3333-4333-8333-333333333333';
const LONG = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].join('\n\n');

function ask(fields: Partial<ChatAsk>): ChatAsk {
  return {
    id: '44444444-4444-4444-8444-444444444444',
    kind: 'message',
    from: { id: THREAD, title: 'Jotai 3' },
    fromRunId: null,
    to: { id: LEAD, title: 'Upgrade state library' },
    body: 'Jotai 3.1.1 is the only locked copy.',
    replyTo: null,
    state: null,
    deliveredAs: 'steer',
    runId: RUN,
    noReplyReason: null,
    report: null,
    suggestions: [],
    createdAt: '2026-12-30T10:00:00.000Z',
    settledAt: null,
    ...fields,
  } as ChatAsk;
}

describe('a message another chat sent into this turn', () => {
  it('says who sent it and that it is not the user’s, with the text below', () => {
    render(
      <ReceivedMessage heading="From “Jotai 3”" body="Jotai 3.1.1 is the only locked copy." />,
    );

    const card = screen.getByRole('region', { name: 'From “Jotai 3”, not your message' });
    expect(card.textContent).toContain('From “Jotai 3” · not your message');
    expect(card.textContent).toContain('Jotai 3.1.1 is the only locked copy.');
    expect(screen.queryByRole('button')).toBeNull();
    expect(card.querySelector('.rcv-body')?.getAttribute('data-clipped')).toBe('false');
  });

  it('clips a long one and opens it in place with Show more', () => {
    render(<ReceivedMessage heading="From “Jotai 3”" body={LONG} />);

    const body = document.querySelector('.rcv-body')!;
    const more = screen.getByRole('button', { name: 'Show more' });
    expect(body.getAttribute('data-clipped')).toBe('true');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(more.getAttribute('aria-controls')).toBe(body.id);
    expect(body.textContent).toContain('Six');

    fireEvent.click(more);

    const less = screen.getByRole('button', { name: 'Show less' });
    expect(less).toBe(more);
    expect(less.getAttribute('aria-expanded')).toBe('true');
    expect(body.getAttribute('data-clipped')).toBe('false');
  });

  it('stays open when the text grows while the turn streams', () => {
    const { rerender } = render(<ReceivedMessage heading="From “Jotai 3”" body={LONG} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));

    rerender(<ReceivedMessage heading="From “Jotai 3”" body={`${LONG}\n\nSeven`} />);

    expect(screen.getByRole('button', { name: 'Show less' })).toBeTruthy();
    expect(document.querySelector('.rcv-body')?.getAttribute('data-clipped')).toBe('false');
  });

  it('calls more than five lines or 400 characters long', () => {
    expect(isLongMessage('a\nb\nc\nd\ne')).toBe(false);
    expect(isLongMessage('a\nb\nc\nd\ne\nf')).toBe(true);
    expect(isLongMessage('x'.repeat(400))).toBe(false);
    expect(isLongMessage('x'.repeat(401))).toBe(true);
  });

  it('draws a thread’s message, its reply and a no-reply notice as the same card', () => {
    const question = ask({ id: '55555555-5555-4555-8555-555555555555', state: 'no_reply' });
    const steered = [
      ask({}),
      ask({ id: '66666666-6666-4666-8666-666666666666', kind: 'reply', body: 'Port 4000.' }),
      ask({
        id: '77777777-7777-4777-8777-777777777777',
        kind: 'reply',
        replyTo: question.id,
        body: 'No reply: Its turn failed.',
      }),
    ];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SteeredAskLines steered={steered} asks={[question, ...steered]} onOpenChat={() => {}} />
      </QueryClientProvider>,
    );

    expect(screen.getAllByRole('region').map((card) => card.getAttribute('aria-label'))).toEqual([
      'From “Jotai 3”, not your message',
      'Reply from “Jotai 3”, not your message',
      'No reply from “Jotai 3”, not your message',
    ]);
    expect(screen.getByText('Its turn failed.')).toBeTruthy();
    expect(document.querySelector('details')).toBeNull();
  });
});
