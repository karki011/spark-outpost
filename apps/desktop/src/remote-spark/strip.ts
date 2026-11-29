import { session, type Session } from 'electron';
import type { RemoteSparkPlace } from '@spark-outpost/contracts';
import { escaped } from './load-state.ts';

export const STRIP_HEIGHT = 36;
export const STRIP_NOTE_HEIGHT = 24;
export const STRIP_PARTITION = 'spark-window-strip';
export const SIGN_IN_NOTE =
  'Use the emailed code in this window. Other sign-in options don’t work here.';

const PAGE_PREFIX = 'data:text/html;charset=utf-8,';
const ACTION_ORIGIN = 'https://strip.spark-outpost.invalid';

export type StripAction = 'switch' | 'window' | 'here';

export const SWITCH_LABEL = 'Switch computer';
const ACTION_LABELS: Record<Exclude<StripAction, 'switch'>, string> = {
  window: 'Open in new window',
  here: 'Show in main window',
};
const PLACE_ACTIONS: Record<RemoteSparkPlace, readonly StripAction[]> = {
  here: ['switch', 'window'],
  window: ['here'],
};
const CHEVRON =
  '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5 6 7.5l3-3"/></svg>';
const NEW_WINDOW =
  '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h4v4M13 3 7.5 8.5M11 9.5V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2.5"/></svg>';

export interface StripContent {
  place: RemoteSparkPlace;
  note: string | null;
  movable?: boolean;
}

export function stripActions(place: RemoteSparkPlace, movable: boolean): readonly StripAction[] {
  return PLACE_ACTIONS[place].filter((action) => movable || action === 'switch');
}

interface ViewBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function stripActionUrl(action: StripAction): string {
  return `${ACTION_ORIGIN}/${action}`;
}

export function stripAction(
  url: string,
  place: RemoteSparkPlace,
  movable = true,
): StripAction | null {
  return stripActions(place, movable).find((action) => stripActionUrl(action) === url) ?? null;
}

export function stripHeight(noted: boolean): number {
  return noted ? STRIP_HEIGHT + STRIP_NOTE_HEIGHT : STRIP_HEIGHT;
}

export function stripLayout(
  width: number,
  height: number,
  noted = false,
): { strip: ViewBounds; remote: ViewBounds } {
  const top = stripHeight(noted);
  return {
    strip: { x: 0, y: 0, width, height: top },
    remote: { x: 0, y: top, width, height: Math.max(0, height - top) },
  };
}

function control(action: Exclude<StripAction, 'switch'>): string {
  const label = ACTION_LABELS[action];
  if (action === 'here') return `<a href="${stripActionUrl(action)}">${label}</a>`;
  return `<a class="icon" href="${stripActionUrl(action)}" aria-label="${label}" title="${label}">${NEW_WINDOW}</a>`;
}

function controls(place: RemoteSparkPlace, movable: boolean): string {
  return stripActions(place, movable)
    .filter((action) => action !== 'switch')
    .map(control)
    .join('');
}

function named(name: string, place: RemoteSparkPlace): string {
  if (place === 'window') return `<span>${escaped(name)}</span>`;
  return `<a class="switch" href="${stripActionUrl('switch')}" aria-haspopup="menu" title="${SWITCH_LABEL}"><span>${escaped(name)}</span>${CHEVRON}</a>`;
}

export function stripPage(
  name: string,
  hostname: string,
  content: StripContent = { place: 'window', note: null },
): string {
  const note = content.note === null ? '' : `\n<p>${escaped(content.note)}</p>`;
  const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="color-scheme" content="light dark">
<title>Remote control</title>
<style>
html,body{margin:0;height:100%;overflow:hidden}
body{display:flex;flex-direction:column;box-sizing:border-box;font:13px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#f8e4d3;color:#4a1d00;border-bottom:1px solid #b34f00;cursor:default;user-select:none;-webkit-user-select:none;white-space:nowrap}
header{display:flex;flex:none;align-items:center;gap:8px;box-sizing:border-box;height:34px;padding:0 12px}
svg{flex:none}
strong{flex:none;font-weight:600}
span{flex:0 1 auto;min-width:0;max-width:30%;overflow:hidden;text-overflow:ellipsis}
header>span:last-of-type{max-width:none;opacity:.8}
a.switch{flex:0 1 auto;min-width:0;max-width:30%;gap:4px;padding:0 8px}
a.switch span{max-width:none}
a.icon{width:28px;padding:0;justify-content:center}
nav{display:flex;flex:none;gap:6px;margin-left:auto}
a{display:inline-flex;align-items:center;box-sizing:border-box;height:28px;padding:0 10px;border:1px solid;border-radius:6px;color:inherit;font-weight:500;text-decoration:none;cursor:default}
a:hover{background:rgb(74 29 0/.1)}
a:focus-visible{outline:2px solid;outline-offset:1px}
p{flex:none;margin:0;padding:0 12px;height:${STRIP_NOTE_HEIGHT}px;line-height:20px;overflow:hidden;text-overflow:ellipsis}
@media (prefers-color-scheme:dark){body{background:#272145;color:#e3ddff;border-bottom-color:#9d8aff}a:hover{background:rgb(227 221 255/.14)}}
@media (prefers-contrast:more){body{background:Canvas;color:CanvasText;border-bottom:2px solid CanvasText}header>span:last-of-type{opacity:1}a{border-width:2px}a:hover{background:none;text-decoration:underline}a:focus-visible{outline:3px solid Highlight;outline-offset:0}}
</style>
<header>
<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="10" height="7" rx="1.2"/><path d="M1.5 12.5h13"/></svg>
<strong>Remote control</strong>
${named(name, content.place)}
<span>${escaped(hostname)}</span>
<nav>${controls(content.place, content.movable ?? true)}</nav>
</header>${note}
</html>`;
  return `${PAGE_PREFIX}${encodeURIComponent(html)}`;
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
