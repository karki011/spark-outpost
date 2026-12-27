import { it, expect, vi } from 'vitest';
import { spokenGuide, suggestedGuide } from './guide-plan.ts';
import { islandGuide } from './island-guide.ts';
import type { SpeechSeed } from './speech-seed.tsx';
it('keeps explicit control sequences local and preserves repetitions', () => {
  expect(
    spokenGuide('Guide me through zoom in, then zoom out, then zoom in.')?.map((s) => s.label),
  ).toEqual(['zoom in', 'zoom out', 'zoom in']);
  expect(spokenGuide('Draw an arrow to the Bold button.')).toEqual([
    { label: 'Bold', style: 'arrow' },
  ]);
  expect(spokenGuide('Draw a check mark on the Search button.')?.[0]?.strokes).toHaveLength(1);
  expect(spokenGuide('Write make it stand out next to the Bold button.')).toEqual([
    { label: 'Bold', style: 'arrow', caption: 'make it stand out' },
  ]);
  for (const request of [
    'Underline the meeting notes',
    'Spotlight the sales numbers',
    'Circle back tomorrow',
    'Draw a circle around the sales numbers',
    'Draw a circle with a pencil',
  ])
    expect(spokenGuide(request)).toBeNull();
  expect(spokenGuide('Underline the Search button')?.[0]?.style).toBe('pencil');
  expect(spokenGuide('Draw a circle around the Bold button')?.[0]?.style).toBe('circle');
  expect(spokenGuide('Check on my build')).toBeNull();
  expect(spokenGuide('Spotlight the Share button.')?.[0]?.style).toBe('spotlight');
  expect(spokenGuide('Guide me through creating a pull request')).toBeNull();
  expect(spokenGuide('Guide me through ' + 'Next then '.repeat(8) + 'Done')).toBeNull();
});
it('only accepts ordered provider guides for explicit requests and bounds optional pencil data', () => {
  const q = 'Walk me through using Preview';
  const answer =
    '1. **Zoom In** — Enlarge the image. <!--ink:[[[0,0],[1,1]]]-->\n2. **Zoom Out** — Shrink it.';
  const plan = suggestedGuide(q, answer);
  expect(plan).toEqual([
    {
      label: 'Zoom In',
      caption: 'Enlarge the image.',
      style: 'pencil',
      strokes: [
        [
          [0, 0],
          [1, 1],
        ],
      ],
    },
    { label: 'Zoom Out', style: 'arrow', caption: 'Shrink it.' },
  ]);
  expect(suggestedGuide('What is this?', answer)).toBeNull();
  expect(suggestedGuide(q, answer.replace('2.', '3.'))).toBeNull();
  expect(suggestedGuide(q, answer.replace('[1,1]', '[2,1]'))?.[0]?.strokes).toBeUndefined();
});
it('moves only the active guide and hands off to a draft without executing', () => {
  let seed: SpeechSeed | null = null;
  const stop = vi.fn();
  const model = () =>
    islandGuide(
      seed,
      (s) => {
        seed = s;
      },
      stop,
    );
  expect(model().navigate('Next step')).toBe(false);
  expect(model().navigate('Stop')).toBe(false);
  model().startGuide(spokenGuide('Guide me through Back then Forward')!);
  expect(model().navigate('Next step.')).toBe(true);
  expect(model().guide?.label).toBe('Forward');
  model().navigate('Previous step');
  expect(model().guide?.label).toBe('Back');
  expect(model().navigate('Stop.')).toBe(true);
  expect(stop).toHaveBeenCalledOnce();
  model().guide?.takeOver();
  expect(seed).toMatchObject({ kind: 'pilot', request: { content: 'Press the Back button' } });
});
