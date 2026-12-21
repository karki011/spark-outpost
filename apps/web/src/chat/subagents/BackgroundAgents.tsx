import { createContext, use, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { SubagentRow } from '@spark-outpost/contracts';
import { LiveElapsed } from '../../ui/LiveElapsed.tsx';
import { agentActivity, agentPurpose } from './agent-cards.ts';
import { workerModelLabel } from '../../crew/worker-identity.ts';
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
    anchorRef.current?.focus({ preventScroll: true });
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
        <span className="ba-dot" aria-hidden="true" />
        {active.length} {active.length === 1 ? 'agent' : 'agents'} working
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
            Tasks
            <button type="button" className="btn ghost xs" onClick={() => view()}>
              View agents ({total})
            </button>
          </div>
          {active.map((row) => {
            const task = agentPurpose(row.task, row.name);
            const activity = agentActivity(row)?.full;
            const model = workerModelLabel(row.usage);
            return (
              <button
                type="button"
                key={row.id}
                className="ba-agent"
                onClick={() => view(row.id)}
                title={[row.name, task, model].filter(Boolean).join(' · ')}
              >
                <span className="ba-dot" aria-hidden="true" />
                <span className="ba-body">
                  <span className="ba-task">{task || row.name}</span>
                  {activity && <span className="ba-now">{activity}</span>}
                </span>
                {model && <span className="ba-model">{model}</span>}
                {row.startedAt !== null && <LiveElapsed since={row.startedAt} />}
                <ChevronIcon />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
