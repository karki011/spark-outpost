import type { BrowserBounds } from './browser.ts';

export const DEVTOOLS_SHARE = 0.45;
export const DEVTOOLS_SHARE_MIN = 0.1;
export const DEVTOOLS_SHARE_MAX = 0.9;
export const DEVTOOLS_GAP = 6;
export const DEVTOOLS_MIN = 60;
export const DEVTOOLS_PAGE_MIN = 80;

export interface DockedBounds {
  page: BrowserBounds;
  devtools: BrowserBounds;
}

export function clampDevtoolsShare(share: number): number {
  if (!Number.isFinite(share)) return DEVTOOLS_SHARE;
  return Math.min(DEVTOOLS_SHARE_MAX, Math.max(DEVTOOLS_SHARE_MIN, share));
}

export function dockDevtools(bounds: BrowserBounds, share = DEVTOOLS_SHARE): DockedBounds {
  const room = Math.max(0, bounds.height - DEVTOOLS_GAP);
  const wanted = Math.round(room * (1 - clampDevtoolsShare(share)));
  const roomy = room - DEVTOOLS_PAGE_MIN >= DEVTOOLS_MIN;
  const page = Math.min(
    roomy ? room - DEVTOOLS_MIN : room,
    Math.max(Math.min(DEVTOOLS_PAGE_MIN, room), wanted),
  );
  const top = bounds.y + page + DEVTOOLS_GAP;
  return {
    page: { ...bounds, height: page },
    devtools: { ...bounds, y: top, height: Math.max(0, bounds.y + bounds.height - top) },
  };
}
