import '../../conversations/chat-menu.css';
import './thread-head.css';
import { useRef, useState, type ReactNode } from 'react';
import { anchorFor } from '../../conversations/menu-anchor.ts';
import { MenuShell, type MenuAnchor } from '../../conversations/MenuShell.tsx';
import { ChevronIcon } from '../../ui/icons.tsx';
import { useStableCallback } from '../../ui/use-stable-callback.ts';

interface HeadMenuProps {
  label: string;
  menuLabel: string;
  face: ReactNode;
  onOpen?: () => void;
  children: (close: () => void) => ReactNode;
}

export function HeadMenu({ label, menuLabel, face, onOpen, children }: HeadMenuProps) {
  const button = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const dismiss = () => setAnchor(null);
  const close = useStableCallback(() => {
    if (!anchor) return;
    dismiss();
    anchor.focusBack?.focus();
  });
  const toggle = () => {
    if (anchor) return close();
    if (!button.current) return;
    onOpen?.();
    setAnchor(anchorFor(button.current, null));
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="btn xs line thread-head-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={toggle}
      >
        {face}
        <ChevronIcon />
      </button>
      {anchor && (
        <MenuShell
          anchor={anchor}
          label={menuLabel}
          page="main"
          className="thread-head-menu"
          trigger={button}
          onClose={dismiss}
        >
          {children(close)}
        </MenuShell>
      )}
    </>
  );
}
