import './styles/scenic.css';
import './styles/security.css';
import { createLandscape, drawWhenNear } from './scene/landscape.ts';

export function setupSecurity(main: HTMLElement): void {
  const canvas = main.querySelector('canvas');
  if (!canvas) return;
  const scene = createLandscape(canvas, { sun: { x: 1310, rise: -900 } });
  void drawWhenNear(canvas, ['night'], scene.draw);
}
