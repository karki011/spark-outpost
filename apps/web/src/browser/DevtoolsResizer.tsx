import './devtools-resize.css';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  clampDevtoolsShare,
  DEVTOOLS_GAP,
  DEVTOOLS_SHARE,
  DEVTOOLS_SHARE_MAX,
  DEVTOOLS_SHARE_MIN,
  dockDevtools,
} from '@spark-outpost/contracts';
import { sendBrowserCommand } from './browser-store.ts';

const STEP = 0.02;
const BIG_STEP = 0.1;

const percent = (share: number) => Math.round(share * 100);
const tidy = (share: number) => Math.round(share * 1000) / 1000;

interface DevtoolsResizerProps {
  chatId: string;
  split: number;
}

export function DevtoolsResizer({ chatId, split }: DevtoolsResizerProps) {
  const handle = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<{ share: number; from: number } | null>(null);
  const [room, setRoom] = useState(0);
  const share = dragged && dragged.from === split ? dragged.share : split;
  const pageHeight = dockDevtools({ x: 0, y: 0, width: 0, height: room }, share).page.height;

  useEffect(() => {
    const view = handle.current?.closest<HTMLElement>('#bp-view');
    if (!view) return;
    const measure = () => setRoom(Math.round(view.getBoundingClientRect().height));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const view = handle.current?.closest<HTMLElement>('#bp-view');
    view?.style.setProperty('--bp-page-h', `${pageHeight}px`);
  }, [pageHeight]);

  const commit = (next: number) => {
    setDragged({ share: tidy(clampDevtoolsShare(next)), from: split });
    sendBrowserCommand(chatId, {
      command: 'devtools_split',
      share: tidy(clampDevtoolsShare(next)),
    });
  };

  const shareAt = (clientY: number) => {
    const view = handle.current?.closest<HTMLElement>('#bp-view')?.getBoundingClientRect();
    if (!view || view.height <= 0) return share;
    return clampDevtoolsShare((view.bottom - clientY) / view.height);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragged({ share, from: split });
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragged === null) return;
    setDragged({ share: shareAt(event.clientY), from: split });
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (dragged === null) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    commit(shareAt(event.clientY));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? BIG_STEP : STEP;
    const next: Record<string, number | undefined> = {
      ArrowUp: share + step,
      ArrowDown: share - step,
      Home: DEVTOOLS_SHARE_MIN,
      End: DEVTOOLS_SHARE_MAX,
      Enter: DEVTOOLS_SHARE,
    };
    const picked = next[event.key];
    if (picked === undefined) return;
    event.preventDefault();
    commit(picked);
  };

  return (
    <div
      className="bp-devtools-resize"
      ref={handle}
      role="separator"
      aria-orientation="horizontal"
      aria-label="Developer tools height"
      aria-valuemin={percent(DEVTOOLS_SHARE_MIN)}
      aria-valuemax={percent(DEVTOOLS_SHARE_MAX)}
      aria-valuenow={percent(share)}
      aria-valuetext={`Developer tools take ${percent(share)} percent. Arrow keys resize, Enter resets.`}
      tabIndex={0}
      style={{ top: `${pageHeight}px`, height: `${DEVTOOLS_GAP}px` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onDoubleClick={() => commit(DEVTOOLS_SHARE)}
      onKeyDown={onKeyDown}
    />
  );
}
