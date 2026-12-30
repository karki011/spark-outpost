import { useState } from 'react';
import type { SidebarLayout } from '../conversations/sidebar-layout.tsx';
import { BACK_RANK, useBackLayer } from '../ui/phone-sheet/use-back-layer.ts';

export function usePhoneBack(
  layout: SidebarLayout,
  inChat: boolean,
  settingsOpen: boolean,
  setSettings: (next: null) => void,
): void {
  const [listByBack, setListByBack] = useState(false);
  if (listByBack && !layout.drawer) setListByBack(false);
  const leaveChat = () => {
    setListByBack(true);
    layout.reveal();
  };
  useBackLayer(layout.narrow && inChat && !listByBack, leaveChat, BACK_RANK.chat);
  useBackLayer(layout.narrow && layout.drawer && !listByBack, layout.closeDrawer, BACK_RANK.drawer);
  useBackLayer(layout.narrow && settingsOpen, () => setSettings(null), BACK_RANK.settings);
}
