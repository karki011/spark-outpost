import { escapeBelongsToSurface } from '../ui/foreground-surface.ts';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { XIcon, StrokeIcon } from '../ui/icons.tsx';
import { usePhone } from '../ui/breakpoints.ts';
import { SIDEBAR_KEYS as SIDEBAR_SHORTCUT } from '../ui/Keys.tsx';
import { MAC } from '../ui/shortcuts.ts';
import { useMenuCommand } from '../desktop/use-menu-command.ts';
import { useTooltip } from '../ui/Tooltip.tsx';
import { useSidebarPeek } from './sidebar-peek.ts';
import { dockedSideWidth, floatsSidebar } from './sidebar-room.ts';

const COLLAPSED_KEY = 'spark-outpost.sidebar.collapsed';
const BROWSER_COLLAPSED_KEY = 'spark-outpost.browser-view.sidebar.collapsed';
const WIDTH_KEY = 'spark-outpost.sidebar.width';
export const SIDEBAR_MIN_WIDTH = 240;
export const SIDEBAR_MAX_WIDTH = 420;
export const SIDEBAR_DEFAULT_WIDTH = 300;
const SIDEBAR_ARIA_KEYS = MAC ? 'Control+Meta+S' : 'Control+Alt+S';
export const SIDEBAR_TOOL_KEYS = { shown: SIDEBAR_SHORTCUT, aria: SIDEBAR_ARIA_KEYS };
const TOGGLE_SIDEBAR_COMMAND = 'toggle-sidebar';
const EDGE_SWIPE_START = 28;
const SWIPE_DISTANCE = 60;

export interface SidebarLayout {
  available: boolean;
  collapsed: boolean;
  drawer: boolean;
  narrow: boolean;
  floating: boolean;
  attention: boolean;
  hidden: boolean;
  browserHidden: boolean;
  peek: boolean;
  peekSoon: (event: PointerEvent) => void;
  peekCancel: () => void;
  width: number | null;
  setWidth: (width: number | null) => void;
  toggle: () => void;
  toggleBrowser: () => void;
  reveal: () => void;
  closeDrawer: () => void;
  reportRoom: (id: string, width: number | null) => void;
}

const SidebarLayoutContext = createContext<SidebarLayout | null>(null);

function readCollapsed(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function saveCollapsed(key: string, collapsed: boolean): void {
  try {
    localStorage.setItem(key, collapsed ? '1' : '0');
  } catch {
    return;
  }
}

export function clampWidth(width: number): number {
  return Math.round(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width)));
}

function readWidth(): number | null {
  try {
    const saved = Number(localStorage.getItem(WIDTH_KEY));
    return saved > 0 ? clampWidth(saved) : null;
  } catch {
    return null;
  }
}

