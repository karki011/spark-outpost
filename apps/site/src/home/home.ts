import '../styles/scenic.css';
import '../styles/hero.css';
import '../styles/home.css';
import '../styles/pilot.css';
import '../styles/journey.css';
import '../styles/around.css';
import { createLandscape, drawWhenNear } from '../scene/landscape.ts';
import { setupAround } from './around.ts';
import { setupHero } from './hero.ts';
import { setupJourney } from './journey.ts';

export function setupHome(main: HTMLElement): void {
  const hero = main.querySelector<HTMLElement>('.hero');
  const journey = main.querySelector<HTMLElement>('.journey');
  const around = main.querySelector<HTMLElement>('.around');
  const sunrise = main.querySelector<HTMLCanvasElement>('.sunrise canvas');
  if (hero) setupHero(hero);
  if (journey) setupJourney(journey);
  if (around) setupAround(around);
  if (sunrise) {
    const scene = createLandscape(sunrise, { sun: { x: 330, rise: 370 }, daylight: 1 });
    void drawWhenNear(sunrise, ['day'], scene.draw);
  }
}
