// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestSettingFocus, takeSettingFocus } from './setting-focus.ts';
import { requestSettings } from './settings-request.ts';
import { parseSettingsRoute } from './settings-route.ts';
import { useSettingsState } from './use-settings-state.ts';

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

afterEach(() => {
  cleanup();
  delete (window as { sparkDesktop?: unknown }).sparkDesktop;
  window.history.replaceState(null, '', '/');
});

describe('settings routes', () => {
  it('reads a section, and the provider route as AI providers', () => {
    expect(parseSettingsRoute('#/settings/notifications')).toBe('notifications');
    expect(parseSettingsRoute('#/settings/providers/claude')).toBe('ai');
    expect(parseSettingsRoute('#/settings/nope')).toBeNull();
    expect(parseSettingsRoute('#/docs/settings')).toBeNull();
    expect(parseSettingsRoute('#/settings/%E0')).toBeNull();
  });
});

describe('useSettingsState in a browser', () => {
  it('opens the sheet from a deep link and leaves the link when it closes', () => {
    window.history.replaceState(null, '', '/#/settings/notifications');
    const { result } = renderHook(() => useSettingsState(), { wrapper });
    expect(result.current[0]).toBe('notifications');
    act(() => result.current[1](null));
    expect(result.current[0]).toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('follows a settings link opened later', () => {
    const { result } = renderHook(() => useSettingsState(), { wrapper });
    act(() => {
      window.location.hash = '#/settings/chats';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(result.current[0]).toBe('chats');
  });
});

describe('desktop settings', () => {
  it('keeps row focus in the same page and reopens the last section from the menu', () => {
    const reportSettings = vi.fn();
    let command = (_: string) => {};
    Object.assign(window, {
      sparkDesktop: {
        menu: {
          reportSettings,
          onCommand: (cb: typeof command) => {
            command = cb;
            return () => undefined;
          },
        },
      },
    });
    const { result } = renderHook(() => useSettingsState(), { wrapper });
    expect(reportSettings).toHaveBeenLastCalledWith(false);
    act(() => {
      requestSettingFocus('On wide windows');
      requestSettings('chats');
    });
    expect(takeSettingFocus()).toBe('On wide windows');
    expect(result.current[0]).toBe('chats');
    expect(reportSettings).toHaveBeenLastCalledWith(true);
    act(() => command('close-settings'));
    expect(result.current[0]).toBeNull();
    expect(reportSettings).toHaveBeenLastCalledWith(false);
    act(() => result.current[1]('resume'));
    expect(result.current[0]).toBe('chats');
  });

  it('keeps the provider route until the dialog closes', () => {
    Object.assign(window, { sparkDesktop: { platform: 'darwin' } });
    window.history.replaceState(null, '', '/#/settings/providers/claude');
    const { result } = renderHook(() => useSettingsState(), { wrapper });
    expect(result.current[0]).toBe('ai');
    expect(window.location.hash).toBe('#/settings/providers/claude');
    act(() => result.current[1](null));
    expect(window.location.hash).toBe('');
  });
});
