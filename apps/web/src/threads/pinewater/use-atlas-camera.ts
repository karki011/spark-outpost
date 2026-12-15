import { useLayoutEffect, useRef } from 'react';
import { select } from 'd3-selection';
import { zoom, zoomIdentity, type D3ZoomEvent } from 'd3-zoom';

export function useAtlasCamera(width: number, height: number) {
  const viewport = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const camera = useRef<{
    fit: () => void;
    scale: (k: number) => void;
    pan: (x: number, y: number) => void;
    show: (x: number, y: number) => void;
  } | null>(null);
  useLayoutEffect(() => {
    const root = viewport.current,
      world = layer.current;
    if (!root || !world) return;
    const selection = select(root);
    const behavior = zoom<HTMLDivElement, unknown>()
      .clickDistance(5)
      .filter(
        (event) => event.type === 'wheel' || (!event.button && !event.target.closest('button')),
      )
      .on('zoom', (event: D3ZoomEvent<HTMLDivElement, unknown>) => {
        const { x, y, k } = event.transform;
        world.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + k + ')';
        world.style.setProperty('--inverse', String(1 / Math.max(0.62, k)));
        world.dataset.far = String(k < 0.6);
      });
    selection.call(behavior).on('dblclick.zoom', null);
    function fit() {
      if (!root || !root.clientWidth || !root.clientHeight) return;
      const w = root.clientWidth,
        h = root.clientHeight;
      const k = Math.min(w / width, h / height, 1.65);
      behavior.scaleExtent([k, 3]).translateExtent([
        [0, 0],
        [width, height],
      ]);
      behavior.transform(
        selection,
        zoomIdentity.translate((w - width * k) / 2, (h - height * k) / 2).scale(k),
      );
    }
    camera.current = {
      fit,
      scale: (k) => behavior.scaleBy(selection, k),
      pan: (x, y) => behavior.translateBy(selection, x, y),
      show: (x, y) => {
        behavior.scaleTo(selection, 1.6);
        behavior.translateTo(selection, x, y);
      },
    };
    const observer = new ResizeObserver(fit);
    observer.observe(root);
    fit();
    return () => {
      observer.disconnect();
      selection.on('.zoom', null);
      camera.current = null;
    };
  }, [width, height]);
  return { viewport, layer, camera };
}
