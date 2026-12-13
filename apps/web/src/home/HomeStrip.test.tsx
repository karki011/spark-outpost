// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantIdentity, TeammateView } from '@spark-outpost/contracts';
import { sparkView, work } from '../sparks-page/spark-test-support.ts';
import { HomeStrip } from './HomeStrip.tsx';
import { STRIP_FOLD_OVER, stripOf } from './strip-model.ts';

afterEach(cleanup);

const NOW = Date.parse('2026-12-13T12:00:00');
const UNNAMED: AssistantIdentity = { name: null, face: null };

function strip(
  sparks: TeammateView[],
  identity = UNNAMED,
  onNewSpark: (() => void) | null = vi.fn(),
) {
  const onOpenSpark = vi.fn();
  render(
    <HomeStrip
      identity={identity}
      sparks={sparks}
      now={NOW}
      loading={false}
      onOpenSpark={onOpenSpark}
      onNewSpark={onNewSpark}
    />,
  );
  return {
    onOpenSpark,
    nav: screen.getByRole('navigation', { name: 'Your assistant and Sparks' }),
  };
}

describe('the strip on Home', () => {
  it('shows the unnamed assistant as Ask Spark, alone, with New Spark when there are no Sparks', () => {
    const { nav } = strip([]);

    expect(within(nav).getByText('Ask Spark')).toBeTruthy();
    expect(within(nav).queryAllByRole('listitem')).toHaveLength(0);
    expect(within(nav).getByRole('button', { name: 'New Spark' })).toBeTruthy();
  });

  it('shows the assistant’s own name and face once it has them', () => {
    const { nav } = strip([], { name: 'Nova', face: { shape: 'sun', color: 'gold' } });

    expect(within(nav).getByText('Nova')).toBeTruthy();
    expect(within(nav).queryByText('Ask Spark')).toBeNull();
  });

  it('gives each Spark its name and a state word, grouped by section', () => {
    const { nav } = strip([
      sparkView('Juniper', { section: 'Review', state: 'needs_you', needsYou: 1 }),
      sparkView('Atlas', { section: 'Build', state: 'working', running: 1, workingIn: [work(1)] }),
      sparkView('Sol', { section: 'Build', state: 'failed' }),
      sparkView('Wren', { state: 'done' }),
      sparkView('Pip'),
    ]);

    const groups = within(nav).getAllByRole('list');
    expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual([
      'Build',
      'Review',
      'No section',
    ]);
    const words = within(nav)
      .getAllByRole('button', { name: /Open .+’s page/ })
      .map((chip) => chip.textContent);
    expect(words).toEqual(['AtlasWorking', 'SolFailed', 'JuniperNeeds you', 'WrenDone', 'PipIdle']);
  });

  it('puts the other running work beside Needs you', () => {
    const { nav } = strip([sparkView('Juniper', { state: 'needs_you', needsYou: 1, running: 2 })]);

    const chip = within(nav).getByRole('button', {
      name: 'Juniper: Needs you · 2 running. Open Juniper’s page',
    });
    expect(chip.textContent).toBe('JuniperNeeds you · 2 running');
  });

  it('opens the Spark’s page from its chip', () => {
    const juniper = sparkView('Juniper');
    const { nav, onOpenSpark } = strip([juniper]);

    fireEvent.click(within(nav).getByRole('button', { name: /Juniper/ }));

    expect(onOpenSpark).toHaveBeenCalledWith(juniper.id);
  });

  it('offers no New Spark where the device may not make one', () => {
    const { nav } = strip([], UNNAMED, null);

    expect(within(nav).queryByRole('button', { name: 'New Spark' })).toBeNull();
  });

  it('folds Sparks with nothing today behind N more once there are many', () => {
    const quiet = Array.from({ length: STRIP_FOLD_OVER }, (_, index) =>
      sparkView(`Quiet ${String.fromCharCode(65 + index)}`),
    );
    const { nav } = strip([...quiet, sparkView('Atlas', { state: 'working', running: 1 })]);

    expect(within(nav).getAllByRole('button', { name: /Open .+’s page/ })).toHaveLength(1);
    fireEvent.click(within(nav).getByRole('button', { name: `${STRIP_FOLD_OVER} more` }));
    expect(within(nav).getAllByRole('button', { name: /Open .+’s page/ })).toHaveLength(
      STRIP_FOLD_OVER + 1,
    );
  });
});

describe('stripOf', () => {
  it('keeps a Spark that was active today and folds one last active yesterday', () => {
    const at = (iso: string) => ({ conversationId: 'c', title: 'Chat', at: iso });
    const sparks = [
      ...Array.from({ length: STRIP_FOLD_OVER }, () => sparkView('Old')),
      sparkView('Today', { lastActivity: at('2026-12-13T08:00:00') }),
      sparkView('Yesterday', { lastActivity: at('2026-12-12T23:00:00') }),
    ];

    const shown = stripOf(sparks, NOW, false);

    expect(shown.groups.flatMap((group) => group.sparks.map((spark) => spark.name))).toEqual([
      'Today',
    ]);
    expect(shown.folded).toBe(STRIP_FOLD_OVER + 1);
  });
});
