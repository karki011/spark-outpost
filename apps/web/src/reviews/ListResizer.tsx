import type { CSSProperties } from 'react';
import { PanelResizer } from '../ui/PanelResizer.tsx';
import { useStoredPanelWidth, type PanelWidthLimits } from '../ui/panel-width.ts';

export const LIST_WIDTH: PanelWidthLimits = {
  key: 'spark.reviews.listWidth',
  min: 280,
  max: 560,
  fallback: 468,
};

const VARIABLE = '--rv-list-w';

export function useListWidth() {
  const [width, setWidth] = useStoredPanelWidth(LIST_WIDTH);
  const style = (width ? { [VARIABLE]: `${width}px` } : undefined) as CSSProperties | undefined;
  return { width, setWidth, style };
}

interface ListResizerProps {
  width: number | null;
  onWidth: (width: number | null) => void;
}

export function ListResizer({ width, onWidth }: ListResizerProps) {
  return (
    <PanelResizer
      className="rv-resize"
      label="Resize list"
      panelSelector=".rv-list"
      variable={VARIABLE}
      cap="--rv-list-cap"
      side="right"
      limits={LIST_WIDTH}
      width={width}
      onWidth={onWidth}
    />
  );
}
