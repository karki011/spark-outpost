import type { Pair } from './pair-types.ts';

const GROUP = 'Command clock';
const INKS = { digits: 'var(--text)', period: 'var(--muted)' };
const BACKS = { rail: ['var(--rail)'], hover: ['var(--rail)', 'var(--raise)'] };

export const COMMAND_CLOCK: Pair[] = Object.entries(INKS).flatMap(([ink, fg]) =>
  Object.entries(BACKS).map(([back, bg]) => ({
    id: `command-clock.${ink}-on-${back}`,
    group: GROUP,
    label: `${ink} on ${back === 'hover' ? 'hovered clock' : 'rail'}`,
    fg,
    bg,
    kind: 'text' as const,
  })),
);
