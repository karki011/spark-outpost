import { createContext, use, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { SubagentRow } from '@spark-outpost/contracts';
import { ChatFace } from '../../brand/ChatFace.tsx';
import { workerIdentity, workerRole } from '../../crew/worker-identity.ts';
import { ChevronIcon } from '../../ui/icons.tsx';
import { usePopover } from '../../ui/use-popover.ts';
import { usePaneId } from '../split/chat-pane.ts';
import { OpenAgentsContext, SubagentsLine } from './SubagentsLine.tsx';
import './background-agents.css';

const AgentDock = createContext<{
  element: HTMLElement;
  announce: (text: string) => void;
  runId: string;
} | null>(null);

const DockRef = createContext<((element: HTMLDivElement | null) => void) | null>(null);

export function AgentDockProvider({
  runId,
  children,
}: {
  runId: string | undefined;
  children: ReactNode;
}) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [message, announce] = useState('');
  const dock = useMemo(
    () => (element && runId ? { element, announce, runId } : null),
    [element, runId],
  );
  return (
    <DockRef value={setElement}>
      <span className="sr-only" role="status">
        {message}
      </span>
      <AgentDock value={dock}>{children}</AgentDock>
    </DockRef>
  );
}

export function AgentDockTarget() {
  return <div className="agent-dock" ref={use(DockRef)} />;
}

interface Props {
  runId: string;
  rows: readonly SubagentRow[];
  live: boolean;
  leadModel: string | null;
}

export function TurnAgents(props: Props) {
  const dock = use(AgentDock);
  const openAgents = use(OpenAgentsContext);
  const active = props.live ? props.rows.filter((row) => row.state === 'working') : [];
  const announce = openAgents && dock?.runId === props.runId ? dock.announce : null;
  const count = active.length;
  useEffect(() => {
    if (!announce || !count) return;
    announce(`${count} ${count === 1 ? 'agent' : 'agents'} working`);
  }, [announce, count]);
  const working = count > 0;
  useEffect(() => {
    if (!announce || !working) return;
    return () => announce('No agents working');
  }, [announce, working]);
  if (!active.length) return null;
  if (!openAgents || dock?.runId !== props.runId) {
    return <SubagentsLine {...props} active={active} />;
  }
  return createPortal(
    <BackgroundAgents
      active={active}
      total={props.rows.length}
      onView={(id) => openAgents(props.runId, id)}
    />,
    dock.element,
  );
}

function BackgroundAgents({
  active,
  total,
  onView,
}: {
  active: readonly SubagentRow[];
  total: number;
  onView: (id?: string) => void;
}) {
  const { open, toggle, setOpen, anchorRef, panelRef } = usePopover<
    HTMLButtonElement,
    HTMLDivElement
  >();
  const id = useId();
  const listId = usePaneId(id);
  const view = (id?: string) => {
    setOpen(false);
    onView(id);
  };
  return (
    <div className="background-agents">
      <button
        type="button"
        className="btn xs ghost"
        ref={anchorRef}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={toggle}
      >
        <span className="ba-faces" aria-hidden="true">
          {active.slice(0, 3).map((row) => (
            <ChatFace key={row.id} chatId={workerIdentity(row.id)} size="row" state="working" />
          ))}
        </span>
        Background work · {active.length} {active.length === 1 ? 'agent' : 'agents'}
        <ChevronIcon />
      </button>
      {open && (
        <div
          className="ba-panel"
          id={listId}
          ref={panelRef}
          role="group"
          aria-label="Background agents"
        >
          <div className="ba-header">
            Working
            <button type="button" className="btn ghost xs" onClick={() => view()}>
              View agents ({total})
            </button>
          </div>
          {active.slice(0, 5).map((row) => (
            <button
              className="btn ghost sm ba-agent"
              key={row.id}
              title={row.name}
              aria-label={[row.name, row.task !== row.name && row.task].filter(Boolean).join(' ')}
              type="button"
              onClick={() => view(row.id)}
            >
              <ChatFace chatId={workerIdentity(row.id)} size="row" state="working" />
              <span className="ba-name">{workerRole(row.name) ?? row.name}</span>
              {row.task && row.task !== row.name && (
                <span className="ba-task">{row.task.split('\n', 1)[0]?.slice(0, 120)}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
