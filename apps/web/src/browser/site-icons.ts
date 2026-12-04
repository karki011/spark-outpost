import { useEffect, useSyncExternalStore } from 'react';
import { z } from 'zod';
import { browserOrigin, browserProfileSchema, type BrowserProfile } from '@spark-outpost/contracts';
import { desktopBrowserView } from '../desktop/desktop-bridge.ts';

const foundSchema = z.record(z.string(), z.string().startsWith('data:image/'));
const SEPARATOR = '\n';
const BATCH_MAX = 200;
const ORIGIN_CHARS_MAX = 300;

const icons = new Map<string, string | null>();
const waiting = new Map<BrowserProfile, Set<string>>();
const listeners = new Set<() => void>();
let connected = false;

const keyOf = (profile: BrowserProfile, origin: string) => `${profile}${SEPARATOR}${origin}`;

function emit(): void {
  for (const listener of listeners) listener();
}

export function iconBatches(origins: readonly string[]): string[][] {
  const askable = origins.filter((origin) => origin.length <= ORIGIN_CHARS_MAX);
  const batches: string[][] = [];
  for (let at = 0; at < askable.length; at += BATCH_MAX) {
    batches.push(askable.slice(at, at + BATCH_MAX));
  }
  return batches;
}

async function flush(profile: BrowserProfile): Promise<void> {
  const origins = [...(waiting.get(profile) ?? [])];
  waiting.delete(profile);
  for (const batch of iconBatches(origins)) {
    const answer = await desktopBrowserView()
      ?.icons?.(profile, batch)
      .catch(() => null);
    const found = foundSchema.safeParse(answer);
    if (!found.success) continue;
    for (const origin of batch) icons.set(keyOf(profile, origin), found.data[origin] ?? null);
  }
  emit();
}

function ask(profile: BrowserProfile, origin: string): void {
  const asked = waiting.get(profile);
  if (asked) {
    asked.add(origin);
    return;
  }
  waiting.set(profile, new Set([origin]));
  queueMicrotask(() => void flush(profile));
}

function connect(): void {
  if (connected) return;
  connected = true;
  desktopBrowserView()?.onIconsChanged?.((raw) => {
    const profile = browserProfileSchema.safeParse(raw).data;
    if (!profile) return;
    const prefix = keyOf(profile, '');
    for (const key of icons.keys()) {
      if (key.startsWith(prefix)) ask(profile, key.slice(prefix.length));
    }
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function siteOrigin(url: string): string | null {
  const origin = browserOrigin(url);
  return origin === null || origin === 'file://' ? null : origin;
}

export function useSiteIcon(profile: BrowserProfile | null, url: string): string | null {
  const origin = siteOrigin(url);
  const key = profile && origin ? keyOf(profile, origin) : null;
  useEffect(() => {
    if (!profile || !origin || !desktopBrowserView()?.icons) return;
    connect();
    if (!icons.has(keyOf(profile, origin))) ask(profile, origin);
  }, [profile, origin]);
  return useSyncExternalStore(subscribe, () => (key ? (icons.get(key) ?? null) : null));
}
