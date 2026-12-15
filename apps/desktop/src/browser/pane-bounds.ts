import type { BrowserBounds } from '@spark-outpost/contracts';

export function scaleBounds(bounds: BrowserBounds, zoom: number): BrowserBounds {
  return {
    x: Math.round(bounds.x * zoom),
    y: Math.round(bounds.y * zoom),
    width: Math.round(bounds.width * zoom),
    height: Math.round(bounds.height * zoom),
  };
}
