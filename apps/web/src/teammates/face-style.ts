import type {
  TeammateColor,
  TeammateFace,
  TeammateShape,
  TeammateState,
} from '@spark-outpost/contracts';

const SHAPE_TRAIT: Record<TeammateShape, number> = {
  round: 0.11,
  organic: 0.35,
  boxy: 0.54,
  capsule: 0.65,
  nub: 0.745,
  cloud: 0.825,
  droplet: 0.8875,
  hexagon: 0.9325,
  sun: 0.965,
  triangle: 0.99,
};

const COLOR_HUE: Record<TeammateColor, number> = {
  ember: 24,
  gold: 48,
  moss: 112,
  teal: 172,
  sky: 205,
  violet: 262,
  plum: 318,
  rose: 348,
};

export const SHAPE_LABELS: Record<TeammateShape, string> = {
  round: 'Round',
  organic: 'Pebble',
  boxy: 'Boxy',
  capsule: 'Capsule',
  nub: 'Nub',
  cloud: 'Cloud',
  droplet: 'Droplet',
  hexagon: 'Hexagon',
  sun: 'Sun',
  triangle: 'Triangle',
};

export const COLOR_LABELS: Record<TeammateColor, string> = {
  ember: 'Ember',
  gold: 'Gold',
  moss: 'Moss',
  teal: 'Teal',
  sky: 'Sky',
  violet: 'Violet',
  plum: 'Plum',
  rose: 'Rose',
};

export type SparkLook = TeammateState | 'listening' | 'found';

export interface LookHints {
  found?: boolean;
  listening?: boolean;
}

const LOUD_STATES: ReadonlySet<TeammateState> = new Set(['needs_you', 'working', 'failed']);
const MOVING_LOOKS: ReadonlySet<SparkLook> = new Set([
  'needs_you',
  'working',
  'listening',
  'found',
]);

export interface FaceRender {
  seed: string;
  hue: number;
  tone: number;
  traits: { shape: number };
}

export function faceRender(face: TeammateFace): FaceRender {
  return {
    seed: `teammate:${face.shape}:${face.color}`,
    hue: COLOR_HUE[face.color],
    tone: 0.5,
    traits: { shape: SHAPE_TRAIT[face.shape] },
  };
}

export function colorHue(color: TeammateColor): number {
  return COLOR_HUE[color];
}

export function shapeTrait(shape: TeammateShape): number {
  return SHAPE_TRAIT[shape];
}

export function sparkLook(state: TeammateState, hints: LookHints = {}): SparkLook {
  if (LOUD_STATES.has(state)) return state;
  if (hints.listening) return 'listening';
  return hints.found ? 'found' : state;
}

export function lookMoves(look: SparkLook): boolean {
  return MOVING_LOOKS.has(look);
}

const FOUND_BADGE_MAX = 9;

export function foundBadge(found: number): string {
  return found > FOUND_BADGE_MAX ? `${FOUND_BADGE_MAX}+` : String(found);
}
