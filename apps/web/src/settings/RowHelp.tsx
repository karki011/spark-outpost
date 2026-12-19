import './row-help.css';
import { createContext, use, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { guideLink } from '@spark-outpost/contracts';
import { DocsReachable, type DocTarget } from '../ui/DocLink.tsx';
import { InfoIcon } from '../ui/icons.tsx';
import { TipBody, type TipContent } from '../ui/Tooltip.tsx';

const HELP_OPEN = 'spark:setting-help';
export const CompactHelp = createContext(false);

interface RowHelpProps {
  topic: string;
  text?: TipContent | undefined;
  doc?: DocTarget | undefined;
  hint?: string | undefined;
}

export function RowHelp({ topic, text, doc, hint }: RowHelpProps) {
  const docs = use(DocsReachable);
  const link = docs && doc !== undefined;
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'preview' | 'pinned' | null>(null);
  const open = mode !== null;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function close() {
    clearTimeout(timer.current);
    setMode(null);
  }
  function leave() {
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => setMode((current) => (current === 'preview' ? null : current)),
      180,
    );
  }
  useEffect(() => () => clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    const button = trigger.current;
    const tip = panel.current;
    if (!open || !button || !tip) return;
    window.dispatchEvent(new Event(HELP_OPEN));
    window.addEventListener(HELP_OPEN, close);
    tip.showPopover();
    const rect = button.getBoundingClientRect();
    const above = rect.top - 14;
    const below = innerHeight - rect.bottom - 14;
    tip.style.maxHeight = Math.max(above, below) + 'px';
    tip.style.left =
      Math.max(
        8,
        Math.min(innerWidth - tip.offsetWidth - 8, rect.x + (rect.width - tip.offsetWidth) / 2),
      ) + 'px';
    tip.style.top =
      (tip.offsetHeight <= below || below >= above
        ? rect.bottom + 6
        : rect.top - 6 - tip.offsetHeight) + 'px';
    function outside(e: Event) {
      if (e.target instanceof Node && (button?.contains(e.target) || tip?.contains(e.target)))
        return;
      close();
    }
    function onScroll() {
      const current = button?.getBoundingClientRect();
      if (current?.top !== rect.top || current.left !== rect.left) close();
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (tip?.contains(document.activeElement)) button?.focus();
      close();
    }
    window.addEventListener('keydown', escape, true);
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('focusin', outside, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener(HELP_OPEN, close);
      tip.hidePopover();
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('focusin', outside, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open, hint, text, link]);
  if (!link && !text && !hint) return null;
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="info-tip row-help-btn"
        aria-label={`More about ${topic}`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-describedby={open ? id : undefined}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'mouse') return;
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setMode((current) => current ?? 'preview'), 300);
        }}
        onPointerLeave={leave}
        onFocus={(e) => {
          if (e.currentTarget.matches(':focus-visible')) setMode((current) => current ?? 'preview');
        }}
        onClick={() => {
          clearTimeout(timer.current);
          setMode(mode === 'pinned' ? null : 'pinned');
        }}
      >
        <InfoIcon />
      </button>
      {open && (
        <div
          ref={panel}
          popover="manual"
          id={id}
          role={link ? 'group' : 'tooltip'}
          className="row-help"
          onPointerEnter={() => clearTimeout(timer.current)}
          onPointerLeave={leave}
          onFocus={() => setMode('pinned')}
        >
          {hint && (typeof text !== 'object' || !text.items.some((item) => item.text === hint)) && (
            <p>{hint}</p>
          )}
          {typeof text === 'string'
            ? text !== hint && <p>{text}</p>
            : text && <TipBody content={text} />}
          {link && (
            <a className="row-help-doc" href={guideLink(doc.page, doc.heading)}>
              <span aria-hidden="true">Open in Docs</span>
              <span className="sr-only">Read about {topic} in Docs</span>
            </a>
          )}
        </div>
      )}
    </>
  );
}
