import { wait } from '../motion.ts';

export const WIDTH = 1800;
export const HEIGHT = 900;

type Shades = [base: string, light: string, dark: string];
type Ridge = (x: number) => number;
type LandName = 'far' | 'mid' | 'near' | 'hill';
export type LayerName = LandName | 'front';
export type Time = 'day' | 'night';

export const SKY: Record<Time, [string, string, string]> = {
  day: ['#f9f8f1', '#f6f1e2', '#f3e3c8'],
  night: ['#071a20', '#0f3236', '#2a5a55'],
};

export const LAND: Record<Time, Record<LandName, Shades> & { pine: string }> = {
  day: {
    far: ['#c5dacd', '#eef4ec', '#8fb8a8'],
    mid: ['#6fa997', '#cfe3d8', '#3b8272'],
    near: ['#2f7566', '#8fc0b0', '#19594d'],
    hill: ['#13483f', '#3f7f70', '#0c332d'],
    pine: '#0d332f',
  },
  night: {
    far: ['#1f4d4c', '#3a6d69', '#163c3d'],
    mid: ['#153d3d', '#2a5b58', '#0f2f31'],
    near: ['#0f2f30', '#22504c', '#0a2325'],
    hill: ['#0a2224', '#1b423f', '#06181a'],
    pine: '#05171a',
  },
};

const LAYER_SCALE = 1.25;
const JITTER_POINTS = 460;

export function seededRandom(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) % 4294967296;
    return value / 4294967296;
  };
}

function ridge(
  seed: number,
  base: number,
  peaks: [center: number, height: number, width: number][],
  roughness: number,
): Ridge {
  const next = seededRandom(seed);
  const jitter = Array.from({ length: JITTER_POINTS }, () => next() - 0.5);
  return (x) => {
    const lift = peaks.reduce(
      (sum, [center, height, width]) =>
        sum + height * Math.max(0, 1 - Math.abs(x - center) / width),
      0,
    );
    const at = Math.max(0, x + 20) / 4;
    const index = Math.floor(at);
    const blend = at - index;
    const noise =
      (jitter[index % JITTER_POINTS] ?? 0) * (1 - blend) +
      (jitter[(index + 1) % JITTER_POINTS] ?? 0) * blend;
    return base - lift + noise * roughness + Math.sin(x / 97 + seed) * roughness * 0.9;
  };
}

const RIDGES: Record<LandName, Ridge> = {
  far: ridge(
    3,
    640,
    [
      [420, 90, 330],
      [900, 330, 420],
      [760, 60, 160],
      [1660, 250, 330],
      [1790, 170, 260],
    ],
    13,
  ),
  mid: ridge(
    11,
    735,
    [
      [330, 90, 380],
      [880, 210, 470],
      [1700, 150, 420],
    ],
    11,
  ),
  near: ridge(
    23,
    820,
    [
      [620, 60, 420],
      [1100, 110, 420],
      [1780, 150, 380],
    ],
    9,
  ),
  hill: ridge(
    31,
    900,
    [
      [1560, 335, 780],
      [250, 60, 420],
    ],
    7,
  ),
};

const TOWER_X = 1560;
const TOWER_GROUND = RIDGES.hill(TOWER_X) + 22;
export const TOWER = { x: TOWER_X, floor: TOWER_GROUND - 104, beacon: TOWER_GROUND - 358 };

export interface Layer {
  canvas: HTMLCanvasElement;
  top: number;
}

function paintLayer(top: number, draw: (ctx: CanvasRenderingContext2D) => void): Layer {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * LAYER_SCALE;
  canvas.height = (HEIGHT - top) * LAYER_SCALE;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(LAYER_SCALE, LAYER_SCALE);
    ctx.translate(0, -top);
    draw(ctx);
  }
  return { canvas, top };
}

function paintLand(
  ctx: CanvasRenderingContext2D,
  top: Ridge,
  [base, light, dark]: Shades,
  seed: number,
  strokes: number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, HEIGHT);
  for (let x = 0; x <= WIDTH; x += 2) ctx.lineTo(x, top(x));
  ctx.lineTo(WIDTH, HEIGHT);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const next = seededRandom(seed);
  for (let i = 0; i < strokes; i += 1) {
    const x = next() * WIDTH;
    const y = top(x) + next() ** 1.4 * (HEIGHT - top(x));
    const length = 7 + next() * 20;
    const angle = -0.9 + (next() - 0.5) * 1.2;
    ctx.strokeStyle = next() > 0.46 ? light : dark;
    ctx.globalAlpha = 0.18 + next() * 0.5;
    ctx.lineWidth = 0.6 + next() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    ctx.stroke();
  }
  ctx.restore();
}

