import type { BrowserBounds } from '@spark-outpost/contracts';
import { clampDevtoolsShare, DEVTOOLS_SHARE } from './devtools-split.ts';
import type { PaneTab } from './tab.ts';

export const DEVTOOLS_GAP = 6;
export const DEVTOOLS_MIN = 60;
const PAGE_MIN = 80;

export interface DockedBounds {
  page: BrowserBounds;
  devtools: BrowserBounds;
}

export function dockDevtools(bounds: BrowserBounds, share = DEVTOOLS_SHARE): DockedBounds {
  const room = Math.max(0, bounds.height - DEVTOOLS_GAP);
  const wanted = Math.round(room * (1 - clampDevtoolsShare(share)));
  const roomy = room - PAGE_MIN >= DEVTOOLS_MIN;
  const page = Math.min(
    roomy ? room - DEVTOOLS_MIN : room,
    Math.max(Math.min(PAGE_MIN, room), wanted),
  );
  const top = bounds.y + page + DEVTOOLS_GAP;
  return {
    page: { ...bounds, height: page },
    devtools: { ...bounds, y: top, height: Math.max(0, bounds.y + bounds.height - top) },
  };
}

export function showTab(
  tab: PaneTab,
  bounds: BrowserBounds | null,
  zoomed: (bounds: BrowserBounds) => BrowserBounds,
  share = DEVTOOLS_SHARE,
): void {
  const view = tab.view();
  if (!view) return;
  const tools = tab.devtoolsView();
  const visible =
    bounds !== null && bounds.width > 0 && bounds.height > 0 && tab.currentUrl() !== 'about:blank';
  if (visible) {
    const docked = tools ? dockDevtools(bounds, share) : null;
    const page = zoomed(docked ? docked.page : bounds);
    view.setBounds(page);
    tab.pickOverlay?.setBounds(page);
    if (docked) tools?.setBounds(zoomed(docked.devtools));
  }
  if (visible && !tab.shown) tab.media.syncZoom();
  view.setVisible(visible);
  tab.pickOverlay?.setVisible(visible);
  tools?.setVisible(visible && tools.getBounds().height > 0);
  tab.shown = visible;
}
