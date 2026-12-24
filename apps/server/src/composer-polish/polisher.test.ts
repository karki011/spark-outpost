import { describe, expect, it, vi } from 'vitest';
import { createPolisher, fakePolishRunner, type PolishRunner } from './polisher.ts';

vi.mock('../delegation-tiers/load.ts', () => ({
  delegationModelsFor: async () => [
    { tier: 'light', id: 'haiku', label: 'Haiku 4.5', name: 'haiku', chosen: false },
    { tier: 'medium', id: 'sonnet', label: 'Sonnet 5.5', name: 'sonnet', chosen: false },
  ],
}));

const base = { db: {} as never, workspaceId: 'w', secrets: { get: async () => null } };
const request = { provider: 'claude' as const, draft: 'fix it' };

function hanging(killed: string[]): PolishRunner {
  return (_definition, _prompt, options) =>
    new Promise((_, reject) => {
      const kill = () =>
        setTimeout(() => {
          killed.push('agent');
          reject(new Error('stopped'));
        }, 20);
      if (options.signal.aborted) kill();
      else options.signal.addEventListener('abort', kill);
    });
}

describe('polisher', () => {
  it('asks for the Medium model and names it in the result', async () => {
    const run = vi.fn<PolishRunner>(async (_definition, prompt) => {
      const fence = /<prompt-([0-9a-f]+)>/.exec(prompt)?.[1] ?? '';
      return {
        text: `<prompt-${fence}>Fix the login.</prompt-${fence}><questions-${fence}>- Which login?</questions-${fence}>`,
        model: 'sonnet',
      };
    });
    const polisher = createPolisher({ ...base, run });
    const result = await polisher.polish(request, new AbortController().signal);
    expect(run.mock.calls[0]?.[2].model).toBe('sonnet');
    expect(result).toMatchObject({
      text: 'Fix the login.',
      questions: ['Which login?'],
      model: 'Sonnet 5.5',
    });
    expect(polisher.running()).toBe(0);
  });

  it('stops the run when the request goes away', async () => {
    const killed: string[] = [];
    const polisher = createPolisher({ ...base, run: hanging(killed) });
    const gone = new AbortController();
    const running = polisher.polish(request, gone.signal);
    await Promise.resolve();
    gone.abort();
    await expect(running).rejects.toThrow('stopped');
    expect(killed).toEqual(['agent']);
    expect(polisher.running()).toBe(0);
  });

  it('waits for every run to end when Spark shuts down', async () => {
    const killed: string[] = [];
    const polisher = createPolisher({ ...base, run: hanging(killed) });
    const runs = [1, 2].map(() =>
      polisher.polish(request, new AbortController().signal).catch(() => undefined),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(polisher.running()).toBe(2);
    await polisher.stopAll();
    expect(killed).toEqual(['agent', 'agent']);
    await Promise.all(runs);
  });

  it('refuses new polishes once Spark is shutting down', async () => {
    const run = vi.fn<PolishRunner>();
    const polisher = createPolisher({ ...base, run });
    await polisher.stopAll();
    await expect(polisher.polish(request, new AbortController().signal)).rejects.toThrow(
      'shutting down',
    );
    expect(run).not.toHaveBeenCalled();
  });

  it('echoes the draft in the fake runner used by browser tests', async () => {
    const polisher = createPolisher({ ...base, run: fakePolishRunner });
    const result = await polisher.polish(request, new AbortController().signal);
    expect(result.text).toBe('Polished: fix it');
  });
});

it('answers aside with the lightweight model and isolates the main chat from the question', async () => {
  const run = vi.fn<PolishRunner>(async () => ({
    text: 'Redis expires sessions.',
    model: 'haiku',
  }));
  const polisher = createPolisher({ ...base, run });
  const answer = await polisher.aside(
    {
      provider: 'claude',
      context: [{ role: 'user', content: 'Use Redis' }],
      history: [{ role: 'assistant', content: 'It stores sessions.' }],
      question: 'Why?',
    },
    new AbortController().signal,
  );
  expect(answer).toBe('Redis expires sessions.');
  const [definition, prompt, options] = run.mock.calls[0]!;
  expect(definition.id).toBe('claude');
  expect(options.model).toBe('haiku');
  expect(prompt).toContain('Use Redis');
  expect(prompt).toContain('It stores sessions.');
  expect(prompt).toContain('Why?');
  expect(polisher.running()).toBe(0);
});

it('redacts secrets in the recent chat and earlier answers instead of refusing the question', async () => {
  const run = vi.fn<PolishRunner>(async () => ({ text: 'Rotate it.', model: 'haiku' }));
  const polisher = createPolisher({ ...base, run });
  await polisher.aside(
    {
      provider: 'claude',
      context: [{ role: 'user', content: 'Use ghp_abcdefghijklmnopqrstuvwxyz0123 to deploy' }],
      history: [
        { role: 'assistant', content: 'Try postgres://app:hunter2secret@db.example.com/x' },
      ],
      question: 'What next?',
    },
    new AbortController().signal,
  );
  const prompt = run.mock.calls[0]![1];
  expect(prompt).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123');
  expect(prompt).not.toContain('hunter2secret');
  expect(prompt).toContain('to deploy');
  expect(prompt).toContain('db.example.com/x');
});
