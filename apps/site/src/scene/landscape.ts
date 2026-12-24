import {
  HEIGHT,
  LAND,
  landLayer,
  prepareLayers,
  seededRandom,
  SKY,
  TOWER,
  WIDTH,
  type LayerName,
  type Time,
} from './terrain.ts';

export const COMPACT_WIDTH = 900;

export interface Camp {
  x: number;
  y: number;
  needsYou: boolean;
}

export interface Landscape {
  daylight: number;
  shiftX: number;
  shiftY: number;
  draw: () => void;
  point: (x: number, y: number) => { x: number; y: number };
}

interface LandscapeOptions {
  camps?: Camp[];
  sun?: { x: number; rise: number };
  daylight?: number;
  compactFooter?: number;
}

const DEPTH: Record<LayerName, number> = { far: 6, mid: 11, near: 17, hill: 24, front: 38 };
const STARS = 230;

function paintGlow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  strength: number,
): void {
  const fill = ctx.createRadialGradient(x, y, 0, x, y, radius);
  fill.addColorStop(0, color);
  fill.addColorStop(1, `${color}00`);
  ctx.globalAlpha = strength;
  ctx.fillStyle = fill;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  ctx.globalAlpha = 1;
}

function paintDisc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function paintTriangle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  half: number,
  height: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - half, y);
  ctx.lineTo(x, y - height);
  ctx.lineTo(x + half, y);
  ctx.fill();
}

function paintTent(ctx: CanvasRenderingContext2D, camp: Camp, darkness: number): void {
  const { x, y, needsYou } = camp;
  const color = needsYou ? '#ff8a4c' : '#ffd27a';
  const strength = (0.2 + darkness * 0.45) * (needsYou ? 1 : 0.8);
  paintGlow(ctx, x, y - 10, needsYou ? 123 : 84, color, strength);
  paintTriangle(ctx, x, y, 24, 31, color);
  paintTriangle(ctx, x, y, 7, 21, '#fff3cf');
}

function paintSky(ctx: CanvasRenderingContext2D, daylight: number, above: number): void {
  const fill = (colors: [string, string, string], strength: number, bottom: number) => {
    const gradient = ctx.createLinearGradient(0, -above, 0, bottom);
    colors.forEach((color, index) => gradient.addColorStop(index / 2, color));
    ctx.globalAlpha = strength;
    ctx.fillStyle = gradient;
    ctx.fillRect(0, -above, WIDTH, HEIGHT + above);
  };
  fill(SKY.night, 1, HEIGHT * 0.78);
  const next = seededRandom(77);
  ctx.fillStyle = '#e9f3e6';
  for (let i = 0; i < STARS; i += 1) {
    ctx.globalAlpha = (0.15 + next() * 0.7) * (1 - daylight);
    const size = 0.8 + next() * 1.6;
    ctx.fillRect(next() * WIDTH, next() ** 1.3 * 520 - above, size, size);
  }
  fill(SKY.day, daylight, HEIGHT * 0.78);
  fill(['#35596b', '#d99a86', '#ffc48a'], Math.sin(daylight * Math.PI) ** 2 * 0.85, 640);
  ctx.globalAlpha = 1;
}

function paintTowerLights(ctx: CanvasRenderingContext2D, darkness: number, waiting: boolean): void {
  const { x, floor, beacon } = TOWER;
  paintGlow(ctx, x, floor - 42, 190, '#ffce73', darkness * 0.5);
  for (let i = 0; i < 6; i += 1) {
    ctx.fillStyle = i > 3 ? '#f19a4f' : '#ffd989';
    ctx.fillRect(x - 63 + i * 21.5, floor - 66, 17, 27);
  }
  if (waiting) paintGlow(ctx, x, beacon, 100, '#ff7a3d', 0.9);
  paintDisc(ctx, x, beacon, 8, waiting ? '#ff7a3d' : '#2bb39a');
}

export function createLandscape(
  canvas: HTMLCanvasElement,
  {
    camps = [],
    sun = { x: 1310, rise: 262 },
    daylight = 0,
    compactFooter = 0,
  }: LandscapeOptions = {},
): Landscape {
  const ctx = canvas.getContext('2d');

  const frame = () => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width < COMPACT_WIDTH) {
      const scale = Math.min(520, Math.max(width, 410)) / 620;
      const left = Math.max(width / 2 - 1490 * scale, width - WIDTH * scale);
      return { width, height, scale, left, top: height - HEIGHT * scale - compactFooter };
    }
    const scale = Math.max(width / WIDTH, height / HEIGHT) * 1.04;
    return {
      width,
      height,
      scale,
      left: width - WIDTH * scale + 20 * scale,
      top: height - HEIGHT * scale + 9 * scale,
    };
  };

  const scene: Landscape = {
    daylight,
    shiftX: 0,
    shiftY: 0,
    point(x, y) {
      const { scale, left, top } = frame();
      return { x: x * scale + left, y: y * scale + top };
    },
    draw() {
      const { width, height, scale, left, top } = frame();
      if (!ctx || width === 0) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.setTransform(ratio * scale, 0, 0, ratio * scale, ratio * left, ratio * top);
      const { daylight: light, shiftX, shiftY } = scene;
      const darkness = 1 - light;
      paintSky(ctx, light, Math.max(0, top / scale));

      const sunX = sun.x + shiftX * 3;
      const sunY = 870 - light * (sun.rise + 80);
      paintGlow(ctx, sunX, sunY, 620, '#ff9a5c', 0.12 + Math.sin(light * Math.PI) * 0.6);
      paintDisc(ctx, sunX, sunY, 172, '#f9743f');

      const paintLayer = (name: LayerName) => {
        const paintAt = (time: Time, strength: number) => {
          if (strength === 0) return;
          const layer = landLayer(time, name);
          ctx.globalAlpha = strength;
          ctx.drawImage(
            layer.canvas,
            shiftX * DEPTH[name],
            layer.top + shiftY * DEPTH[name] * 0.4,
            WIDTH,
            HEIGHT - layer.top,
          );
        };
        if (light < 1) paintAt('night', 1);
        paintAt('day', light);
        ctx.globalAlpha = 1;
      };
      paintLayer('far');
      paintLayer('mid');
      paintLayer('near');
      paintLayer('hill');
      const below = Math.max(0, (height - top) / scale - HEIGHT) + 1;
      ctx.fillStyle = LAND.night.hill[0];
      ctx.fillRect(0, HEIGHT - 1, WIDTH, below);
      ctx.globalAlpha = light;
      ctx.fillStyle = LAND.day.hill[0];
      ctx.fillRect(0, HEIGHT - 1, WIDTH, below);
      ctx.globalAlpha = 1;

      ctx.save();
      ctx.translate(shiftX * DEPTH.hill, shiftY * DEPTH.hill * 0.4);
      paintTowerLights(
        ctx,
        darkness,
        camps.some((camp) => camp.needsYou),
      );
      for (const camp of camps) paintTent(ctx, camp, darkness);
      ctx.restore();
      paintLayer('front');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    },
  };
  return scene;
}

export function drawWhenNear(
  canvas: HTMLCanvasElement,
  times: Time[],
  draw: () => void,
): Promise<void> {
  return new Promise((resolve) => {
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        seen.disconnect();
        void Promise.all(times.map(prepareLayers)).then(() => {
          new ResizeObserver(draw).observe(canvas);
          resolve();
        });
      },
      { rootMargin: '600px' },
    );
    seen.observe(canvas);
  });
}
