import { useEffect, useState } from 'react';
import { sparkDesktop } from '../../desktop/desktop-bridge.ts';
import { usePageHidden } from '../../ui/use-page-hidden.ts';

export function useMapHidden(): boolean {
  const pageHidden = usePageHidden();
  const [onScreen, setOnScreen] = useState(() => !sparkDesktop()?.viewing?.onScreenChange);
  useEffect(() => sparkDesktop()?.viewing?.onScreenChange?.(setOnScreen), []);
  return pageHidden || !onScreen;
}
