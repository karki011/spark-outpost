import { useCallback, useEffect } from 'react';
import { useBrowserViewOpener } from '../browser-view/view-store.ts';
import { useTodayOpener } from '../calendar/today-request.ts';
import { showCampBriefing, useMemoryPageOpener } from '../memory/memory-route.ts';
import { useSparksPageOpener } from '../sparks-page/sparks-route.ts';
import type { AppView } from './Destinations.tsx';

export function useViewOpeners(view: AppView, show: (view: AppView) => void): void {
  useTodayOpener(useCallback(() => show('today'), [show]));
  useBrowserViewOpener(useCallback(() => show('browser'), [show]));
  useMemoryPageOpener(useCallback(() => show('memory'), [show]));
  useSparksPageOpener(useCallback(() => show('sparks'), [show]));
  useEffect(() => {
    if (view !== 'memory') showCampBriefing(null);
  }, [view]);
}
