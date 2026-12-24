import { button } from '../dom.ts';
import { createLandscape, drawWhenNear } from '../scene/landscape.ts';

const FIRST_SPOT = 2;
const BUTTON_ROW = '(max-width: 1359px)';

export function setupAround(section: HTMLElement): void {
  const canvas = section.querySelector('canvas');
  const spots = section.querySelector<HTMLElement>('.spots');
  const cards = [...section.querySelectorAll<HTMLElement>('[data-spot]')];
  if (!canvas || !spots) return;
  const scene = createLandscape(canvas, { daylight: 0.86 });

  const show = (index: number) => {
    cards.forEach((card, at) => (card.hidden = at !== index));
    buttons.forEach((spot, at) => spot.setAttribute('aria-pressed', String(at === index)));
  };
  const buttons = cards.map((card, index) =>
    button('', card.dataset.spot ?? '', () => show(index)),
  );
  spots.append(...buttons);
  section.dataset.ready = '';
  show(FIRST_SPOT);

  void drawWhenNear(canvas, ['night', 'day'], () => {
    const inRow = matchMedia(BUTTON_ROW).matches;
    buttons.forEach((spot, index) => {
      const { x, y } = cards[index]?.dataset ?? {};
      const at = scene.point(Number(x), Number(y));
      spot.style.left = inRow ? '' : `${at.x}px`;
      spot.style.top = inRow ? '' : `${at.y}px`;
    });
    scene.draw();
  });
}
