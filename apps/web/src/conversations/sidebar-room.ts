export const FLOAT_BELOW = 420;
export const DOCK_ABOVE = 480;
export const SPLIT_FLOAT_BELOW = 360;
export const SPLIT_DOCK_ABOVE = 420;

interface RoomFacts {
  rooms: readonly number[];
  sideInLayout: number;
  sideWidth: number;
  floating: boolean;
}

export function floatsSidebar({ rooms, sideInLayout, sideWidth, floating }: RoomFacts): boolean {
  if (rooms.length === 0) return floating;
  const narrowest = Math.min(...rooms);
  const room = narrowest + (sideInLayout - sideWidth) / rooms.length;
  const split = rooms.length > 1;
  if (floating) return room < (split ? SPLIT_DOCK_ABOVE : DOCK_ABOVE);
  return room < (split ? SPLIT_FLOAT_BELOW : FLOAT_BELOW);
}

export function dockedSideWidth(saved: number | null, fallback: number, viewport: number): number {
  const defaultWidth = viewport <= 1000 ? 248 : viewport <= 1240 ? 280 : fallback;
  return Math.min(saved ?? defaultWidth, viewport * (viewport <= 1000 ? 0.32 : 0.36));
}
