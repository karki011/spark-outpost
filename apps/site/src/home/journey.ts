import { button } from '../dom.ts';

const ARC = { width: 1190, end: 146, lift: -90 };
const TRAIL_POINTS = 40;

function arcPoint(part: number): [number, number] {
  const y = ((1 - part) ** 2 + part ** 2) * ARC.end + 2 * part * (1 - part) * ARC.lift;
  return [part * ARC.width, y];
}

export function setupJourney(section: HTMLElement): void {
  const stops = section.querySelector<HTMLElement>('.stops');
  const track = section.querySelector<HTMLElement>('.arc');
  const sun = track?.querySelector('circle');
  const trail = track?.querySelector('[data-trail]');
  const stage = section.querySelector<HTMLElement>('.stage');
  if (!stops || !track || !sun || !trail || !stage) return;
  const steps = [...stage.querySelectorAll<HTMLElement>('[data-step]')];

  const show = (index: number) => {
    steps.forEach((step, at) => step.toggleAttribute('data-active', at === index));
    buttons.forEach((stop, at) => stop.setAttribute('aria-pressed', String(at === index)));
    const part = (index + 0.5) / steps.length;
    const [x, y] = arcPoint(part);
    sun.setAttribute('cx', String(x));
    sun.setAttribute('cy', String(y));
    const points = Array.from({ length: TRAIL_POINTS + 1 }, (_, at) =>
      arcPoint((part * at) / TRAIL_POINTS).join(' '),
    );
    trail.setAttribute('d', `M${points.join('L')}`);
  };
  const buttons = steps.map((step, index) =>
    button('', step.dataset.step ?? '', () => show(index)),
  );
  stops.append(...buttons);

  const followPointer = (event: PointerEvent) => {
    const box = track.getBoundingClientRect();
    const at = Math.floor(((event.clientX - box.left) / box.width) * steps.length);
    show(Math.max(0, Math.min(steps.length - 1, at)));
  };
  track.addEventListener('pointerdown', (event) => {
    track.setPointerCapture(event.pointerId);
    followPointer(event);
  });
  track.addEventListener('pointermove', (event) => {
    if (track.hasPointerCapture(event.pointerId)) followPointer(event);
  });

  const reply = stage.querySelector<HTMLElement>('[data-reply]');
  for (const choice of stage.querySelectorAll<HTMLButtonElement>('[data-answer]')) {
    choice.addEventListener('click', () => {
      if (reply) reply.textContent = choice.dataset.answer ?? '';
    });
  }

  stage.dataset.ready = '';
  show(0);
}
