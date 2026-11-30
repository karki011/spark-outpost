import { button, el, frame } from '../dom.ts';
import { onceVisible, scenePlayer } from '../motion.ts';

type Tone = 'neutral' | 'bad' | 'good' | 'agent';

interface Line {
  tone: Tone;
  who: string;
  text: string;
}

interface Scene {
  lines: Line[];
  clean: boolean;
}

const LINES: Line[] = [
  { tone: 'neutral', who: 'Spark', text: 'Pull request #128 opened from spark/fix-checkout' },
  { tone: 'bad', who: 'Checks', text: 'unit tests failed: cart.test.ts' },
  { tone: 'bad', who: 'Reviewer', text: 'What happens with an empty cart?' },
  { tone: 'agent', who: 'Agent', text: 'Pushed a fix to the same branch: guard the empty cart' },
  { tone: 'agent', who: 'Agent', text: 'Replied on the thread: handled in 3f2a1c, with a test' },
  { tone: 'good', who: 'Checks', text: 'All checks passed' },
  { tone: 'good', who: 'Reviewer', text: 'Resolved the thread' },
];

function scenes(): Scene[] {
  return LINES.map((_line, index) => ({
    lines: LINES.slice(0, index + 1),
    clean: index === LINES.length - 1,
  }));
}

function lineRow(line: Line, latest: boolean): HTMLElement {
  const row = el('li', `pr-line tone-${line.tone}${latest ? ' latest' : ''}`);
  row.append(el('span', 'pr-who', line.who), el('span', '', line.text));
  return row;
}

export function mountPrFollowUp(host: HTMLElement, still: boolean): void {
  const { root, body } = frame('Fix the flaky checkout test · PR #128');
  const list = el('ol', 'pr-lines');
  list.setAttribute('aria-live', 'polite');
  const clean = el('p', 'pr-clean', 'PR is clean · ready to merge');
  const merge = el('p', 'pr-merge', 'Merge stays your click.');

  const show = (scene: Scene) => {
    list.replaceChildren(
      ...scene.lines.map((line, index) => lineRow(line, index === scene.lines.length - 1)),
    );
    clean.hidden = !scene.clean;
    merge.hidden = !scene.clean;
  };
  const play = scenePlayer(show, still, 1000);

  body.append(list, clean, merge);
  host.append(
    root,
    button('replay', 'Replay', () => play(scenes())),
  );
  show(scenes()[0]!);
  onceVisible(host, () => play(scenes()));
}
