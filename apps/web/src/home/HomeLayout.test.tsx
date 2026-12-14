// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HomeLayout } from './HomeLayout.tsx';
import { homeSession, resetHomeSession } from './home-session.ts';

beforeEach(resetHomeSession);
afterEach(cleanup);

function Harness() {
  const [needs, setNeeds] = useState(false);
  return (
    <HomeLayout
      entering={false}
      loading={false}
      strip={<nav aria-label="Strip" />}
      side={<h1 id="home-title">Nova</h1>}
      box={<input aria-label="Message" />}
      foot={
        <button type="button" onClick={() => setNeeds(!needs)}>
          Toggle needs
        </button>
      }
    >
      {needs && <section aria-label="Needs you">A waiting card</section>}
      <p>Working now</p>
    </HomeLayout>
  );
}

describe('HomeLayout', () => {
  it('keeps the message box, its draft and its focus when Needs you appears and goes', () => {
    render(<Harness />);
    const input = screen.getByLabelText('Message') as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: 'half a thought' } });

    fireEvent.click(screen.getByRole('button', { name: 'Toggle needs' }));
    expect(screen.getByLabelText('Needs you')).toBeTruthy();
    expect(screen.getByLabelText('Message')).toBe(input);
    expect(input.value).toBe('half a thought');

    input.focus();
    fireEvent.click(screen.getByRole('button', { name: 'Toggle needs' }));
    expect(screen.queryByLabelText('Needs you')).toBeNull();
    expect(screen.getByLabelText('Message')).toBe(input);
    expect(document.activeElement).toBe(input);
  });

  it('puts the strip first, then the message box, what needs you, and the assistant’s card', () => {
    const { container } = render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Toggle needs' }));
    const order = [...container.querySelectorAll('nav, h1, section, input, p')].map((node) =>
      node.tagName.toLowerCase(),
    );
    expect(order).toEqual(['nav', 'input', 'section', 'p', 'h1']);
  });

  it('remembers how far Home was scrolled and returns there', () => {
    const first = render(<Harness />);
    const scroller = first.container.querySelector('.home') as HTMLElement;
    scroller.scrollTop = 340;
    fireEvent.scroll(scroller);
    expect(homeSession().scrollTop).toBe(340);
    first.unmount();

    const second = render(<Harness />);

    expect((second.container.querySelector('.home') as HTMLElement).scrollTop).toBe(340);
  });
});
