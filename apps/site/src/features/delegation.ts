import { el, frame } from '../dom.ts';

type Tier = 'Light' | 'Medium' | 'Heavy';
type Status = 'Waiting' | 'Working' | 'Done' | 'Blocked';

interface Slice {
  name: string;
  done: string;
  tier: Tier;
  status: Status;
  note?: string;
}

interface Scene {
  slices: Slice[];
  lead?: string;
}

const MODELS: Record<Tier, string> = { Light: 'Haiku', Medium: 'Sonnet', Heavy: 'Opus' };

const START: Slice[] = [
  { name: 'Find every caller', done: 'List with file and line', tier: 'Light', status: 'Waiting' },
  {
    name: 'Fix the race in cart.ts',
    done: 'Checkout test passes 20 runs',
    tier: 'Medium',
    status: 'Waiting',
  },
  { name: 'Review the change', done: 'No unhandled path left', tier: 'Heavy', status: 'Waiting' },
];

function update(slices: Slice[], index: number, change: Partial<Slice>): Slice[] {
  return slices.map((slice, at) => (at === index ? { ...slice, ...change } : slice));
}

function passes(): Scene[] {
  const a = update(update(START, 0, { status: 'Working' }), 1, { status: 'Working' });
  const b = update(a, 0, { status: 'Done' });
  const c = update(update(b, 1, { status: 'Done' }), 2, { status: 'Working' });
  const d = update(c, 2, { status: 'Done' });
  return [
    { slices: START },
    { slices: a },
    { slices: b },
    { slices: c },
    { slices: d, lead: 'Done: the race is fixed and the test passed 20 runs. Table below.' },
  ];
}

function stuck(): Scene[] {
  const a = update(update(START, 0, { status: 'Working' }), 1, { status: 'Working' });
  const b = update(update(a, 0, { status: 'Done' }), 1, { note: 'Try 2 of 3' });
  const c = update(b, 1, {
    status: 'Blocked',
    note: 'Blocked after 3 tries, reported to the lead',
  });
  const d = update(c, 1, {
    tier: 'Heavy',
    status: 'Working',
    note: 'Handed fresh to Heavy, with what was tried',
  });
  const e = update(
    update(d, 1, { status: 'Done', note: 'Moved up from Medium after 3 tries' }),
    2,
    {
      status: 'Working',
    },
  );
  const f = update(e, 2, { status: 'Done' });
  return [
    { slices: START },
    { slices: a },
    { slices: b },
    { slices: c },
    { slices: d },
    { slices: e },
    { slices: f, lead: 'Done: one part moved up to Heavy. You weren’t asked anything.' },
  ];
}

const SCENARIOS = { 'Everything passes': passes, 'A worker gets stuck': stuck };
type ScenarioName = keyof typeof SCENARIOS;

function sliceRow(slice: Slice): HTMLElement {
  const row = el('li', `slice status-${slice.status.toLowerCase()}`);
  const head = el('div', 'slice-head');
  head.append(
    el('strong', '', slice.name),
    el('span', `tier tier-${slice.tier.toLowerCase()}`, `${slice.tier} · ${MODELS[slice.tier]}`),
    el('span', 'slice-status', slice.status),
  );
  row.append(head, el('span', 'slice-done', `Done when: ${slice.done}`));
  if (slice.note) row.append(el('span', 'slice-note', slice.note));
  return row;
}

export function mountDelegation(host: HTMLElement, still: boolean): void {
  const { root, body } = frame('acme-web · Fix the flaky checkout test');
  const scenarios = el('div', 'segmented');
  scenarios.setAttribute('role', 'group');
  scenarios.setAttribute('aria-label', 'What happens');
  const transcript = el('ol', 'transcript');
  const table = el('ul', 'slices');
  table.setAttribute('aria-live', 'polite');
  const closing = el('li', 'bubble agent lead-final');
  let generation = 0;

  const show = (scene: Scene) => {
    table.replaceChildren(...scene.slices.map(sliceRow));
    closing.hidden = !scene.lead;
    closing.textContent = scene.lead ?? '';
  };

  const play = (name: ScenarioName) => {
    const scenes = SCENARIOS[name]();
    const mine = ++generation;
    if (still) {
      show(scenes.at(-1)!);
      return;
    }
    scenes.forEach((scene, index) => {
      window.setTimeout(() => {
        if (mine === generation) show(scene);
      }, index * 1100);
    });
  };

  for (const name of Object.keys(SCENARIOS) as ScenarioName[]) {
    const toggle = el('button', 'segment', name);
    toggle.type = 'button';
    toggle.setAttribute('aria-pressed', String(name === 'Everything passes'));
    toggle.addEventListener('click', () => {
      for (const other of scenarios.children) other.setAttribute('aria-pressed', 'false');
      toggle.setAttribute('aria-pressed', 'true');
      play(name);
    });
    scenarios.append(toggle);
  }

  const tableItem = el('li', 'slices-item');
  tableItem.append(table);
  transcript.append(
    el('li', 'bubble user', 'Fix the flaky checkout test'),
    el('li', 'bubble agent', 'I’ll split this into three parts, each with what done means.'),
    tableItem,
    closing,
  );
  const controls = el('div', 'mode-controls');
  controls.append(scenarios);
  body.append(controls, transcript);
  host.append(root);
  play('Everything passes');
}
