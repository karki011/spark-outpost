import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ATLASSIAN_NAME,
  SERVICENOW_NAME,
  ticketSourceNames,
  ticketsFlowFrom,
  type TicketConnections,
  type TicketSourceId,
} from '@spark-outpost/contracts';
import { useExpandReveal } from '../ui/transitions.tsx';
import { TicketConnectForm } from './TicketConnectForm.tsx';
import { LinearMark, ServiceNowMark, TicketGlyph } from './ticket-icons.tsx';

interface ConnectChoice {
  source: TicketSourceId;
  label: string;
  icon: ReactNode;
}

const CHOICES: ConnectChoice[] = [
  { source: 'jira', label: `Connect ${ATLASSIAN_NAME}`, icon: <TicketGlyph /> },
  { source: 'linear', label: 'Connect Linear', icon: <LinearMark /> },
  { source: 'servicenow', label: `Connect ${SERVICENOW_NAME}`, icon: <ServiceNowMark /> },
];

function ConnectButton({
  choice,
  primary,
  focused,
  onPick,
}: {
  choice: ConnectChoice;
  primary: boolean;
  focused: boolean;
  onPick: (source: TicketSourceId) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (focused) ref.current?.focus();
  }, [focused]);

  return (
    <button
      ref={ref}
      type="button"
      className={primary ? 'btn primary' : 'btn line'}
      onClick={() => onPick(choice.source)}
    >
      {choice.icon}
      {choice.label}
    </button>
  );
}

function ConnectButtons({
  focus,
  onPick,
}: {
  focus: TicketSourceId | null;
  onPick: (source: TicketSourceId) => void;
}) {
  return CHOICES.map((choice, index) => (
    <ConnectButton
      key={choice.source}
      choice={choice}
      primary={index === 0}
      focused={focus === choice.source}
      onPick={onPick}
    />
  ));
}

const nameOf = (source: TicketSourceId) =>
  source === 'jira' ? ATLASSIAN_NAME : ticketSourceNames[source];

function unreachableNote(source: TicketSourceId): string {
  const what = source === 'servicenow' ? 'no record types are' : 'no tickets are';
  return `Connected, but ${what} reachable. Check the account’s access, then try again.`;
}

export function ConnectTickets() {
  const [source, setSource] = useState<TicketSourceId | null>(null);
  const [returnTo, setReturnTo] = useState<TicketSourceId | null>(null);
  const [unreachable, setUnreachable] = useState<TicketSourceId | null>(null);
  const expand = useExpandReveal();
  const cancel = () => {
    setReturnTo(source);
    setSource(null);
  };
  const pick = (next: TicketSourceId) => {
    setUnreachable(null);
    setSource(next);
  };
  const connected = (connections: TicketConnections) => {
    if (connections.connections.some(ticketsFlowFrom)) return;
    setUnreachable(source);
    cancel();
  };
  return (
    <div className="tk-empty">
      <div>
        <span className="tk-big" aria-hidden="true">
          <TicketGlyph size={26} />
        </span>
        <h2>See your tickets here</h2>
        <p>Connect a tracker to sort your tickets by what needs you.</p>
        <AnimatePresence initial={false} mode="wait">
          {source ? (
            <motion.div key={source} className="tk-connect-wrap" {...expand}>
              <section className="tk-connect-card" aria-label={`Connect ${nameOf(source)}`}>
                <h3>Connect {nameOf(source)}</h3>
                <TicketConnectForm source={source} onConnected={connected} onCancel={cancel} />
              </section>
            </motion.div>
          ) : (
            <motion.div key="cta" className="tk-cta" {...expand}>
              <ConnectButtons focus={returnTo} onPick={pick} />
            </motion.div>
          )}
        </AnimatePresence>
        {unreachable && (
          <p className="tk-cform-err" role="alert">
            {unreachableNote(unreachable)}
          </p>
        )}
        <p className="tk-foot">
          Tokens stay in your macOS keychain. Spark changes a ticket only when you start work, open
          a PR or assign it to yourself.
        </p>
      </div>
    </div>
  );
}
