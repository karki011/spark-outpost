import { reducedMotion } from '../motion.ts';
import { COMPACT_WIDTH, createLandscape, drawWhenNear, type Camp } from '../scene/landscape.ts';
import { prepareLayers, TOWER } from '../scene/terrain.ts';

interface NamedCamp extends Camp {
  tag: HTMLElement;
}

const SUNRISE_MS = 2600;
const SECOND_TRY_MS = 1700;
const WIDE_CAMPS = [
  [960, 775],
  [1225, 800],
  [1590, 752],
] as const;
const COMPACT_CAMPS = [
  [1330, 800],
  [1440, 735],
  [1690, 745],
] as const;

export function setupHero(hero: HTMLElement): void {
  const canvas = hero.querySelector('canvas');
  const ask = hero.querySelector<HTMLElement>('.ask');
  const beacon = hero.querySelector<HTMLElement>('.beacon');
  const outcome = hero.querySelector<HTMLElement>('.outcome');
  if (!canvas || !ask || !beacon || !outcome) return;

  const camps: NamedCamp[] = [...hero.querySelectorAll<HTMLElement>('.tag')].map((tag) => ({
    x: 0,
    y: 0,
    needsYou: tag.matches('.needs'),
    tag,
  }));
  const scene = createLandscape(canvas, { camps, compactFooter: 113 });

  const moveTo = (element: HTMLElement, x: number, y: number) => {
    const at = scene.point(x, y);
    element.style.left = `${at.x}px`;
    element.style.top = `${at.y}px`;
  };
  const place = () => {
    const spots = canvas.clientWidth < COMPACT_WIDTH ? COMPACT_CAMPS : WIDE_CAMPS;
    camps.forEach((camp, index) => {
      [camp.x, camp.y] = spots[index] ?? [camp.x, camp.y];
      moveTo(camp.tag, camp.x, camp.y);
      if (camp.needsYou) moveTo(ask, camp.x, camp.y);
    });
    moveTo(beacon, TOWER.x, TOWER.beacon);
  };
  const render = () => {
    place();
    scene.draw();
  };

  const setStatus = (camp: NamedCamp, text: string) => {
    const status = camp.tag.querySelector('span');
    if (status) status.textContent = text;
  };
  const finish = () => {
    hero.classList.add('day');
    for (const camp of camps) setStatus(camp, camp.tag.dataset.done ?? '');
    outcome.textContent = outcome.dataset.done ?? '';
  };
  const sunrise = () => {
    if (reducedMotion()) {
      scene.daylight = 1;
      finish();
      render();
      return;
    }
    const start = performance.now();
    const from = scene.daylight;
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / SUNRISE_MS);
      scene.daylight = from + (1 - from) * (1 - (1 - progress) ** 3);
      if (scene.daylight > 0.45 && !hero.classList.contains('day')) finish();
      scene.draw();
      if (progress < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  const answer = (allowed: boolean) => {
    hero.classList.add('replied');
    for (const camp of camps) {
      if (!camp.needsYou) continue;
      camp.needsYou = false;
      camp.tag.classList.remove('needs');
      setStatus(camp, allowed ? 'Allowed once' : 'Denied · trying another way');
    }
    outcome.textContent = allowed ? 'Allowed once.' : 'Denied. The agent tries another way.';
    outcome.focus({ preventScroll: true });
    scene.draw();
    if (allowed) sunrise();
    else window.setTimeout(sunrise, SECOND_TRY_MS);
  };
  ask.querySelector('[data-allow]')?.addEventListener('click', () => answer(true));
  ask.querySelector('[data-deny]')?.addEventListener('click', () => answer(false));

  let pending = 0;
  hero.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || reducedMotion()) return;
    scene.shiftX = 0.5 - event.clientX / window.innerWidth;
    scene.shiftY = 0.5 - event.clientY / window.innerHeight;
    pending ||= requestAnimationFrame(() => {
      pending = 0;
      scene.draw();
    });
  });

  hero.dataset.ready = '';
  void drawWhenNear(canvas, ['night'], render).then(() => prepareLayers('day'));
}
