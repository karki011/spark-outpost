export function pencilPoint(
  x: number,
  y: number,
  bounds: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
) {
  const unit = (v: number) => Math.min(1, Math.max(0, v));
  return [unit((x - bounds.left) / bounds.width), unit((y - bounds.top) / bounds.height)];
}

export function pencilStroke(points: number[][]) {
  if (points.length <= 64) return points;
  return Array.from(
    { length: 64 },
    (_, index) => points[Math.round((index * (points.length - 1)) / 63)]!,
  );
}
