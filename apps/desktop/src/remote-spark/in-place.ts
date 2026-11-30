import type { BrowserWindow } from 'electron';
import { appLockGate } from '../app-lock-gate.ts';
import {
  createRemoteSparkViews,
  type RemoteSparkOpen,
  type RemoteSparkSurface,
  type RemoteSparkSurfaceHooks,
} from './views.ts';

export function showRemoteSparkHere(
  spark: RemoteSparkOpen,
  hooks: RemoteSparkSurfaceHooks,
  window: BrowserWindow,
): RemoteSparkSurface {
  const gate = hooks.gate ?? appLockGate;
  const views = createRemoteSparkViews(spark, hooks, {
    place: 'here',
    size: () => window.getContentSize(),
    alive: () => !window.isDestroyed(),
  });
  let closed = false;
  const cover = (locked: boolean) => {
    views.setVisible(!locked);
    if (window.isDestroyed()) return;
    if (locked) window.webContents.focus();
    else views.focus();
  };
  const stopGate = gate.onLockedChange(cover);
  const end = () => {
    if (closed) return;
    closed = true;
    stopGate();
    window.off('resize', views.layOut);
    window.off('closed', end);
    if (!window.isDestroyed()) {
      for (const view of views.all) window.contentView.removeChildView(view);
      window.webContents.focus();
    }
    views.dispose();
    hooks.closed();
  };
  views.setVisible(!gate.locked());
  for (const view of views.all) window.contentView.addChildView(view);
  views.layOut();
  window.on('resize', views.layOut);
  window.on('closed', end);
  if (!gate.locked()) views.focus();

  return {
    place: 'here',
    window: () => (closed || window.isDestroyed() ? null : window),
    raise() {
      if (closed || window.isDestroyed()) return;
      for (const view of views.all) window.contentView.addChildView(view);
    },
    focus() {
      if (closed || window.isDestroyed()) return;
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
      if (!gate.locked()) views.focus();
    },
    close: end,
  };
}
