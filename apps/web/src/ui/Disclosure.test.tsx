// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Disclosure } from './Disclosure.tsx';

afterEach(cleanup);

const fold = (attention: boolean | string) => (
  <Disclosure title="Review" attention={attention}>
    <p>Body</p>
  </Disclosure>
);

const toggle = () => screen.getByRole('button', { name: /Review/ });

describe('Disclosure', () => {
  it('opens again for a new error after the user folded it', () => {
    const { rerender } = render(fold(true));
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    rerender(fold('Review failed to start'));
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });

  it('stays folded while nothing new needs attention', () => {
    const { rerender } = render(fold(true));
    fireEvent.click(toggle());
    rerender(fold(true));
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });
});
