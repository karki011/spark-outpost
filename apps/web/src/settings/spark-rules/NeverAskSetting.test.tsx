// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SparkRules } from '@spark-outpost/contracts';
import { NeverAskMark } from '../../chat/composer/NeverAskMark.tsx';
import { NeverAskSetting } from './NeverAskSetting.tsx';

const RULES: SparkRules = {
  rows: [],
  ghAllowed: [],
  unused: [],
  problems: [],
  malformed: false,
  neverAsk: false,
  neverAskOffered: true,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function server(rules: SparkRules) {
  const sent: { url: string; method: string; body: unknown }[] = [];
  let current = rules;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
      sent.push({ url: String(input), method, body });
      if (method === 'PUT') current = { ...current, neverAsk: (body as { on: boolean }).on };
      return new Response(JSON.stringify(current), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return sent;
}

function show(rules: SparkRules, editable = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <NeverAskSetting rules={rules} editable={editable} />
      <NeverAskMark />
    </QueryClientProvider>,
  );
}

const toggle = () => screen.getByRole('switch', { name: 'Never ask' });
const writes = (sent: ReturnType<typeof server>) => sent.filter((call) => call.method === 'PUT');

describe('Never ask in Settings', () => {
  it('asks once before turning on, saying what stops asking', async () => {
    const sent = server(RULES);
    show(RULES);
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle());
    const dialog = screen.getByRole('alertdialog', { name: 'Never ask?' });
    expect(dialog.textContent).toContain('Deletes outside the camp folders');
    expect(dialog.textContent).toContain('secret files');
    expect(dialog.textContent).toContain('pushes, force pushes and pull requests');
    expect(dialog.textContent).toContain('a web page or file the agent reads');
    expect(dialog.textContent).toContain('Your company’s rules');
    expect(writes(sent)).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn on Never ask' }));
    await waitFor(() =>
      expect(writes(sent)).toEqual([
        {
          url: expect.stringContaining('/spark-rules/never-ask'),
          method: 'PUT',
          body: { on: true },
        },
      ]),
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('changes nothing when the confirmation is cancelled, and returns focus to the switch', () => {
    const sent = server(RULES);
    show(RULES);
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(writes(sent)).toEqual([]);
    expect(document.activeElement).toBe(toggle());
  });

  it('turns off at once and says while on that your rules are not applied', async () => {
    const on = { ...RULES, neverAsk: true };
    const sent = server(on);
    show(on);
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(/Your own rules below are kept but not applied/)).toBeTruthy();
    fireEvent.click(toggle());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(writes(sent).map((call) => call.body)).toEqual([{ on: false }]));
  });

  it('cannot be changed where the rules cannot, and is absent where it is not offered', () => {
    server(RULES);
    show(RULES, false);
    expect((toggle() as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    show({ ...RULES, neverAskOffered: false });
    expect(screen.queryByRole('switch')).toBeNull();
  });
});

describe('the Never ask mark beside the mode', () => {
  it('shows an icon and the words while it is on', async () => {
    server({ ...RULES, neverAsk: true });
    show({ ...RULES, neverAsk: true });
    const mark = await screen.findByText('Never ask', { selector: '.never-ask-mark' });
    expect(mark.querySelector('svg')).toBeTruthy();
    expect(mark.getAttribute('role')).toBe('status');
  });

  it('shows nothing while it is off', async () => {
    const sent = server(RULES);
    show(RULES);
    await waitFor(() => expect(sent.length).toBeGreaterThan(0));
    expect(document.querySelector('.never-ask-mark')).toBeNull();
  });
});
