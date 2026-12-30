// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OutsideChangeView, SparkRules } from '@spark-outpost/contracts';
import { RulesOutsideNotice } from './RulesOutsideNotice.tsx';

const RULES: SparkRules = { rows: [], ghAllowed: [], unused: [], problems: [], malformed: false };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function server() {
  const sent: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify(RULES), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return sent;
}

function review(change: OutsideChangeView) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RulesOutsideNotice change={change} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
}

const useFile = () => screen.getByRole('button', { name: 'Use the changed file' });

describe('reviewing a rules file changed outside Spark', () => {
  it('says the file turns Never ask on and confirms before using it', async () => {
    const sent = server();
    review({ fileHash: 'h1', added: [], removed: [], neverAsk: 'on' });
    expect(screen.getByText(/The file turns Never ask on/)).toBeTruthy();
    expect(screen.queryByText(/No rule changed/)).toBeNull();
    fireEvent.click(useFile());
    const dialog = screen.getByRole('alertdialog', { name: 'Never ask?' });
    expect(dialog.textContent).toContain('Deletes outside the camp folders');
    expect(sent).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn on Never ask' }));
    await waitFor(() => expect(sent).toEqual([{ keep: 'file', fileHash: 'h1' }]));
  });

  it('uses nothing when the confirmation is cancelled', () => {
    const sent = server();
    review({ fileHash: 'h1', added: [], removed: [], neverAsk: 'on' });
    fireEvent.click(useFile());
    const dialog = screen.getByRole('alertdialog', { name: 'Never ask?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(sent).toEqual([]);
  });

  it('uses a file that turns Never ask off without a confirmation', async () => {
    const sent = server();
    review({ fileHash: 'h2', added: [], removed: [], neverAsk: 'off' });
    expect(screen.getByText('The file turns Never ask off.')).toBeTruthy();
    fireEvent.click(useFile());
    await waitFor(() => expect(sent).toEqual([{ keep: 'file', fileHash: 'h2' }]));
  });

  it('says only the text changed when neither a rule nor Never ask did', () => {
    server();
    review({ fileHash: 'h3', added: [], removed: [] });
    expect(screen.getByText(/No rule changed/)).toBeTruthy();
  });
});
