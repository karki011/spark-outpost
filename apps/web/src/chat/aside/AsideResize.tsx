import { useRef, type RefObject } from 'react';

interface Drag {
  pointer: number;
  left: number;
  bottom: number;
  width: number;
  height: number;
}

export function AsideResize({ panel }: { panel: RefObject<HTMLElement | null> }) {
  const drag = useRef<Drag | null>(null);
  function resize(width: number, height: number) {
    const element = panel.current;
    if (!element) return;
    element.style.setProperty('width', Math.max(0, width) + 'px');
    element.style.setProperty('height', Math.max(0, height) + 'px');
    const shown = element.getBoundingClientRect();
    element.style.setProperty('width', shown.width + 'px');
    element.style.setProperty('height', shown.height + 'px');
  }
  function reset() {
    panel.current?.style.removeProperty('width');
    panel.current?.style.removeProperty('height');
  }
  return (
    <button
      type="button"
      className="btn ghost xs aside-resize"
      aria-label="Resize side chat"
      title="Drag or use arrow keys to resize. Double-click or press Enter to reset."
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary || !panel.current) return;
        const { width, height } = panel.current.getBoundingClientRect();
        drag.current = { pointer: e.pointerId, left: e.clientX, bottom: e.clientY, width, height };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d?.pointer !== e.pointerId) return;
        resize(d.width + d.left - e.clientX, d.height + e.clientY - d.bottom);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onDoubleClick={reset}
      onClick={(e) => {
        if (e.detail === 0) reset();
      }}
      onKeyDown={(e) => {
        if (!panel.current) return;
        const dx = e.key === 'ArrowLeft' ? 24 : e.key === 'ArrowRight' ? -24 : 0;
        const dy = e.key === 'ArrowDown' ? 24 : e.key === 'ArrowUp' ? -24 : 0;
        if (!dx && !dy) return;
        e.preventDefault();
        e.stopPropagation();
        const { width, height } = panel.current.getBoundingClientRect();
        resize(width + dx, height + dy);
      }}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path
          d="M2 6L6 10M2 2L10 10"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}
