import { BaseWindow } from 'electron';
import { remoteSparkWindowTitle } from '@spark-outpost/contracts';
import { hideWhileLocked } from '../app-lock-windows.ts';
import {
  createRemoteSparkViews,
  type RemoteSparkOpen,
  type RemoteSparkSurface,
  type RemoteSparkSurfaceHooks,
} from './views.ts';

const WINDOW_SIZE = { width: 1280, height: 860, minWidth: 720, minHeight: 520 } as const;

export function openRemoteSparkWindow(
  spark: RemoteSparkOpen,
  hooks: RemoteSparkSurfaceHooks,
): RemoteSparkSurface {
  const title = remoteSparkWindowTitle(spark.name, spark.hostname);
  const window = new BaseWindow({ ...WINDOW_SIZE, title, autoHideMenuBar: true });
  const views = createRemoteSparkViews(spark, hooks, {
    place: 'window',
    size: () => window.getContentSize(),
    alive: () => !window.isDestroyed(),
  });
  for (const view of views.all) window.contentView.addChildView(view);
  views.layOut();
  window.on('resize', views.layOut);
  window.on('focus', views.focus);
  hideWhileLocked(window, hooks.gate);
  window.on('closed', () => {
    views.dispose();
    hooks.closed();
  });

  return {
    place: 'window',
    window: () => (window.isDestroyed() ? null : window),
    focus() {
      if (window.isDestroyed()) return;
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
    },
    close() {
      views.dispose();
      if (!window.isDestroyed()) window.destroy();
    },
  };
}
