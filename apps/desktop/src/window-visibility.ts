import type { BrowserWindow, SystemPreferences } from 'electron';

type Notifications = Pick<
  SystemPreferences,
  'subscribeLocalNotification' | 'unsubscribeLocalNotification'
>;

export function watchWindowVisibility(
  window: BrowserWindow,
  send: (onScreen: boolean) => void,
  mac?: Notifications,
) {
  let last: boolean | undefined;
  let layout: number | undefined;
  const stopLayout = () => {
    if (layout !== undefined) mac?.unsubscribeLocalNotification(layout);
    layout = undefined;
  };
  function report(force = true) {
    if (window.isDestroyed()) return;
    const visible = window.isVisible() && !window.isMinimized();
    if (!force && last === visible) return;
    last = visible;
    if (visible) stopLayout();
    else if (mac && layout === undefined)
      layout = mac.subscribeLocalNotification('NSWindowDidLayoutNotification', settle);
    send(visible);
  }
  function settle() {
    setImmediate(() => report(false));
  }
  const events = ['show', 'hide', 'minimize', 'restore', 'focus'] as const;
  for (const event of events) window.on(event as 'show', settle);
  const tokens = [
    'NSWindowDidOrderOffScreenNotification',
    'NSApplicationDidHideNotification',
    'NSApplicationDidUnhideNotification',
  ].map((name) => mac?.subscribeLocalNotification(name, settle));
  window.once('closed', () => {
    for (const event of events) window.off(event as 'show', settle);
    stopLayout();
    for (const token of tokens) if (token !== undefined) mac?.unsubscribeLocalNotification(token);
  });
  return report;
}
