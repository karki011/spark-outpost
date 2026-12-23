import { useLayoutEffect, useRef, useState } from 'react';

const KEY = 'spark.meeting.island.opacity';
function initialOpacity() {
  try {
    const saved = Number(localStorage.getItem(KEY));
    if (saved >= 60 && saved <= 100) return saved;
  } catch {
    return 78;
  }
  return 78;
}

export function IslandOpacity() {
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [opacity, setOpacity] = useState(initialOpacity);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const island = wrap.current?.closest<HTMLElement>('.isl');
    if (!island) return;
    const previous = island.style.getPropertyValue('--island');
    island.style.setProperty(
      '--island',
      `color-mix(in srgb, var(--panel) ${opacity}%, transparent)`,
    );
    return () => {
      island.style.setProperty('--island', previous);
    };
  }, [opacity]);
  return (
    <div
      ref={wrap}
      className="mt-assist-opacity"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        className="btn ghost xs"
        aria-label="Island opacity"
        title="Island opacity"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <svg
          aria-hidden="true"
          width="17"
          height="17"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <circle cx="10" cy="10" r="8" />
          <path d="M10 2a8 8 0 0 0 0 16Z" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <label className="mt-assist-shade">
          <span className="mt-assist-row">
            Island opacity <span>{opacity}%</span>
          </span>
          <input
            type="range"
            aria-label="Island opacity"
            min="60"
            max="100"
            value={opacity}
            onChange={(e) => {
              setOpacity(Number(e.target.value));
              try {
                localStorage.setItem(KEY, e.target.value);
              } catch {
                return;
              }
            }}
          />
          <span className="mt-assist-row">
            <span>See-through</span>Solid
          </span>
        </label>
      )}
    </div>
  );
}
