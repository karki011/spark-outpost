import { button, el, frame } from '../dom.ts';
import { onceVisible, scenePlayer } from '../motion.ts';

type Status = 'Held' | 'Working' | 'Ready for review';

interface SubChat {
  name: string;
  branch: string;
  status: Status;
  note: string;
}

interface Scene {
  chats: SubChat[];
  wrapUp?: string;
}

const START: SubChat[] = [
  {
    name: 'CSV export API',
    branch: 'spark/csv-api',
    status: 'Working',
    note: 'Own worktree and branch',
  },
  {
    name: 'Export button',
    branch: 'spark/csv-ui',
    status: 'Held',
    note: 'Stacked on spark/csv-api, starts when it reports',
  },
  {
    name: 'Docs page',
    branch: 'spark/csv-docs',
    status: 'Working',
    note: 'Own worktree and branch',
  },
];

function update(chats: SubChat[], index: number, change: Partial<SubChat>): SubChat[] {
  return chats.map((chat, at) => (at === index ? { ...chat, ...change } : chat));
}

function scenes(): Scene[] {
  const a = update(START, 2, { status: 'Ready for review', note: 'PR #142 into main' });
  const b = update(a, 0, { status: 'Ready for review', note: 'PR #141 into main' });
  const c = update(b, 1, { status: 'Working', note: 'Started on top of spark/csv-api' });
  const d = update(c, 1, { status: 'Ready for review', note: 'PR #143 into spark/csv-api' });
  return [
    { chats: START },
    { chats: a },
    { chats: b },
    { chats: c },
    {
      chats: d,
      wrapUp: 'Three pull requests are ready. Merge #141 first; #143 builds on it.',
    },
  ];
}

function chatRow(chat: SubChat): HTMLElement {
  const statusClass = chat.status.toLowerCase().replaceAll(' ', '-');
  const row = el('li', `slice sub-chat status-${statusClass}`);
  const head = el('div', 'slice-head');
  head.append(
    el('strong', '', `↳ ${chat.name}`),
    el('code', 'branch-name', chat.branch),
    el('span', 'slice-status', chat.status),
  );
  row.append(head, el('span', 'slice-done', chat.note));
  return row;
}

export function mountSubChats(host: HTMLElement, still: boolean): void {
  const { root, body } = frame('acme-web · Add CSV export');
  const transcript = el('ol', 'transcript');
  const tree = el('ul', 'slices');
  tree.setAttribute('aria-live', 'polite');
  const wrapUp = el('li', 'bubble agent');

  const show = (scene: Scene) => {
    tree.replaceChildren(...scene.chats.map(chatRow));
    wrapUp.hidden = !scene.wrapUp;
    wrapUp.textContent = scene.wrapUp ?? '';
  };
  const play = scenePlayer(show, still, 1300);

  const treeItem = el('li', 'slices-item');
  treeItem.append(tree);
  transcript.append(
    el('li', 'bubble user', 'Add CSV export to the orders page'),
    el('li', 'bubble agent', 'This ships as three pull requests. Starting a sub-chat for each.'),
    treeItem,
    wrapUp,
  );
  body.append(transcript);
  host.append(
    root,
    button('replay', 'Replay', () => play(scenes())),
  );
  show(scenes()[0]!);
  onceVisible(host, () => play(scenes()));
}
