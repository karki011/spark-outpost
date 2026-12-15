export const DEVTOOLS_SHARE = 0.45;
export const DEVTOOLS_SHARE_MIN = 0.1;
export const DEVTOOLS_SHARE_MAX = 0.9;

export function clampDevtoolsShare(share: number): number {
  if (!Number.isFinite(share)) return DEVTOOLS_SHARE;
  return Math.min(DEVTOOLS_SHARE_MAX, Math.max(DEVTOOLS_SHARE_MIN, share));
}
