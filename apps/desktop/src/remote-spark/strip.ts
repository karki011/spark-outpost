import { session, type Session } from 'electron';
import type { RemoteSparkPlace } from '@spark-outpost/contracts';
import { escaped } from './load-state.ts';

export const FRAME_WIDTH = 3;
export const TILE_WIDTH = 70;
export const TILE_HEIGHT = 76;
export const NOTE_HEIGHT = 24;
export const STRIP_PARTITION = 'spark-window-strip';
export const SIGN_IN_NOTE =
  'Use the emailed code in this window. Other sign-in options don’t work here.';
export const REMOTE_WORD = 'Remote';
export const TILE_LABEL = 'Computers';

const PAGE_PREFIX = 'data:text/html;charset=utf-8,';
const MENU_URL = 'https://strip.spark-outpost.invalid/menu';

interface ViewBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FrameLayout {
  frame: ViewBounds;
  remote: ViewBounds;
  tile: ViewBounds;
}

export function stripLayout(width: number, height: number, noted = false): FrameLayout {
  const top = FRAME_WIDTH + (noted ? NOTE_HEIGHT : 0);
  return {
    frame: { x: 0, y: 0, width, height },
    remote: {
      x: FRAME_WIDTH,
      y: top,
      width: Math.max(0, width - 2 * FRAME_WIDTH),
      height: Math.max(0, height - top - FRAME_WIDTH),
    },
    tile: { x: FRAME_WIDTH, y: FRAME_WIDTH, width: TILE_WIDTH, height: TILE_HEIGHT },
  };
}

export const MENU_POINT = { x: FRAME_WIDTH + TILE_WIDTH + 4, y: FRAME_WIDTH } as const;

export function tileMenuUrl(): string {
  return MENU_URL;
}

export function isTileMenu(url: string): boolean {
  return url === MENU_URL;
}

const COLORS = `
:root{--frame:#b34f00;--fill:#f8e4d3;--ink:#4a1d00;--soft:#8a3c00}
@media (prefers-color-scheme:dark){:root{--frame:#9d8aff;--fill:#272145;--ink:#e3ddff;--soft:#c9bfff}}
@media (prefers-contrast:more){:root{--frame:CanvasText;--fill:Canvas;--ink:CanvasText;--soft:CanvasText}}`;

function page(title: string, style: string, body: string): string {
  const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
<style>${COLORS}
html,body{margin:0;height:100%;overflow:hidden}
body{box-sizing:border-box;font:12px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--ink);cursor:default;user-select:none;-webkit-user-select:none;white-space:nowrap}
${style}
</style>
${body}
</html>`;
  return `${PAGE_PREFIX}${encodeURIComponent(html)}`;
}

export function framePage(note: string | null): string {
  const style = `body{background:var(--frame)}
p{margin:0;padding:0 12px 0 ${TILE_WIDTH + 12}px;height:${NOTE_HEIGHT}px;line-height:${NOTE_HEIGHT}px;margin-top:${FRAME_WIDTH}px;background:var(--fill);overflow:hidden;text-overflow:ellipsis}`;
  return page('Remote control', style, note === null ? '' : `<p>${escaped(note)}</p>`);
}

function initial(name: string): string {
  const first = [...name.trim()][0] ?? '?';
  return escaped(first.toUpperCase());
}

export function tilePage(name: string, hostname: string): string {
  const style = `body{background:var(--frame);padding:0 1px 1px 0}
a{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;box-sizing:border-box;height:100%;padding:0 4px;background:var(--fill);border-radius:0 0 10px 0;color:inherit;text-decoration:none;cursor:default}
a:hover{filter:brightness(1.08)}
a:focus-visible{outline:2px solid var(--frame);outline-offset:-4px}
.mark{display:grid;place-items:center;width:24px;height:24px;box-sizing:border-box;border:1.5px solid;border-radius:6px;font-weight:700}
b{max-width:100%;overflow:hidden;text-overflow:ellipsis;font-weight:600}
i{display:flex;align-items:center;gap:3px;font-style:normal;color:var(--soft)}
svg{flex:none}
@media (prefers-contrast:more){a:hover{filter:none;text-decoration:underline}a:focus-visible{outline:3px solid Highlight}}`;
  const label = `${TILE_LABEL}: ${name}, ${REMOTE_WORD.toLowerCase()} at ${hostname}`;
  const body = `<a href="${MENU_URL}" aria-haspopup="menu" aria-label="${escaped(label)}" title="${escaped(`${name} · ${hostname}`)}">
<span class="mark" aria-hidden="true">${initial(name)}</span>
<b>${escaped(name)}</b>
<i><svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="12" height="8" rx="1.2"/><path d="M5 14h6"/></svg>${REMOTE_WORD}</i>
</a>`;
  return page(escaped(name), style, body);
}

export function placeActions(
  place: RemoteSparkPlace,
  movable: boolean,
): readonly RemoteSparkPlace[] {
  if (!movable) return [];
  return place === 'here' ? ['window'] : ['here'];
}

export function stripSession(): Session {
  const target = session.fromPartition(STRIP_PARTITION);
  if (target === session.defaultSession) {
    throw new Error('The remote Spark strip never uses the app session.');
  }
  target.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  target.setPermissionCheckHandler(() => false);
  target.setDevicePermissionHandler(() => false);
  target.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !details.url.startsWith(PAGE_PREFIX) });
  });
  return target;
}