export function shellClassName(layout: SidebarLayout, entering: boolean) {
  return [
    'app',
    entering ? 'entering' : '',
    layout.collapsed && !layout.floating ? 'collapsed' : '',
    layout.floating && !layout.narrow ? 'side-float' : '',
    layout.drawer ? 'drawer' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

function saveWidth(width: number | null): void {
  try {
    if (width === null) localStorage.removeItem(WIDTH_KEY);
    else localStorage.setItem(WIDTH_KEY, String(width));
  } catch {
    return;
  }
}

function useEdgeSwipe(narrow: boolean, drawer: boolean, setDrawer: (open: boolean) => void) {
  useEffect(() => {
    if (!narrow) return;
    let start: Pick<Touch, 'identifier' | 'clientX' | 'clientY'> | null = null;
    const reset = () => {
      start = null;
    };
    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      start =
        touch && event.touches.length === 1 && (drawer || touch.clientX < EDGE_SWIPE_START)
          ? { identifier: touch.identifier, clientX: touch.clientX, clientY: touch.clientY }
          : null;
    };
    const onEnd = (event: TouchEvent) => {
      const first = start;
      reset();
      const last = event.changedTouches[0];
      if (!first || !last || first.identifier !== last.identifier) return;
      const dx = last.clientX - first.clientX;
      if (Math.abs(dx) <= Math.abs(last.clientY - first.clientY) * 1.5) return;
      if (drawer ? dx < -SWIPE_DISTANCE : dx > SWIPE_DISTANCE) setDrawer(!drawer);
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchcancel', reset);
    window.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchcancel', reset);
      window.removeEventListener('touchend', onEnd);
    };
  }, [narrow, drawer, setDrawer]);
}

function isSidebarShortcut(event: KeyboardEvent): boolean {
  const modifiers = MAC
    ? event.ctrlKey && event.metaKey && !event.altKey
    : event.ctrlKey && event.altKey && !event.metaKey && !event.getModifierState('AltGraph');
  return modifiers && !event.shiftKey && event.code === 'KeyS';
}

let focusAfterSwap = false;

function rememberToggleFocus(): void {
  focusAfterSwap = document.activeElement?.closest('.side-toggle, .side-collapse') != null;
}

function takeSwapFocus(button: HTMLButtonElement | null): void {
  if (!focusAfterSwap || !button) return;
  focusAfterSwap = false;
  button.focus({ preventScroll: true });
}

function sideInLayout(): number {
  const side = document.querySelector<HTMLElement>('.view > nav.side');
  if (!side) return 0;
  const position = getComputedStyle(side).position;
  if (position === 'absolute' || position === 'fixed') return 0;
  return side.getBoundingClientRect().width;
}

function useCrampedChat(
  width: number | null,
  onMeasure: (floating: boolean, changed: boolean) => void,
) {
  const [cramped, setCramped] = useState(false);
  const rooms = useRef(new Map<string, number>());
  const pending = useRef(false);
  const latest = useRef({ width, cramped, onMeasure });
  useLayoutEffect(() => {
    latest.current = { width, cramped, onMeasure };
  });
  const decide = useCallback(() => {
    pending.current = false;
    const now = latest.current;
    const next = floatsSidebar({
      rooms: [...rooms.current.values()],
      sideInLayout: sideInLayout(),
      sideWidth: dockedSideWidth(now.width, SIDEBAR_DEFAULT_WIDTH, window.innerWidth),
      floating: now.cramped,
    });
    if (!rooms.current.size) return;
    const changed = next !== now.cramped;
    if (changed) {
      now.cramped = next;
      setCramped(next);
    }
    now.onMeasure(next, changed);
  }, []);
  const reportRoom = useCallback(
    (id: string, room: number | null) => {
      if (room === null) rooms.current.delete(id);
      else rooms.current.set(id, room);
      if (pending.current) return;
      pending.current = true;
      queueMicrotask(decide);
    },
    [decide],
  );
  return { cramped, reportRoom };
}

function useEscapeCloses(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const handle = (event: KeyboardEvent, fromSide: boolean) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const side = document.querySelector('nav.side');
      const target = event.target instanceof Node ? event.target : null;
      if (Boolean(target && side?.contains(target)) !== fromSide) return;
      if (escapeBelongsToSurface(event, side)) return;
      event.preventDefault();
      close();
    };
    const first = (event: KeyboardEvent) => handle(event, false);
    const last = (event: KeyboardEvent) => handle(event, true);
    window.addEventListener('keydown', first, true);
    window.addEventListener('keydown', last);
    return () => {
      window.removeEventListener('keydown', first, true);
      window.removeEventListener('keydown', last);
    };
  }, [open, close]);
}

