import { useCallback, useEffect, useState } from 'react';
import { rememberedRemoteClient } from '../app/connection/remote-hint.ts';
import { requestSettings } from '../settings/settings-request.ts';

export type GithubSettingsTab = 'incoming' | 'own';

let waiting: GithubSettingsTab | null = null;
const pageOpeners = new Set<() => void>();
const panelOpeners = new Set<() => void>();

export function requestGithubSettings(tab: GithubSettingsTab): void {
  waiting = tab;
  for (const open of pageOpeners) open();
  for (const open of panelOpeners) open();
}

export function forgetGithubSettingsRequest(): void {
  waiting = null;
}

export function openPullRequestSettings(): void {
  if (rememberedRemoteClient()) requestSettings('pulls');
  else requestGithubSettings('own');
}

export function useGithubPageOpener(open: () => void): void {
  useEffect(() => {
    pageOpeners.add(open);
    return () => {
      pageOpeners.delete(open);
    };
  }, [open]);
}

export function useGithubSettingsPanel() {
  const [open, setShown] = useState(() => waiting !== null);
  const [tab, setTab] = useState<GithubSettingsTab>(() => waiting ?? 'incoming');
  const show = useCallback(() => {
    if (!waiting) return;
    setTab(waiting);
    setShown(true);
    waiting = null;
  }, []);
  useEffect(() => {
    waiting = null;
    panelOpeners.add(show);
    return () => {
      panelOpeners.delete(show);
    };
  }, [show]);
  const setOpen = useCallback((next: boolean) => {
    if (next) setTab('incoming');
    setShown(next);
  }, []);
  return { open, setOpen, tab, setTab };
}
