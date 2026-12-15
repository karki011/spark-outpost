// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ThreadStatusWord } from './ThreadStatusWord.tsx';

it('keeps the Working label while replacing the animated icon only when requested', () => {
  const view = render(<ThreadStatusWord status="working" staticWorking />);
  expect(view.container.textContent).toBe('Working');
  expect(view.container.querySelector('.sub-status-dot')?.getAttribute('aria-hidden')).toBe('true');
  expect(view.container.querySelector('svg')).toBeNull();

  view.rerender(<ThreadStatusWord status="working" />);
  expect(view.container.querySelector('svg')).not.toBeNull();
  view.rerender(<ThreadStatusWord status="done" staticWorking />);
  expect(view.container.querySelector('.sub-status-check')).not.toBeNull();
});
