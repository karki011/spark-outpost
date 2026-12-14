// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Project, TeammateView } from '@spark-outpost/contracts';
import { CAMP_LEADER_NOTE } from './CampLeaderMenu.tsx';
import { ProjectMenu } from './ProjectMenu.tsx';

afterEach(cleanup);

const anchor = { x: 10, y: 10, above: 0, focusBack: null };

const spark = (id: string, name: string, role: string) =>
  ({ id, name, role, face: { shape: 'sun', color: 'gold' } }) as TeammateView;

const JUNIPER = spark('j', 'Juniper', 'Tech lead');
const PIP = spark('p', 'Pip', '');

interface Shown {
  leader?: TeammateView | null;
  remote?: boolean;
  sparks?: TeammateView[];
}

function show(campConversationId: string | null, shown: Shown = {}) {
  const project = { id: 'p', name: 'shop', displayPath: '~/shop', campConversationId } as Project;
  const onLead = vi.fn();
  const onClose = vi.fn();
  render(
    <ProjectMenu
      project={project}
      anchor={anchor}
      leader={shown.leader ?? null}
      sparks={shown.sparks ?? [JUNIPER, PIP]}
      remote={shown.remote ?? false}
      onLead={onLead}
      onClose={onClose}
      onNewThread={vi.fn()}
      onOpenCamp={vi.fn()}
      onRename={vi.fn()}
      onRemove={vi.fn()}
    />,
  );
  return { onLead, onClose };
}

const leaderItem = () => screen.getByRole('menuitem', { name: /^Camp leader/ });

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

describe('the camp leader in the camp options menu', () => {
  it('names the leader, or says there is none', () => {
    show('c1');
    expect(leaderItem().getAttribute('aria-label')).toBe('Camp leader, No leader');
    cleanup();
    show('c1', { leader: JUNIPER });
    expect(leaderItem().getAttribute('aria-label')).toBe('Camp leader, Juniper');
  });

  it('lists every Spark with the current leader ticked and words it apart from Talk to', () => {
    show('c1', { leader: JUNIPER });
    fireEvent.click(leaderItem());

    const menu = screen.getByRole('menu', { name: 'Camp leader of shop' });
    expect(menu.textContent).toContain(CAMP_LEADER_NOTE);
    expect(CAMP_LEADER_NOTE).toContain('use Talk to… in a new chat');
    const choices = screen.getAllByRole('menuitemradio');
    expect(choices.map((choice) => choice.getAttribute('aria-label'))).toEqual([
      'No leader, Your own settings',
      'Juniper, Tech lead',
      'Pip, Spark',
    ]);
    expect(choices.map((choice) => choice.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
    ]);
  });

  it('picks another Spark, clears the leader and ignores the current one', () => {
    const picked = show('c1', { leader: JUNIPER });
    fireEvent.click(leaderItem());
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Pip/ }));
    expect(picked.onLead).toHaveBeenCalledWith('p');
    expect(picked.onClose).toHaveBeenCalled();
    cleanup();

    const cleared = show('c1', { leader: JUNIPER });
    fireEvent.click(leaderItem());
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^No leader/ }));
    expect(cleared.onLead).toHaveBeenCalledWith(null);
    cleanup();

    const same = show('c1', { leader: JUNIPER });
    fireEvent.click(leaderItem());
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Juniper/ }));
    expect(same.onLead).not.toHaveBeenCalled();
    expect(same.onClose).toHaveBeenCalled();
  });

  it('goes back to the camp options', () => {
    show('c1');
    fireEvent.click(leaderItem());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Back' }));
    expect(screen.getByRole('menu', { name: 'Options for camp shop' })).toBeTruthy();
  });

  it('shows the leader on a paired device and sends the user to the Mac to change it', () => {
    show('c1', { leader: JUNIPER, remote: true });
    const item = leaderItem() as HTMLButtonElement;
    expect(item.getAttribute('aria-label')).toBe('Camp leader, Juniper · Manage on your Mac');
    expect(item.disabled).toBe(true);
  });
});
