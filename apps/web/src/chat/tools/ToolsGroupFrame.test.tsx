// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { RailGroupsProvider, ToolsGroupFrame } from './ToolsGroupFrame.tsx';

afterEach(cleanup);

const rail = { isOpen: () => false, toggle: () => undefined };

function frame(summary: string | null) {
  render(
    <RailGroupsProvider value={rail}>
      <ToolsGroupFrame
        groupKey="mcp"
        kind="mcp"
        title="MCP servers"
        scope="this chat"
        summary={summary}
      >
        <p>Body</p>
      </ToolsGroupFrame>
    </RailGroupsProvider>,
  );
}

describe('a Tools group row in the Work panel', () => {
  it('is named by its title, scope and summary with no stray commas', () => {
    frame('None');
    expect(screen.getByRole('button', { name: 'MCP servers, this chat, None' })).toBeTruthy();
  });

  it('leaves out a missing summary', () => {
    frame(null);
    expect(screen.getByRole('button', { name: 'MCP servers, this chat' })).toBeTruthy();
  });
});
