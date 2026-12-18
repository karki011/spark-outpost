import { use, useState, useEffect, useRef } from 'react';
import { AgentCards } from './AgentCards.tsx';
import { workerPresentation } from '../../crew/worker-identity.ts';
import {
  AgentBoardContext,
  useAgentsFocusRequest,
  useFocusedAgent,
  useShownAgents,
} from './agent-board.ts';
import { usePaneId } from '../split/chat-pane.ts';

export function AgentsSection() {
  const board = use(AgentBoardContext);
  const shown = useShownAgents();
  const focusRequest = useAgentsFocusRequest();
  const focusedAgent = useFocusedAgent();
  const [query, setQuery] = useState('');
  const [lastFocus, setLastFocus] = useState(focusRequest);
  if (focusRequest !== lastFocus) {
    setLastFocus(focusRequest);
    setQuery('');
  }
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = usePaneId('wp-agents');

  useEffect(() => {
    if (!focusRequest || !shown?.rows.length) return;
    if (focusedAgent) {
      if (shown.rows.some((row) => row.id === focusedAgent.workerId))
        board?.consumeFocus(focusRequest);
      return;
    }
    const frame = requestAnimationFrame(() => {
      board?.consumeFocus(focusRequest);
      heading.current?.focus();
      heading.current?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [board, focusRequest, focusedAgent, shown]);

  if (!shown || shown.rows.length === 0) return null;
  const search = query.trim().toLowerCase();
  const rows = search
    ? shown.rows.filter((row) =>
        [row.name, row.task, row.state, workerPresentation(row.state, shown.live).label, row.step]
          .join(' ')
          .toLowerCase()
          .includes(search),
      )
    : shown.rows;
  return (
    <section className="wsec ac-section" aria-labelledby={headingId}>
      <h2 id={headingId} ref={heading} tabIndex={-1} className="ac-head section-label">
        Agents · {shown.rows.length}
      </h2>
      {(shown.rows.length > 5 || query) && (
        <div className="chg-find">
          <input
            className="inp"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search agents"
            placeholder="Find an agent, task or status"
          />
        </div>
      )}
      {!rows.length && <p className="wnote">No matching agents.</p>}
      <AgentCards
        rows={rows}
        live={shown.live}
        focus={focusedAgent}
        leadModel={shown.leadModel}
        runId={shown.runId}
      />
    </section>
  );
}
