import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { ConnectorId } from '../brand/ConnectorMark.tsx';
import { CalendarCard } from '../calendar/CalendarCard.tsx';
import { CloudflareCard } from '../cloudflare/CloudflareCard.tsx';
import {
  takeConnectorCardRequest,
  useConnectorCardRequests,
} from '../connectors/connector-open.ts';
import { CALENDAR_PATH, ChevronIcon, ExternalLinkIcon, VideoIcon } from '../ui/icons.tsx';
import { GitHubCard } from '../ship/GitHubCard.tsx';
import { SLACK_DESCRIPTION, SlackCard } from '../slack/SlackCard.tsx';
import { SlackcliCard } from '../slackcli/SlackcliCard.tsx';
import { SLACKCLI_DESCRIPTION } from '../slackcli/slackcli-model.ts';
import { ATLASSIAN_DESCRIPTION, AtlassianCard } from '../tickets/AtlassianCard.tsx';
import { SERVICENOW_DESCRIPTION, ServiceNowCard } from '../tickets/ServiceNowCard.tsx';
import { TicketSourceCard } from '../tickets/TicketSourceCard.tsx';
import { ZoomCard } from '../zoom/ZoomCard.tsx';
import { GitCheck } from './GitCheck.tsx';

export interface Connector {
  id: ConnectorId;
  name: string;
  description: string;
  icon: ReactNode;
}

function ToolIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const connectors: Connector[] = [
  {
    id: 'github',
    name: 'GitHub',
    description: 'Open pull requests, read diffs, and check CI.',
    icon: (
      <ToolIcon>
        <circle cx="6" cy="5" r="2" />
        <circle cx="6" cy="19" r="2" />
        <circle cx="18" cy="7" r="2" />
        <path d="M6 7v10M18 9c0 5-7 3-7 8" />
      </ToolIcon>
    ),
  },
  {
    id: 'atlassian',
    name: 'Atlassian',
    description: ATLASSIAN_DESCRIPTION,
    icon: (
      <ToolIcon>
        <path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z" />
        <path d="M10 9v6" />
      </ToolIcon>
    ),
  },
  {
    id: 'linear',
    name: 'Linear',
    description: 'Pull issues into chats, search your workspace, and move them along as you ship.',
    icon: (
      <ToolIcon>
        <circle cx="12" cy="12" r="9" />
        <path d="m8 12 3 3 5-6" />
      </ToolIcon>
    ),
  },
  {
    id: 'slack',
    name: 'Slack',
    description: SLACK_DESCRIPTION,
    icon: (
      <ToolIcon>
        <path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16" />
      </ToolIcon>
    ),
  },
  {
    id: 'slackcli',
    name: 'Slack (slackcli)',
    description: SLACKCLI_DESCRIPTION,
    icon: (
      <ToolIcon>
        <path d="m5 8 4 4-4 4" />
        <path d="M12 16h7" />
      </ToolIcon>
    ),
  },
  {
    id: 'servicenow',
    name: 'ServiceNow',
    description: SERVICENOW_DESCRIPTION,
    icon: (
      <ToolIcon>
        <path d="M4 18h16" />
        <path d="M6 18a6 6 0 0 1 12 0" />
        <path d="M12 12V9" />
        <path d="M10 7h4" />
      </ToolIcon>
    ),
  },
];

const CALENDAR_ICON = (
  <ToolIcon>
    <path d={CALENDAR_PATH} />
  </ToolIcon>
);

export function ConnectorGrid({ paged = false }: { paged?: boolean }) {
  const [openId, setOpenId] = useState<string | null>(takeConnectorCardRequest);
  const [returnTo, setReturnTo] = useState<{ id: string } | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  useConnectorCardRequests(useCallback((id: ConnectorId) => setOpenId(id), []));
  useEffect(() => {
    if (!returnTo) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-connector="${returnTo.id}"] .pc-head`)
      ?.focus();
  }, [returnTo]);
  const toggle = (id: string) => setOpenId((current) => (current === id ? null : id));
  const backToList = () => {
    if (openId) setReturnTo({ id: openId });
    setOpenId(null);
  };
  return (
    <>
      {paged && openId && (
        <button type="button" className="cx-back" onClick={backToList}>
          <ChevronIcon />
          All connectors
        </button>
      )}
      <ConnectorList listRef={listRef} paged={paged} openId={openId} toggle={toggle} />
    </>
  );
}

interface ConnectorListProps {
  listRef: RefObject<HTMLUListElement | null>;
  paged: boolean;
  openId: string | null;
  toggle: (id: string) => void;
}

function ConnectorList({ listRef, paged, openId, toggle }: ConnectorListProps) {
  return (
    <ul ref={listRef} className={paged ? 'cgrid cgrid-paged' : 'cgrid'}>
      {connectors.map((connector) => {
        if (connector.id === 'github') {
          return (
            <GitHubCard
              key={connector.id}
              icon={connector.icon}
              open={openId === connector.id}
              onToggle={() => toggle(connector.id)}
            />
          );
        }
        if (connector.id === 'atlassian') {
          return (
            <AtlassianCard
              key={connector.id}
              icon={connector.icon}
              open={openId === connector.id}
              onToggle={() => toggle(connector.id)}
            />
          );
        }
        if (connector.id === 'servicenow') {
          return (
            <ServiceNowCard
              key={connector.id}
              icon={connector.icon}
              open={openId === connector.id}
              onToggle={() => toggle(connector.id)}
            />
          );
        }
        if (connector.id === 'slackcli') {
          return (
            <SlackcliCard
              key={connector.id}
              icon={connector.icon}
              open={openId === connector.id}
              onToggle={() => toggle(connector.id)}
            />
          );
        }
        if (connector.id === 'linear') {
          return (
            <TicketSourceCard
              key={connector.id}
              source={connector.id}
              icon={connector.icon}
              description={connector.description}
              open={openId === connector.id}
              onToggle={() => toggle(connector.id)}
            />
          );
        }
        return (
          <SlackCard
            key={connector.id}
            icon={connector.icon}
            open={openId === connector.id}
            onToggle={() => toggle(connector.id)}
          />
        );
      })}
      <CalendarCard
        icon={CALENDAR_ICON}
        open={openId === 'calendar'}
        onToggle={() => toggle('calendar')}
      />
      <ZoomCard icon={<VideoIcon />} open={openId === 'zoom'} onToggle={() => toggle('zoom')} />
      <CloudflareCard
        icon={<ExternalLinkIcon />}
        open={openId === 'cloudflare'}
        onToggle={() => toggle('cloudflare')}
      />
    </ul>
  );
}

export function ToolsStep() {
  return (
    <>
      <h2 id="onbTitle">Bring in your tools</h2>
      <p className="lede">
        Git lets chats work on their own branches. The rest are optional: connect them now or later
        in Settings.
      </p>
      <GitCheck />
      <ConnectorGrid />
    </>
  );
}
