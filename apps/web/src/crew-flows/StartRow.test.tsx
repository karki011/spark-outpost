// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { StartRow } from './StartRow.tsx';

afterEach(cleanup);

const row = (checked: boolean, keepOpen?: boolean) =>
  render(
    <ul>
      <StartRow
        label="On a schedule"
        hint="Off"
        checked={checked}
        onChange={() => {}}
        {...(keepOpen === undefined ? {} : { keepOpen })}
      >
        <input aria-label="Every" />
      </StartRow>
    </ul>,
  );

describe('StartRow', () => {
  it('shows its settings only while it is on', () => {
    row(false);
    expect(screen.queryByLabelText('Every')).toBeNull();
    cleanup();
    row(true);
    expect(screen.getByLabelText('Every')).toBeTruthy();
  });

  it('keeps its settings reachable while they need fixing, even when off', () => {
    row(false, true);
    expect(screen.getByLabelText('Every')).toBeTruthy();
  });
});
