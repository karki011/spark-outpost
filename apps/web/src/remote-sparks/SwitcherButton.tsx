import '../conversations/chat-menu.css';
import { useRef, useState, type ReactNode } from 'react';
import { MenuShell, type MenuAnchor } from '../conversations/MenuShell.tsx';
import { SWITCHER_LABEL, SWITCHER_MENU, switcherName } from './remote-sparks-copy.ts';
import { SparkIcon } from './SparkIcon.tsx';

const GAP = 8;
const BUTTON_ICON_SIZE = 24;

interface SwitcherButtonProps {
  name: string;
  customName: string | null;
  icon: string | null;
  total: number;
  onOpenChange?: (open: boolean) => void;
  children: (close: () => void) => ReactNode;
}

export function SwitcherButton({
  name,
  customName,
  icon,
  total,
  onOpenChange,
  children,
}: SwitcherButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const closeMenu = () => {
    setAnchor(null);
    onOpenChange?.(false);
    anchor?.focusBack?.focus();
  };
  const openMenu = () => {
    const rect = button.current?.getBoundingClientRect();
    if (!rect) return;
    setAnchor({
      x: rect.right + GAP,
      y: rect.top,
      above: rect.bottom,
      focusBack: button.current,
    });
    onOpenChange?.(true);
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="nav-control rs-switch"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-label={switcherName(name, total)}
        title={customName ?? undefined}
        onClick={() => (anchor ? closeMenu() : openMenu())}
      >
        <SparkIcon icon={icon} size={BUTTON_ICON_SIZE} name={customName} />
        <span className="rs-switch-name">{SWITCHER_LABEL}</span>
        {total > 0 && (
          <i className="nav-badge" aria-hidden="true">
            {total}
          </i>
        )}
      </button>
      {anchor && (
        <MenuShell
          anchor={anchor}
          label={SWITCHER_MENU}
          page="main"
          className="rs-switch-menu"
          onClose={closeMenu}
        >
          {children(closeMenu)}
        </MenuShell>
      )}
    </>
  );
}
