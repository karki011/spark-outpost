// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { TeammateView } from '@spark-outpost/contracts';
import { CrewSections } from './CrewSections.tsx';

function spark(name: string, section: string | null): TeammateView {
  return {
    id: `id-${name}`,
    name,
    role: '',
    face: { shape: 'round', color: 'sky' },
    faceAuto: true,
    provider: null,
    model: null,
    effort: null,
    agentMode: null,
    level: null,
    section,
    instructions: '',
    instructionsPath: null,
    projectIds: [],
    homeConversationId: null,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    state: 'idle',
    chatCount: 0,
    lastActivity: null,
    running: 0,
    needsYou: 0,
    needsYouKeys: [],
    workingIn: [],
    foundSomething: 0,
  };
}

function show(sparks: TeammateView[], onOpen = vi.fn()) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <CrewSections sparks={sparks} workflows={undefined} onOpen={onOpen} />
    </QueryClientProvider>,
  );
}

function namesIn(list: HTMLElement): string[] {
  return within(list)
    .getAllByRole('button')
    .map((button) => button.querySelector('b')?.textContent ?? '');
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it('shows one plain list with no headings while no Spark has a section', () => {
  show([spark('Pip', null), spark('Wren', null)]);

  expect(screen.queryByRole('heading')).toBeNull();
  expect(namesIn(screen.getByRole('list', { name: 'Your Sparks' }))).toEqual(['Pip', 'Wren']);
});

it('groups Sparks under headings ignoring case, in the order given, with No section last', () => {
  show([
    spark('Pip', 'Review'),
    spark('Wren', null),
    spark('Bolt', 'Docs'),
    spark('Ada', 'review'),
  ]);

  expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
    'Docs1',
    'Review2',
    'No section1',
  ]);
  expect(namesIn(screen.getByRole('list', { name: 'Sparks in Review' }))).toEqual(['Pip', 'Ada']);
  expect(namesIn(screen.getByRole('list', { name: 'Sparks in No section' }))).toEqual(['Wren']);
});

it('collapses a section from its heading and remembers it', () => {
  const sparks = [spark('Pip', 'Review'), spark('Bolt', 'Docs')];
  const first = show(sparks);
  const toggle = screen.getByRole('button', { name: /^Review/ });
  expect(toggle.getAttribute('aria-expanded')).toBe('true');

  fireEvent.click(toggle);

  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('list', { name: 'Sparks in Review' })).toBeNull();
  expect(screen.getByRole('list', { name: 'Sparks in Docs' })).toBeTruthy();

  first.unmount();
  show(sparks);
  const again = screen.getByRole('button', { name: /^Review/ });
  expect(again.getAttribute('aria-expanded')).toBe('false');

  fireEvent.click(again);
  expect(namesIn(screen.getByRole('list', { name: 'Sparks in Review' }))).toEqual(['Pip']);
});

it('opens the Spark whose row is chosen inside a section', () => {
  const onOpen = vi.fn();
  show([spark('Pip', 'Review')], onOpen);

  fireEvent.click(screen.getByRole('button', { name: /^Open Pip/ }));

  expect(onOpen).toHaveBeenCalledWith('id-Pip');
});

it('counts each workflow once even when the same Spark works in several stages', () => {
  const pip = spark('Pip', 'Review');
  const step = { sparkId: pip.id, workflowId: null, stepId: 'check' };
  const workflow = {
    id: 'review',
    name: 'Review',
    problems: 0,
    stages: [[step], [{ ...step, stepId: 'verify' }]],
  };
  render(
    <CrewSections sparks={[pip, spark('Bolt', null)]} workflows={[workflow]} onOpen={vi.fn()} />,
  );
  expect(screen.getByRole('button', { name: /^Open Pip/ }).textContent).toContain('1 workflow');
  expect(screen.getByRole('button', { name: /^Open Bolt/ }).textContent).toContain('0 workflows');
});
