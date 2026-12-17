import { useSidebarLayout } from './sidebar-layout.tsx';

export function SidebarEdges() {
  const layout = useSidebarLayout();
  if (!layout) return null;
  return (
    <>
      <div className="scrim" aria-hidden="true" onClick={layout.closeDrawer} />
      {layout.collapsed && !layout.floating && (
        <div
          className="side-peek-edge"
          aria-hidden="true"
          onPointerEnter={layout.peekSoon}
          onPointerLeave={layout.peekCancel}
        />
      )}
    </>
  );
}
