// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@spark-outpost/contracts';
import { ProjectMenu } from './ProjectMenu.tsx';

afterEach(cleanup);

const anchor = { x: 10, y: 10, above: 0, focusBack: null };

function show(campConversationId: string | null) {
  const project = { id: 'p', name: 'shop', displayPath: '~/shop', campConversationId } as Project;
  render(
    <ProjectMenu
      project={project}
      anchor={anchor}
      onClose={vi.fn()}
      onNewThread={vi.fn()}
      onOpenCamp={vi.fn()}
      onRename={vi.fn()}
      onRemove={vi.fn()}
    />,
  );
}

describe('the camp options menu', () => {
  it('offers to open the camp conversation only before it exists', () => {
    show(null);
    expect(screen.getAllByRole('menuitem')[0]!.textContent).toBe('Open camp conversation');
  });

  it('names the camp conversation as the sidebar does once it exists', () => {
    show('c1');
    expect(screen.getAllByRole('menuitem')[0]!.textContent).toBe('Camp conversation');
  });

  it('says where the chats of a removed camp go', () => {
    show('c1');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove camp' }));
    expect(screen.getByRole('menu').textContent).toContain(
      'Remove shop? Its chats stay in the list with no camp. Nothing on disk is deleted.',
    );
  });
});
