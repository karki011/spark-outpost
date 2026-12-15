import { drawLodge, drawTerrain, drawRange } from './atlas-art.ts';
import type { AtlasLayout } from './atlas-model.ts';

export function paintAtlas(canvas: HTMLCanvasElement, layout: AtlasLayout) {
  const { width, height, sites, links } = layout;
  const extent = Math.max(width, height) * 2;
  const ratio = Math.min(2, 3200 / extent);
  const left = (extent - width) / 2,
    top = (extent - height) / 2;
  Object.assign(canvas.style, {
    width: extent + 'px',
    height: extent + 'px',
    left: -left + 'px',
    top: -top + 'px',
  });
  canvas.width = Math.round(extent * ratio);
  canvas.height = canvas.width;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(ratio, ratio);
  drawTerrain(ctx, extent, extent, left);
  ctx.translate(left, top);
  drawRange(ctx, width, height);
  ctx.lineCap = 'round';
  for (const { source, target } of links) {
    const a = sites[source],
      b = sites[target];
    if (!a || !b) continue;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const x = (a.x + b.x) / 2 + Math.sin(angle) * 85,
      y = (a.y + b.y) / 2 - Math.cos(angle) * 85;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(x, y, b.x, b.y);
    ctx.setLineDash([]);
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#68543266';
    ctx.stroke();
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#e7bf7f';
    ctx.stroke();
    ctx.setLineDash([3, 7]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#77552b';
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.save();
    ctx.translate((a.x + 2 * x + b.x) / 4, (a.y + 2 * y + b.y) / 4);
    ctx.rotate(angle);
    ctx.fillStyle = '#573e26';
    ctx.beginPath();
    ctx.moveTo(7, 0);
    ctx.lineTo(-5, -6);
    ctx.lineTo(-5, 6);
    ctx.fill();
    ctx.restore();
  }
  sites.forEach((camp, i) => drawLodge(ctx, camp.x, camp.y, i));
}
