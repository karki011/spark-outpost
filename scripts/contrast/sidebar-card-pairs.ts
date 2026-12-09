import type { Pair } from './pair-types.ts';

const GROUP = 'Chat list cards';
const CARD = 'var(--raise)';
const TRAYS = {
  'light tray': 'color-mix(in srgb, var(--raise) 35%, var(--panel))',
  'dark tray': 'color-mix(in srgb, var(--text) 8%, var(--raise))',
};
const FILLS = { card: CARD, ...TRAYS };
const SELECTED = Object.fromEntries(
  Object.entries(FILLS).map(([name, fill]) => [
    `selected row on the ${name}`,
    `color-mix(in srgb, var(--accent) 12%, ${fill})`,
  ]),
);
const NEEDS = Object.fromEntries(
  Object.entries(FILLS).map(([name, fill]) => [
    `needs-you row on the ${name}`,
    `color-mix(in srgb, var(--warn) 11%, ${fill})`,
  ]),
);
const TEXT = { title: 'var(--text)', 'quiet title': 'var(--muted)' };
const MARKS = {
  'needs you': 'var(--warn)',
  working: 'var(--accent-text)',
  'ready for review': 'var(--text)',
  done: 'var(--success)',
  stopped: 'var(--danger)',
  quiet: 'var(--faint)',
  'merged pull request': 'var(--merged)',
};

const slug = (words: string) => words.replaceAll(' ', '-');

function pairs(
  inks: Record<string, string>,
  fills: Record<string, string>,
  kind: Pair['kind'],
): Pair[] {
  return Object.entries(inks).flatMap(([ink, fg]) =>
    Object.entries(fills).map(([fill, bg]) => ({
      id: `sidebar-card.${slug(ink)}-on-${slug(fill)}`,
      group: GROUP,
      label: `${ink} on the ${fill}`,
      fg,
      bg: [bg],
      kind,
    })),
  );
}

export const SIDEBAR_CARDS: Pair[] = [
  ...pairs(TEXT, { ...FILLS, ...SELECTED, ...NEEDS }, 'text'),
  ...pairs({ 'roll-up and sub-chat count': 'var(--muted)' }, FILLS, 'text'),
  ...pairs({ 'chat count': 'var(--faint)' }, { card: CARD }, 'text'),
  ...pairs(MARKS, { ...FILLS, ...SELECTED }, 'ui'),
  ...pairs({ 'needs you': 'var(--warn)' }, NEEDS, 'ui'),
];
