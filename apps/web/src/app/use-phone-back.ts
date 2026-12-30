import { useState } from 'react';
import type { SidebarLayout } from '../conversations/sidebar-layout.tsx';
import { useBackLayer } from '../ui/phone-sheet/use-back-layer.ts';

export function usePhoneBack(layout: SidebarLayout, inChat: boolean): void {
  const [listByBack, setListByBack] = useState(false);
  if (listByBack && !layout.drawer) setListByBack(false);
  useBackLayer(layout.narrow && inChat && !listByBack, () => {
    setListByBack(true);
    layout.reveal();
  });
  useBackLayer(layout.narrow && layout.drawer && !listByBack, layout.closeDrawer);
}
