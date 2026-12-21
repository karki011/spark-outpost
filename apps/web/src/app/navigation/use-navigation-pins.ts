import { useMemo, useState } from 'react';
import { useStableCallback } from '../../ui/use-stable-callback.ts';
import { VIEWS, type AppView } from '../Destinations.tsx';

const KEY = 'spark-outpost.navigation.pins';
export const MAX_PINS = 6;
export function defaults(phone: boolean): AppView[] {
  return phone ? ['tickets'] : ['phone', 'sparks'];
}
function read(key: string, phone: boolean): AppView[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Array.isArray(saved))
      return [
        ...new Set(
          saved.filter((id): id is AppView => id !== 'chats' && VIEWS.some((d) => d.id === id)),
        ),
      ];
  } catch {
    return defaults(phone);
  }
  return defaults(phone);
}
export function useNavigationPins(phone: boolean, destinations: typeof VIEWS) {
  const key = phone ? KEY + '.phone' : KEY;
  const [lists, setLists] = useState(() => ({
    [KEY]: read(KEY, false),
    [KEY + '.phone']: read(KEY + '.phone', true),
  }));
  const available = useMemo(() => new Set(destinations.map(({ id }) => id)), [destinations]);
  const limit = phone ? 1 : MAX_PINS;
  const pins = useMemo(
    () => (lists[key] ?? []).filter((id) => available.has(id)).slice(0, limit),
    [available, lists, key, limit],
  );
  const savePins = useStableCallback((next: AppView[], mode?: 'replace' | ReadonlySet<AppView>) => {
    if (next.some((id) => id === 'chats' || !available.has(id)) || next.length > limit)
      return false;
    const saved = [...next];
    if (!phone && mode !== 'replace') {
      for (const [index, id] of (lists[key] ?? []).entries()) {
        if (!mode?.has(id) && !pins.includes(id) && !saved.includes(id)) saved.splice(index, 0, id);
      }
    }
    try {
      localStorage.setItem(key, JSON.stringify(saved));
      setLists((prev) => ({ ...prev, [key]: saved }));
      return true;
    } catch {
      return false;
    }
  });
  const pin = useStableCallback((id: AppView) =>
    savePins(pins.includes(id) ? pins.filter((p) => p !== id) : phone ? [id] : [...pins, id]),
  );
  return { pins, pin, savePins };
}
