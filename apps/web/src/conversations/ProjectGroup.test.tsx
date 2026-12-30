// @vitest-environment jsdom
import { useContext } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ConversationSummary, Project } from '@spark-outpost/contracts';
import { ChatNumbers, chatNumbers, listedChatIds } from './chat-number-keys.ts';
import { ProjectGroup } from './ProjectGroup.tsx';
import type { BusyChat } from './row-mark.ts';

afterEach(cleanup);

const PROJECT = { id: 'api', name: 'API', displayPath: '~/api' } as Project;

const chat = (id: string): ConversationSummary => ({
  id,
  title: id,
  updatedAt: '2026-11-20T10:00:00Z',
  projectIds: [PROJECT.id],
  latestRun: null,
  archivedAt: null,
  pinnedAt: null,
  pinnedOrder: null,
  projectOrder: null,
  unread: false,
  needsInput: false,
  attention: null,
  titleSource: 'message',
  category: null,
});

const busy = (...ids: string[]): BusyChat[] =>
  ids.map((id) => ({ chat: chat(id), mark: 'working' }));

const LEADER = {
  id: 'j',
  name: 'Juniper',
  role: '',
  face: { shape: 'sun', color: 'gold' },
} as const;

function Group({
  busyIds,
  numbers = null,
  leader = null,
  entries = busy(...busyIds),
}: {
  busyIds: string[];
  entries?: BusyChat[];
  numbers?: Map<string, number> | null;
  leader?: typeof LEADER | null;
}) {
  const noop = () => undefined;
  return (
    <ChatNumbers.Provider value={numbers}>
      <ProjectGroup
        project={PROJECT}
        count={3}
        leader={leader}
        rollUp=""
        busy={entries}
        open={false}
        over={false}
        landed={false}
        sortable={false}
        renaming={false}
        onToggle={noop}
        onNewThread={noop}
        onOpenChat={noop}
        onMenu={noop}
        onRename={noop}
      >
        <div data-chat="Orders">
          Orders
          <NumberProbe id="Orders" />
        </div>
        <div data-chat="Docs">Docs</div>
        <div data-chat="Quiet">Quiet</div>
      </ProjectGroup>
    </ChatNumbers.Provider>
  );
}

function Listed({ onList }: { onList: (ids: string[]) => void }) {
  return (
    <div
      ref={(element) => {
        if (element) onList(listedChatIds(element));
      }}
    >
      <div data-chat="Pinned">Pinned</div>
      <Group busyIds={['Orders', 'Docs']} />
      <div data-chat="Loose">Loose</div>
    </div>
  );
}

function NumberProbe({ id }: { id: string }) {
  const number = useContext(ChatNumbers)?.get(id);
  return number === undefined ? null : <span className="probe">{number}</span>;
}

const rowFor = (id: string) => screen.getByTitle(`${id} · Working`);

describe('ProjectGroup busy chats', () => {
  it('numbers the busy rows of a folded project in the order they show', () => {
    let ids: string[] = [];
    render(<Listed onList={(listed) => (ids = listed)} />);
    expect(ids).toEqual(['Pinned', 'Orders', 'Docs', 'Loose']);
  });

  it('says how many threads of a listed chat need you', () => {
    const waiting: BusyChat = {
      chat: chat('Orders'),
      mark: 'needs',
      threads: { needsYou: 2, working: 0 },
    };
    render(<Group busyIds={[]} entries={[waiting]} />);
    expect(screen.getByRole('button', { name: 'Orders, 2 threads need you' })).toBeTruthy();
    expect(screen.getByTitle('Orders · 2 threads need you')).toBeTruthy();
  });

  it('says how many threads of a listed chat are working', () => {
    const working: BusyChat = {
      chat: chat('Orders'),
      mark: 'working',
      threads: { needsYou: 0, working: 2 },
    };
    render(<Group busyIds={[]} entries={[working]} />);
    expect(
      screen.getByRole('button', { name: 'Orders, Working · 2 threads working' }),
    ).toBeTruthy();
    expect(screen.getByTitle('Orders · Working · 2 threads working')).toBeTruthy();
  });

  it('shows the number hint on a busy row while the numbers are held', () => {
    render(<Group busyIds={['Orders', 'Docs']} numbers={chatNumbers(['Orders', 'Docs'])} />);
    expect(rowFor('Docs').querySelector('.row-number')?.textContent).toContain('2');
    expect(document.querySelector('.probe')).toBeNull();
  });

  it('moves focus to the next busy row when the focused one stops being busy', () => {
    const view = render(<Group busyIds={['Orders', 'Docs', 'Quiet']} />);
    rowFor('Docs').focus();
    view.rerender(<Group busyIds={['Orders', 'Quiet']} />);
    expect(document.activeElement).toBe(rowFor('Quiet'));
  });

  it('moves focus to the row before when the last busy row goes', () => {
    const view = render(<Group busyIds={['Orders', 'Docs']} />);
    rowFor('Docs').focus();
    view.rerender(<Group busyIds={['Orders']} />);
    expect(document.activeElement).toBe(rowFor('Orders'));
  });

  it('moves focus to the project header when no busy row is left', () => {
    const view = render(<Group busyIds={['Orders']} />);
    rowFor('Orders').focus();
    view.rerender(<Group busyIds={[]} />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^API/ }));
  });

  it('leaves focus alone when another busy row goes', () => {
    const view = render(<Group busyIds={['Orders', 'Docs']} />);
    rowFor('Orders').focus();
    view.rerender(<Group busyIds={['Orders']} />);
    expect(document.activeElement).toBe(rowFor('Orders'));
  });

  it('shows the camp leader’s face and name in the header and reads it out', () => {
    const { container } = render(<Group busyIds={[]} leader={LEADER} />);
    const header = screen.getByRole('button', { name: /^API/ });
    expect(header.getAttribute('aria-label')).toContain('Led by Juniper');
    expect(header.querySelector('.proj-lead')?.textContent).toBe('Led by Juniper');
    expect(container.querySelectorAll('.proj-lead .tm-face')).toHaveLength(1);
  });

  it('shows no leader line for a camp with no leader', () => {
    const { container } = render(<Group busyIds={[]} />);
    expect(container.querySelector('.proj-lead')).toBeNull();
    expect(screen.getByRole('button', { name: /^API/ }).getAttribute('aria-label')).not.toContain(
      'Led by',
    );
  });
});
