import './phone-sheet.css';
import { useLayoutEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { animate } from 'motion/react';
import { matchesMedia, PHONE_QUERY } from '../breakpoints.ts';
import { prefersReducedMotion } from '../motion.ts';
import { easeOut } from '../transitions.tsx';
import { useStableCallback } from '../use-stable-callback.ts';
import { dragOffset, dragOutcome, dragVelocity, type DragSample } from './sheet-drag.ts';
import { useBackLayer } from './use-back-layer.ts';

const CONTROLS = 'button, a, input, textarea, select, [role="button"], [role="tab"]';
const SAMPLES_KEPT = 8;

interface PhoneSheetOptions {
  sheet: RefObject<HTMLElement | null>;
  onDismiss: () => void;
  open?: boolean;
  locked?: boolean;
}

interface SheetHandle {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
}

interface Drag {
  pointer: number;
  startY: number;
  offset: number;
  samples: DragSample[];
}

export function usePhoneSheet({
  sheet,
  onDismiss,
  open = true,
  locked = false,
}: PhoneSheetOptions): SheetHandle {
  const drag = useRef<Drag | null>(null);
  const travel = useRef<{ stop: () => void } | null>(null);
  const dismiss = useStableCallback(onDismiss);
  useBackLayer(open, dismiss);

  const place = useStableCallback((offset: number) => {
    const style = sheet.current?.style;
    if (offset > 0) style?.setProperty('translate', `0 ${offset}px`);
    else style?.removeProperty('translate');
  });

  useLayoutEffect(() => {
    if (!open) return;
    travel.current?.stop();
    place(0);
  }, [open, place]);

  const settle = (from: number) => {
    if (prefersReducedMotion() || from <= 0) return place(0);
    travel.current = animate(from, 0, {
      type: 'spring',
      stiffness: 420,
      damping: 38,
      onUpdate: place,
    });
  };

  const leave = (from: number, height: number) => {
    if (prefersReducedMotion()) return dismiss();
    travel.current = animate(from, height, {
      duration: 0.2,
      ease: easeOut,
      onUpdate: place,
      onComplete: dismiss,
    });
  };

  const release = (event: PointerEvent<HTMLElement>, cancelled: boolean) => {
    const current = drag.current;
    if (current?.pointer !== event.pointerId) return;
    drag.current = null;
    const height = sheet.current?.getBoundingClientRect().height ?? 0;
    const outcome = cancelled
      ? 'settle'
      : dragOutcome({
          offset: current.offset,
          velocity: dragVelocity(current.samples, { y: event.clientY, time: event.timeStamp }),
          height,
          locked,
        });
    if (outcome === 'dismiss') leave(current.offset, height);
    else settle(current.offset);
  };

  return {
    onPointerDown: (event) => {
      if (event.pointerType === 'mouse' || !event.isPrimary || !matchesMedia(PHONE_QUERY)) return;
      if (event.target instanceof Element && event.target.closest(CONTROLS)) return;
      travel.current?.stop();
      drag.current = {
        pointer: event.pointerId,
        startY: event.clientY,
        offset: 0,
        samples: [{ y: event.clientY, time: event.timeStamp }],
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event) => {
      const current = drag.current;
      if (current?.pointer !== event.pointerId) return;
      current.offset = dragOffset(event.clientY - current.startY, locked);
      current.samples = [
        ...current.samples.slice(1 - SAMPLES_KEPT),
        { y: event.clientY, time: event.timeStamp },
      ];
      place(current.offset);
    },
    onPointerUp: (event) => release(event, false),
    onPointerCancel: (event) => release(event, true),
  };
}
