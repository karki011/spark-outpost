import { useLayoutEffect, type FocusEvent, type PointerEvent } from 'react';
import { useTooltip, type TipContent, type TooltipSide } from '../../ui/Tooltip.tsx';

let current: (() => void) | undefined;

function cancelOnEscape(event: KeyboardEvent) {
  if (event.key === 'Escape') dismissCurrent();
}

function dismissCurrent() {
  document.removeEventListener('keydown', cancelOnEscape, true);
  document.removeEventListener('focusin', dismissCurrent, true);
  current?.();
  current = undefined;
}

export function useRailTooltip(label: TipContent | undefined, side: TooltipSide = 'right') {
  const { triggerProps, tooltip, hide } = useTooltip(label ?? '', { side });
  const enabled = Boolean(label);
  useLayoutEffect(
    () => () => {
      if (current === hide) dismissCurrent();
    },
    [hide, enabled],
  );

  function dismiss() {
    if (current === hide) dismissCurrent();
  }

  function claim() {
    dismissCurrent();
    current = hide;
    document.addEventListener('keydown', cancelOnEscape, true);
    document.addEventListener('focusin', dismissCurrent, true);
  }

  return {
    tooltip,
    triggerProps: {
      ...triggerProps,
      onPointerLeave: dismiss,
      onPointerDown: dismiss,
      onBlur: dismiss,
      onPointerEnter(event: PointerEvent<HTMLElement>) {
        if (event.pointerType !== 'mouse' || !enabled) return;
        claim();
        triggerProps.onPointerEnter(event);
      },
      onFocus(event: FocusEvent<HTMLElement>) {
        if (!enabled) return;
        claim();
        triggerProps.onFocus(event);
      },
    },
  };
}
