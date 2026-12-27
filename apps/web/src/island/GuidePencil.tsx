import { useRef, useState, type PointerEvent } from 'react';
import { pencilPoint, pencilStroke } from './guide-pencil.ts';

export function GuidePencil({
  initial,
  draw,
  cancel,
}: {
  initial: number[][][];
  draw: (strokes: number[][][]) => void;
  cancel: () => void;
}) {
  const [strokes, setStrokes] = useState(initial);
  const [drawing, setDrawing] = useState(false);
  const path = useRef<SVGPolylineElement>(null);
  const pen = useRef<{ pointer: number; points: number[][]; bounds: DOMRect } | null>(null);

  function move(event: PointerEvent<SVGSVGElement>) {
    const active = pen.current;
    if (!active || active.pointer !== event.pointerId) return;
    const point = pencilPoint(event.clientX, event.clientY, active.bounds);
    const last = active.points.at(-1);
    if (
      last &&
      Math.hypot(
        (last[0]! - point[0]!) * active.bounds.width,
        (last[1]! - point[1]!) * active.bounds.height,
      ) < 1
    )
      return;
    if (active.points.length >= 512) active.points = pencilStroke(active.points);
    active.points.push(point);
    path.current?.setAttribute('points', active.points.join(' '));
  }
  function release() {
    pen.current = null;
    setDrawing(false);
    path.current?.removeAttribute('points');
  }
  return (
    <div className="isl-guide-sketch">
      <svg
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        role="img"
        aria-label="Pencil pad"
        onPointerDown={(event) => {
          if (pen.current || event.button !== 0 || strokes.length >= 8) return;
          const svg = event.currentTarget;
          const bounds = svg.getBoundingClientRect();
          if (!bounds.width || !bounds.height) return;
          svg.setPointerCapture(event.pointerId);
          pen.current = { pointer: event.pointerId, points: [], bounds };
          setDrawing(true);
          move(event);
        }}
        onPointerMove={move}
        onPointerUp={(event) => {
          const active = pen.current;
          if (!active || active.pointer !== event.pointerId) return;
          move(event);
          if (active.points.length > 1)
            setStrokes((current) => [...current, pencilStroke(active.points)]);
          release();
        }}
        onLostPointerCapture={(event) => {
          if (event.pointerId === pen.current?.pointer) release();
        }}
      >
        {strokes.map((stroke, i) => (
          <polyline key={i} points={stroke.join(' ')} />
        ))}
        <polyline ref={path} />
      </svg>
      <div className="isl-guide-row">
        <span className="isl-guide-hint">
          {strokes.length === 8
            ? 'Stroke limit reached'
            : 'Sketch here. The drawing stretches to fit the control.'}
        </span>
        <button
          type="button"
          className="isl-btn link"
          disabled={drawing || !strokes.length}
          onClick={() => setStrokes((current) => current.slice(0, -1))}
        >
          Undo
        </button>
        <button type="button" className="isl-btn link" onClick={cancel}>
          Cancel
        </button>
        <button
          type="button"
          className="isl-btn primary"
          disabled={drawing || !strokes.length}
          onClick={() => draw(strokes)}
        >
          Draw
        </button>
      </div>
    </div>
  );
}
