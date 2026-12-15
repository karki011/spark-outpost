import { useCallback, useState } from 'react';
import type { OpenMenu, OpenProjectMenu } from './menu-anchor.ts';

interface RowMenus {
  menu: OpenMenu | null;
  setMenu: (menu: OpenMenu | null) => void;
  closeMenu: () => void;
  projectMenu: OpenProjectMenu | null;
  setProjectMenu: (menu: OpenProjectMenu | null) => void;
  closeProjectMenu: () => void;
}

export function useRowMenus(): RowMenus {
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [projectMenu, setProjectMenu] = useState<OpenProjectMenu | null>(null);
  const focusBack = menu?.anchor.focusBack ?? null;
  const projectFocusBack = projectMenu?.anchor.focusBack ?? null;
  const closeMenu = useCallback(() => {
    setMenu(null);
    focusBack?.focus();
  }, [focusBack]);
  const closeProjectMenu = useCallback(() => {
    setProjectMenu(null);
    projectFocusBack?.focus();
  }, [projectFocusBack]);
  return { menu, setMenu, closeMenu, projectMenu, setProjectMenu, closeProjectMenu };
}
