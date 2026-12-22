import type { BrowserWindow } from 'electron';

type FindWindow = Pick<BrowserWindow, 'isDestroyed' | 'isFocused'> & {
  webContents: Pick<BrowserWindow['webContents'], 'isDevToolsFocused'>;
};

export function takesFind(window: FindWindow | null): boolean {
  return (
    window !== null &&
    !window.isDestroyed() &&
    window.isFocused() &&
    !window.webContents.isDevToolsFocused()
  );
}
