// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useFocusOnOpen } from './use-focus-on-open.ts';

afterEach(cleanup);

function Pane({ enabled }: { enabled: boolean }) {
  const heading = useFocusOnOpen<HTMLHeadingElement>(enabled);
  return (
    <h3 ref={heading} tabIndex={-1}>
      Ticket
    </h3>
  );
}

describe('useFocusOnOpen', () => {
  it('takes focus when the control that opened the pane is gone', () => {
    render(<Pane enabled />);
    expect(document.activeElement?.textContent).toBe('Ticket');
  });

  it('leaves focus where the user moved it while the ticket loaded', () => {
    const search = document.createElement('input');
    document.body.append(search);
    search.focus();
    render(<Pane enabled />);
    expect(document.activeElement).toBe(search);
    search.remove();
  });

  it('does nothing for a ticket picked from the list', () => {
    render(<Pane enabled={false} />);
    expect(document.activeElement).toBe(document.body);
  });
});
