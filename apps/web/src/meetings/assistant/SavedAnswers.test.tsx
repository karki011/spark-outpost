// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { meeting, mockFetch, newClient } from '../meetings-test-support.tsx';
import { SavedAnswers } from './SavedAnswers.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('keeps recorded Q&A collapsed and separate from chat and lists newest first', async () => {
  const ended = meeting();
  mockFetch(({ path }) =>
    path === `/meetings/${ended.id}/answers`
      ? [
          { id: '1', question: 'Who?', answer: 'Maya', createdAt: ended.startedAt },
          { id: '2', question: 'When?', answer: 'Monday', createdAt: '2026-11-10T10:01:00.000Z' },
        ]
      : undefined,
  );
  render(
    <QueryClientProvider client={newClient()}>
      <SavedAnswers meeting={ended} />
    </QueryClientProvider>,
  );
  const toggle = await screen.findByRole('button', { name: /Live Q&A/ });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('list')).toBeNull();
  fireEvent.click(toggle);
  const items = screen.getAllByRole('listitem');
  expect(items[0]?.textContent).toBe('1:00When?Monday');
  expect(items[1]?.textContent).toBe('0:00Who?Maya');
});
