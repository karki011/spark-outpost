import { useCallback, useEffect, useRef, useState } from 'react';
import { sparkDesktop } from '../desktop/desktop-bridge.ts';
import { useMenuCommand } from '../desktop/use-menu-command.ts';
import { clearSettingFocus } from './setting-focus.ts';
import { useSettingsRequests } from './settings-request.ts';
import { leaveSettingsRoute, parseSettingsRoute } from './settings-route.ts';
import type { SettingsSection } from './settings-sections.tsx';
import { useFollowReset } from './settings-sync.ts';

type SetSettings = (next: SettingsSection | 'resume' | null) => void;

export function useSettingsState(): [SettingsSection | null, SetSettings] {
  const [settings, setSettingsState] = useState(() => parseSettingsRoute(window.location.hash));
  const last = useRef<SettingsSection>(settings ?? 'spark');

  const setSettings = useCallback<SetSettings>((target) => {
    const next = target === 'resume' ? last.current : target;
    if (next === null) clearSettingFocus();
    else last.current = next;
    if (next === null || parseSettingsRoute(window.location.hash) !== next) leaveSettingsRoute();
    setSettingsState(next);
  }, []);

  useSettingsRequests(setSettings);
  useFollowReset();
  useMenuCommand((command) => {
    if (command === 'close-settings' && settings) setSettings(null);
  });
  const shown = settings !== null;
  useEffect(() => {
    const menu = sparkDesktop()?.menu;
    // A reload can skip cleanup while the native menu still owns the previous dialog.
    menu?.reportSettings?.(shown);
    if (!shown) return;
    return () => menu?.reportSettings?.(false);
  }, [shown]);

  useEffect(() => {
    const followRoute = () => {
      const routed = parseSettingsRoute(window.location.hash);
      if (routed) setSettings(routed);
    };
    window.addEventListener('hashchange', followRoute);
    return () => window.removeEventListener('hashchange', followRoute);
  }, [setSettings]);

  return [settings, setSettings];
}
