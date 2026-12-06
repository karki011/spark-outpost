import { describe, expect, it, vi } from 'vitest';
import {
  applyBackgroundLaunch,
  fromBackgroundLaunch,
  isBackgroundLaunch,
  keepHidden,
  type PresentableWindow,
} from './background-launch.ts';

function fakeWindow() {
  const calls: string[] = [];
  const window: PresentableWindow = {
    show: () => void calls.push('show'),
    showInactive: () => void calls.push('showInactive'),
    focus: () => void calls.push('focus'),
    moveTop: () => void calls.push('moveTop'),
  };
  return { window, calls };
}

function fakeApp() {
  const listeners: ((event: unknown, window: PresentableWindow) => void)[] = [];
  const dock = { hide: vi.fn() };
  const setActivationPolicy = vi.fn();
  return {
    dock,
    setActivationPolicy,
    on: (
      _event: 'browser-window-created',
      listener: (event: unknown, window: PresentableWindow) => void,
    ) => {
      listeners.push(listener);
    },
    create: (window: PresentableWindow) => listeners.forEach((listener) => listener({}, window)),
  };
}

describe('isBackgroundLaunch', () => {
  it('is on only for the exact value 1', () => {
    expect(isBackgroundLaunch({ SPARK_BACKGROUND_LAUNCH: '1' })).toBe(true);
    expect(isBackgroundLaunch({ SPARK_BACKGROUND_LAUNCH: 'true' })).toBe(false);
    expect(isBackgroundLaunch({ SPARK_BACKGROUND_LAUNCH: '0' })).toBe(false);
    expect(isBackgroundLaunch({})).toBe(false);
  });
});

describe('keepHidden', () => {
  it('stops a window from showing, focusing or moving to the top', () => {
    const { window, calls } = fakeWindow();
    keepHidden(window);
    window.show();
    window.showInactive();
    window.focus();
    window.moveTop();
    expect(calls).toEqual([]);
  });
});

describe('applyBackgroundLaunch', () => {
  it('hides the Dock icon and takes the accessory policy on macOS', () => {
    const app = fakeApp();
    applyBackgroundLaunch(app, 'darwin');
    expect(app.dock.hide).toHaveBeenCalledOnce();
    expect(app.setActivationPolicy).toHaveBeenCalledWith('accessory');
  });

  it('leaves the Dock and activation policy alone on other platforms', () => {
    const app = fakeApp();
    applyBackgroundLaunch(app, 'win32');
    expect(app.dock.hide).not.toHaveBeenCalled();
    expect(app.setActivationPolicy).not.toHaveBeenCalled();
  });

  it('keeps every window created afterwards hidden', () => {
    const app = fakeApp();
    applyBackgroundLaunch(app, 'linux');
    const { window, calls } = fakeWindow();
    app.create(window);
    window.show();
    window.focus();
    expect(calls).toEqual([]);
  });
});

describe('fromBackgroundLaunch', () => {
  it('accepts only an object whose background is true', () => {
    expect(fromBackgroundLaunch({ background: true })).toBe(true);
    expect(fromBackgroundLaunch({ background: 'true' })).toBe(false);
    expect(fromBackgroundLaunch({})).toBe(false);
    expect(fromBackgroundLaunch(null)).toBe(false);
    expect(fromBackgroundLaunch('background')).toBe(false);
  });
});
