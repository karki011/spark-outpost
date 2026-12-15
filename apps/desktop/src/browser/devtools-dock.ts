import { DEVTOOLS_SHARE, dockDevtools, type BrowserBounds } from '@spark-outpost/contracts';
import type { PaneTab } from './tab.ts';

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