function paintPine(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  height: number,
  next: () => number,
): void {
  ctx.fillRect(x - height * 0.018, y - height, height * 0.036, height);
  const tiers = 6 + Math.floor(height / 40);
  for (let i = 0; i < tiers; i += 1) {
    const at = i / tiers;
    const spread = height * (0.05 + at * 0.2) * (0.8 + next() * 0.45);
    const tip = y - height * (0.97 - at * 0.86);
    const drop = height * (0.15 + next() * 0.06);
    ctx.beginPath();
    ctx.moveTo(x, tip);
    ctx.lineTo(x + spread, tip + drop);
    ctx.lineTo(x + spread * 0.45, tip + drop * 0.86);
    ctx.lineTo(x, tip + drop * 1.1);
    ctx.lineTo(x - spread * 0.5, tip + drop * 0.84);
    ctx.lineTo(x - spread * (0.85 + next() * 0.3), tip + drop);
    ctx.fill();
  }
}

function paintForest(
  ctx: CanvasRenderingContext2D,
  top: Ridge,
  color: string,
  seed: number,
  count: number,
  [low, high]: [number, number],
  keep: (x: number) => boolean = () => true,
): void {
  const next = seededRandom(seed);
  ctx.fillStyle = color;
  for (let i = 0; i < count; i += 1) {
    const x = next() * WIDTH;
    const height = low + next() * (high - low);
    const down = next() * 26;
    if (keep(x)) paintPine(ctx, x, top(x) + down + 4, height, next);
  }
}

function strokeLines(
  ctx: CanvasRenderingContext2D,
  width: number,
  lines: [number, number, number, number][],
): void {
  ctx.lineWidth = width;
  ctx.beginPath();
  for (const [fromX, fromY, toX, toY] of lines) {
    ctx.moveTo(fromX, fromY);
    ctx.lineTo(toX, toY);
  }
  ctx.stroke();
}

function paintTower(ctx: CanvasRenderingContext2D, color: string): void {
  const { x, floor } = TOWER;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  strokeLines(ctx, 8, [
    [x - 50, floor, x - 68, TOWER_GROUND],
    [x + 50, floor, x + 68, TOWER_GROUND],
  ]);
  strokeLines(ctx, 4, [
    [x - 52, floor + 8, x + 62, TOWER_GROUND - 30],
    [x + 52, floor + 8, x - 62, TOWER_GROUND - 30],
  ]);
  ctx.fillRect(x - 98, floor - 8, 196, 11);
  ctx.fillRect(x - 74, floor - 76, 148, 72);
  ctx.lineWidth = 2.5;
  ctx.strokeRect(x - 96, floor - 38, 192, 30);
  ctx.beginPath();
  ctx.moveTo(x - 100, floor - 72);
  ctx.lineTo(x, floor - 116);
  ctx.lineTo(x + 100, floor - 72);
  ctx.fill();
  ctx.fillRect(x - 2.5, floor - 250, 5, 140);
  ctx.fillRect(x - 20, floor - 214, 40, 4);
  ctx.fillRect(x - 14, floor - 196, 28, 4);
  strokeLines(ctx, 1.4, [
    [x, floor - 190, x - 60, floor - 90],
    [x, floor - 190, x + 60, floor - 90],
  ]);
}

const FRONT_PINES: [x: number, height: number][] = [
  [40, 190],
  [118, 240],
  [190, 170],
  [330, 210],
  [560, 165],
  [640, 130],
  [1782, 250],
];

type LayerPainter = (time: Time) => Layer;

const PAINTERS: Record<LayerName, LayerPainter> = {
  far: (time) => paintLayer(240, (ctx) => paintLand(ctx, RIDGES.far, LAND[time].far, 5, 15000)),
  mid: (time) =>
    paintLayer(440, (ctx) => {
      const { mid } = LAND[time];
      paintForest(ctx, RIDGES.mid, mid[2], 41, 120, [12, 30]);
      paintLand(ctx, RIDGES.mid, mid, 7, 13000);
    }),
  near: (time) =>
    paintLayer(580, (ctx) => {
      const { near } = LAND[time];
      paintForest(ctx, RIDGES.near, near[2], 43, 170, [20, 52]);
      paintLand(ctx, RIDGES.near, near, 9, 9000);
    }),
  hill: (time) =>
    paintLayer(180, (ctx) => {
      const { hill, pine } = LAND[time];
      const clearOfTower = (x: number) => Math.abs(x - TOWER.x) > 130;
      paintForest(ctx, RIDGES.hill, pine, 47, 105, [32, 86], clearOfTower);
      paintTower(ctx, pine);
      paintLand(ctx, RIDGES.hill, hill, 13, 10000);
    }),
  front: (time) =>
    paintLayer(640, (ctx) => {
      const next = seededRandom(91);
      ctx.fillStyle = LAND[time].pine;
      for (const [x, height] of FRONT_PINES) paintPine(ctx, x, HEIGHT + 14, height, next);
    }),
};

const LAYER_NAMES: LayerName[] = ['far', 'mid', 'near', 'hill', 'front'];
const painted: Record<Time, Partial<Record<LayerName, Layer>>> = { day: {}, night: {} };

export function landLayer(time: Time, name: LayerName): Layer {
  return (painted[time][name] ??= PAINTERS[name](time));
}

export async function prepareLayers(time: Time): Promise<void> {
  for (const name of LAYER_NAMES) {
    if (painted[time][name]) continue;
    landLayer(time, name);
    await wait(0);
  }
}
