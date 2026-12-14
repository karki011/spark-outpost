// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TeammateState } from '@spark-outpost/contracts';
import { TeammateFace } from './TeammateFace.tsx';
import { LOOK_EXPRESSIONS } from './face-looks.ts';
import { foundBadge, sparkLook, type SparkLook } from './face-style.ts';

const FACE = { shape: 'round', color: 'teal' } as const;
const STATES: readonly TeammateState[] = ['idle', 'working', 'needs_you', 'done', 'failed'];

function reduceMotion(reduced: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('prefers-reduced-motion'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

const face = (container: HTMLElement) => container.querySelector<HTMLElement>('.tm-face')!;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('sparkLook', () => {
  it('gives every real state its own look', () => {
    expect(STATES.map((state) => sparkLook(state))).toEqual(STATES);
  });

  it('shows found something only over Idle and Done', () => {
    const found = { found: true };
    expect(sparkLook('idle', found)).toBe('found');
    expect(sparkLook('done', found)).toBe('found');
    expect(sparkLook('needs_you', found)).toBe('needs_you');
    expect(sparkLook('working', found)).toBe('working');
    expect(sparkLook('failed', found)).toBe('failed');
  });

  it('shows listening over Idle, Done and found something, never over the loud states', () => {
    const typing = { listening: true, found: true };
    expect(sparkLook('idle', typing)).toBe('listening');
    expect(sparkLook('done', typing)).toBe('listening');
    expect(sparkLook('needs_you', typing)).toBe('needs_you');
    expect(sparkLook('working', typing)).toBe('working');
    expect(sparkLook('failed', typing)).toBe('failed');
  });

  it('draws each look with a different pose', () => {
    const looks = Object.keys(LOOK_EXPRESSIONS) as SparkLook[];
    const poses = new Set(looks.map((look) => JSON.stringify(LOOK_EXPRESSIONS[look].p)));
    expect(looks).toHaveLength(7);
    expect(poses.size).toBe(7);
  });

  it('keeps the failed look in the Spark’s own colour, and still', () => {
    expect(LOOK_EXPRESSIONS.failed.p).toMatchObject({ heat: 0, shake: 0 });
    expect(LOOK_EXPRESSIONS.failed.tint).toBeUndefined();
  });

  it('caps the badge at 9+', () => {
    expect(foundBadge(1)).toBe('1');
    expect(foundBadge(9)).toBe('9');
    expect(foundBadge(12)).toBe('9+');
  });
});

describe('TeammateFace', () => {
  it('is hidden from assistive technology whatever it shows', () => {
    reduceMotion(false);
    for (const state of STATES) {
      const { container } = render(
        <TeammateFace face={FACE} size={96} state={state} found={2} marks />,
      );
      expect(face(container).getAttribute('aria-hidden')).toBe('true');
      expect(container.querySelector('[aria-label], [role="img"], title')).toBeNull();
      cleanup();
    }
  });

  it('shows the found something look with a count badge over Idle', () => {
    reduceMotion(false);
    const { container } = render(<TeammateFace face={FACE} size={96} found={3} marks />);

    expect(face(container).dataset.look).toBe('found');
    expect(container.querySelector('.tm-face-badge[data-mark="found"]')?.textContent).toBe('3');
  });

  it('lets Needs you, Working and Failed win over found something', () => {
    reduceMotion(false);
    for (const state of ['needs_you', 'working', 'failed'] as const) {
      const { container } = render(
        <TeammateFace face={FACE} size={96} state={state} found={3} marks />,
      );
      expect(face(container).dataset.look).toBe(state);
      expect(container.querySelector('.tm-face-badge[data-mark="found"]')).toBeNull();
      cleanup();
    }
  });

  it('draws marks only where asked', () => {
    reduceMotion(false);
    const { container } = render(<TeammateFace face={FACE} size={20} state="working" found={1} />);

    expect(container.querySelector('.tm-face-ring, .tm-face-badge')).toBeNull();
  });

  it('shows the listening look while typing to it', () => {
    reduceMotion(false);
    const { container, rerender } = render(<TeammateFace face={FACE} size={24} listening />);
    expect(face(container).dataset.look).toBe('listening');

    rerender(<TeammateFace face={FACE} size={24} />);
    expect(face(container).dataset.look).toBe('idle');
  });

  it('stops all motion with Reduce Motion and keeps the look', () => {
    reduceMotion(true);
    const { container } = render(
      <TeammateFace face={FACE} size={96} state="working" marks awake />,
    );

    expect(face(container).dataset.look).toBe('working');
    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelector('img.tm-face-blob')?.getAttribute('alt')).toBe('');
  });

  it('moves when motion is allowed', () => {
    reduceMotion(false);
    const { container } = render(<TeammateFace face={FACE} size={96} state="working" marks />);

    expect(container.querySelector('svg.tm-face-blob')).not.toBeNull();
    expect(container.querySelector('.tm-face-ring')).not.toBeNull();
  });
});
