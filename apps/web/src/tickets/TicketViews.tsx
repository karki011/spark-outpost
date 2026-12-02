import { useId, useState, type KeyboardEvent } from 'react';
import type { AttentionSettings } from '@spark-outpost/contracts';
import { ChevronIcon } from '../ui/icons.tsx';
import { Glyph, type GlyphName } from './ticket-icons.tsx';
import { attentionRule, type TicketFilters, type TicketView } from './ticket-model.ts';
import { nextViewIndex, type NavFilter, type ViewItem } from './ticket-views.ts';

interface TicketViewsProps {
  items: readonly ViewItem[];
  current: TicketView | null;
  settings: AttentionSettings;
  onView: (view: TicketView) => void;
  projects: readonly NavFilter[];
  sources: readonly NavFilter[];
  filters: TicketFilters;
  onFilters: (filters: TicketFilters) => void;
}

function FilterGroup({
  title,
  glyph,
  items,
  chosen,
  onChoose,
}: {
  title: string;
  glyph: GlyphName;
  items: readonly NavFilter[];
  chosen: string;
  onChoose: (id: string) => void;
}) {
  if (items.length === 0) return null;
  const tabStop = items.some((item) => item.id === chosen) ? chosen : items[0]!.id;
  return (
    <div className="ib-group" role="group" aria-label={title}>
      <p className="ib-sec" aria-hidden="true">
        {title}
      </p>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="ib-item ib-filter"
          aria-pressed={chosen === item.id}
          tabIndex={item.id === tabStop ? 0 : -1}
          onClick={(event) => {
            if (chosen === item.id && item.count === 0) {
              event.currentTarget
                .closest('nav')
                ?.querySelector<HTMLElement>(':scope > .ib-item[aria-pressed="true"]')
                ?.focus();
            }
            onChoose(chosen === item.id ? '' : item.id);
          }}
        >
          <Glyph name={glyph} size={15} />
          <span className="l" title={item.label}>
            {item.label}
          </span>
          <span className="n">{item.count}</span>
        </button>
      ))}
    </div>
  );
}

const GLYPHS: Record<TicketView, GlyphName> = {
  inbox: 'home',
  attention: 'warn',
  spark: 'chat',
  started: 'play',
  up_next: 'circle',
  review: 'pr',
  done: 'check',
  snoozed: 'snooze',
  created: 'pen',
};

function itemClass(item: ViewItem): string {
  if (item.count === 0) return 'ib-item zero';
  return item.id === 'attention' ? 'ib-item attn' : 'ib-item';
}

function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const group = (event.target as HTMLElement).closest('.ib-group');
  const scope = group ?? event.currentTarget;
  const selector = group ? '.ib-item' : ':scope > .ib-item';
  const buttons = [...scope.querySelectorAll<HTMLButtonElement>(selector)];
  const at = buttons.indexOf(event.target as HTMLButtonElement);
  const next = at < 0 ? null : nextViewIndex(event.key, at, buttons.length);
  if (next === null) return;
  event.preventDefault();
  buttons[next]?.focus();
}

function AttentionRules({ settings }: { settings: AttentionSettings }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="ib-foot">
      <button
        type="button"
        className="ib-rules"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <ChevronIcon />
        Attention rules
      </button>
      <p id={id} hidden={!open}>
        {attentionRule(settings)}
      </p>
    </div>
  );
}

export function TicketViews(props: TicketViewsProps) {
  const { items, current, settings, onView, filters, onFilters } = props;
  const tabStop = current ?? items[0]?.id;
  return (
    <nav className="ib-nav" aria-label="Ticket views" onKeyDown={moveFocus}>
      <p className="ib-sec">Views</p>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className={itemClass(item)}
          aria-pressed={current === item.id}
          tabIndex={item.id === tabStop ? 0 : -1}
          onClick={() => onView(item.id)}
        >
          <Glyph name={GLYPHS[item.id]} size={15} />
          <span className="l" title={item.label}>
            {item.label}
          </span>
          {item.count !== null && <span className="n">{item.count}</span>}
        </button>
      ))}
      <FilterGroup
        title="Projects"
        glyph="box"
        items={props.projects}
        chosen={filters.project}
        onChoose={(project) => onFilters({ ...filters, project })}
      />
      <FilterGroup
        title="Sources"
        glyph="ticket"
        items={props.sources}
        chosen={filters.source === 'all' ? '' : filters.source}
        onChoose={(source) =>
          onFilters({
            source: (source || 'all') as TicketFilters['source'],
            project: source ? '' : filters.project,
          })
        }
      />
      <AttentionRules settings={settings} />
    </nav>
  );
}
