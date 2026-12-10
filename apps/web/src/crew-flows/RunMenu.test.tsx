// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { RunMenu } from './RunMenu.tsx';
import { RUN_NOW_NOTE } from './run-model.ts';

afterEach(cleanup);

describe('RunMenu', () => {
  it('says before you choose that running now gives the steps no tools', () => {
    render(
      <RunMenu
        items={[{ id: 'now', label: 'Run now', onSelect: () => {} }]}
        disabled={false}
        reason={null}
        note={RUN_NOW_NOTE}
      />,
    );
    expect(screen.queryByText(RUN_NOW_NOTE)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(screen.getByRole('menu', { name: 'Run' }).textContent).toContain(
      'new chat with no project, so its steps get no tools',
    );
  });
});