export function useSidebarLayoutState(
  attention: boolean,
  onBrowser: boolean,
  inCamps: boolean,
): SidebarLayout {
  const [collapsed, setCollapsed] = useState(() => readCollapsed(COLLAPSED_KEY));
  const [browserHidden, setBrowserHidden] = useState(() => readCollapsed(BROWSER_COLLAPSED_KEY));
  const [drawer, setDrawer] = useState(false);
  const [width, setWidthState] = useState(readWidth);
  const narrow = usePhone();
  const closeDrawer = useCallback(() => setDrawer(false), []);
  const revealOnReturn = useRef(false);
  const { cramped, reportRoom } = useCrampedChat(width, (floats, changed) => {
    if (revealOnReturn.current && inCamps) {
      revealOnReturn.current = false;
      if (floats || narrow) setDrawer(true);
      else setCollapsed(false);
    } else if (changed) closeDrawer();
  });
  const available = narrow || inCamps;
  const floating = narrow || (inCamps && cramped);
  useLayoutEffect(() => {
    if (!inCamps) revealOnReturn.current = false;
  }, [inCamps]);
  useEdgeSwipe(narrow, drawer, setDrawer);
  const dismissDrawer = useCallback(() => {
    focusAfterSwap = !!document.activeElement?.closest('nav.side');
    closeDrawer();
  }, [closeDrawer]);
  useEscapeCloses(floating && drawer, dismissDrawer);
  useLayoutEffect(() => {
    focusAfterSwap = false;
  }, [drawer, collapsed]);
  const peek = useSidebarPeek(available && collapsed && !floating && !onBrowser);
  const closePeek = peek.close;
  useEscapeCloses(peek.shown, closePeek);

  useEffect(() => saveCollapsed(COLLAPSED_KEY, collapsed), [collapsed]);
  useEffect(() => saveCollapsed(BROWSER_COLLAPSED_KEY, browserHidden), [browserHidden]);
  const toggleBrowser = useCallback(() => setBrowserHidden((hidden) => !hidden), []);

  const flip = useCallback(() => {
    if (onBrowser) return toggleBrowser();
    if (!available) return;
    rememberToggleFocus();
    closePeek();
    if (floating) setDrawer((open) => !open);
    else setCollapsed((hidden) => !hidden);
  }, [available, floating, onBrowser, toggleBrowser, closePeek]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isSidebarShortcut(event)) return;
      event.preventDefault();
      flip();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flip]);

  useMenuCommand((command) => {
    if (command === TOGGLE_SIDEBAR_COMMAND) flip();
  });

  return useMemo(
    () => ({
      available,
      collapsed: available && collapsed,
      drawer: floating && drawer,
      narrow,
      floating,
      attention,
      hidden: !available || (floating ? !drawer : collapsed),
      browserHidden,
      peek: peek.shown,
      peekSoon: peek.openSoon,
      peekCancel: peek.cancelOpen,
      width,
      setWidth: (next) => {
        const clamped = next === null ? null : clampWidth(next);
        setWidthState(clamped);
        saveWidth(clamped);
      },
      toggle: () => {
        if (!available) return;
        rememberToggleFocus();
        closePeek();
        if (floating) setDrawer((open) => !open);
        else setCollapsed(!collapsed);
      },
      toggleBrowser,
      reveal: () => {
        if (!available) revealOnReturn.current = true;
        else if (floating) setDrawer(true);
        else setCollapsed(false);
      },
      closeDrawer,
      reportRoom,
    }),
    [
      available,
      collapsed,
      browserHidden,
      drawer,
      narrow,
      floating,
      attention,
      width,
      toggleBrowser,
      closeDrawer,
      reportRoom,
      peek.shown,
      peek.openSoon,
      peek.cancelOpen,
      closePeek,
    ],
  );
}

export function SidebarLayoutProvider({
  value,
  children,
}: {
  value: SidebarLayout;
  children: ReactNode;
}) {
  return <SidebarLayoutContext value={value}>{children}</SidebarLayoutContext>;
}

export function useSidebarLayout(): SidebarLayout | null {
  return useContext(SidebarLayoutContext);
}

export function PanelLeftIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M9 4v16" />
    </svg>
  );
}

export function SidebarToggle() {
  const layout = useSidebarLayout();
  const ref = useRef<HTMLButtonElement>(null);
  const alert = layout?.attention ?? false;
  const label = alert ? 'Open sidebar. A chat needs your input' : 'Show sidebar';
  const tip = useTooltip(label, { keys: SIDEBAR_SHORTCUT });
  const hidden = layout?.hidden ?? false;
  useLayoutEffect(() => {
    if (hidden) takeSwapFocus(ref.current);
  }, [hidden]);
  if (!layout?.hidden) return null;
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={`icon-btn side-toggle${alert ? ' alert' : ''}`}
        aria-label={label}
        aria-keyshortcuts={SIDEBAR_ARIA_KEYS}
        aria-expanded={false}
        {...tip.triggerProps}
        onPointerEnter={(event) => {
          tip.triggerProps.onPointerEnter(event);
          layout.peekSoon(event);
        }}
        onPointerLeave={() => {
          tip.triggerProps.onPointerLeave();
          layout.peekCancel();
        }}
        onClick={layout.toggle}
      >
        {layout.narrow ? <StrokeIcon path="M3 7H21M3 16H16" /> : <PanelLeftIcon />}
      </button>
      {tip.tooltip}
    </>
  );
}

export function SidebarCollapseButton() {
  const layout = useSidebarLayout();
  const ref = useRef<HTMLButtonElement>(null);
  const label = layout?.peek
    ? 'Keep sidebar open'
    : layout?.floating
      ? 'Close sidebar'
      : 'Hide sidebar';
  const tip = useTooltip(label, { keys: SIDEBAR_SHORTCUT });
  const hidden = layout?.hidden ?? true;
  useLayoutEffect(() => {
    if (!hidden) takeSwapFocus(ref.current);
  }, [hidden]);
  if (!layout) return null;
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="icon-btn side-collapse"
        aria-label={label}
        aria-keyshortcuts={SIDEBAR_ARIA_KEYS}
        aria-expanded={!layout.hidden || layout.peek}
        {...tip.triggerProps}
        onClick={layout.toggle}
      >
        {layout.narrow ? <XIcon /> : <PanelLeftIcon />}
      </button>
      {tip.tooltip}
    </>
  );
}
