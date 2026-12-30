import { AccessLinks, IslandLink } from './SettingsLinks.tsx';
import { findCommandOf } from '../ui/find-keys.ts';
import { BlobScout } from '../brand/BlobScout.tsx';
import { BackIcon, SearchIcon, XIcon } from '../ui/icons.tsx';
import { usePhone } from '../ui/breakpoints.ts';

import { useLayoutEffect, useEffect, useRef, useMemo, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { useQuery } from '@tanstack/react-query';
import { jevConnected, createSetupApi, setupKey } from '../api/setup.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { useCalendarStatus } from '../calendar/use-calendar.ts';
import { openMemoryPage } from '../memory/memory-route.ts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { SwitchWordsProvider } from '../ui/switch-words.ts';
import { reveal } from '../ui/transitions.tsx';
import { clearSettingFocus, requestSettingFocus } from './setting-focus.ts';
import { pageOf, partOf } from './section-ids.ts';
import { SettingsPageBody } from './SettingsPageBody.tsx';
import {
  availableSections,
  partsOf,
  type SettingsSection,
  type SettingsClient,
  type SettingsSectionEntry,
} from './settings-sections.tsx';
import { CompactHelp, RowHelp } from './RowHelp.tsx';
import { MEMORY_SEARCH, type SearchTarget } from './settings-pages.ts';
import type { SearchableSection } from './settings-search.ts';
import { SettingsSearch } from './SettingsSearch.tsx';
import './settings.css';
import './settings-cards.css';
import './settings-layout.css';
import './settings-eight.css';

interface SettingsPanesProps {
  section: SettingsSection;
  onSection: (section: SettingsSection) => void;
  onOpenChat: (conversationId: string) => void;
  onDevices: () => void;
  closeButton?: ReactNode;
}

function searchable(
  sections: readonly SettingsSectionEntry[],
  client: SettingsClient,
): SearchableSection<SearchTarget>[] {
  const inSettings = sections.flatMap((entry) => {
    const parts = partsOf(entry);
    return parts.map((part) => ({
      id: part.id,
      label: entry.parts ? part.title : entry.label,
      groupLabel: entry.label,
      rows: part.rows?.(client) ?? [],
    }));
  });
  return client.remote ? inSettings : [...inSettings, MEMORY_SEARCH];
}

export function SettingsPanes({
  onDevices,
  section,
  onSection,
  onOpenChat,
  closeButton,
}: SettingsPanesProps) {
  const setupApi = usePlaceApi(createSetupApi);
  const phone = useRemoteClient();
  const [sections] = useState(availableSections);
  const calendar = useCalendarStatus().data?.supported === true;
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get });
  const jev = jevConnected(setup.data);
  const index = useMemo(
    () => searchable(sections, { remote: phone.remote, calendar, jev }),
    [sections, phone.remote, calendar, jev],
  );
  const page = pageOf(section);
  const current = sections.find((entry) => entry.id === page);
  const [query, setQuery] = useState('');
  const narrow = usePhone();
  const [sheet, setSheet] = useState(false);
  if (!narrow && sheet) setSheet(false);
  const showing = narrow && sheet;
  const nav = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [target, setTarget] = useState(0);
  const pending = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (pending.current) requestSettingFocus(pending.current);
    pending.current = null;
  }, [target]);
  const openingSearch = useRef(false);
  function focusSearch() {
    const input = nav.current?.querySelector('input');
    input?.focus();
    input?.select();
  }
  function find() {
    if (!narrow || showing) return focusSearch();
    openingSearch.current = true;
    setSheet(true);
  }
  useLayoutEffect(() => {
    if (!showing) return;
    if (openingSearch.current) focusSearch();
    else nav.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    openingSearch.current = false;
  }, [showing]);
  function dismiss() {
    setSheet(false);
    setQuery('');
    if (showing) requestAnimationFrame(() => back.current?.focus());
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        (e.target instanceof Element &&
          e.target.closest('[role="dialog"]') !== nav.current?.closest('[role="dialog"]'))
      )
        return;
      if (e.key === 'Escape' && showing) {
        e.preventDefault();
        dismiss();
      }
      if (findCommandOf(e) === 'find') {
        e.preventDefault();
        find();
      }
    }
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  });

  const title = current?.label ?? '';

  const openSection = (next: SettingsSection) => {
    clearSettingFocus();
    dismiss();
    setTarget((t) => t + 1);
    onSection(next);
  };

  return (
    <>
      {showing && <div className="settings-shade" onClick={dismiss} />}
      <div ref={nav} className="set-nav eight-nav" data-sheet={showing || undefined}>
        <h2>
          Settings
          {showing && (
            <button
              className="btn ghost sm"
              type="button"
              aria-label="Dismiss sections"
              onClick={dismiss}
            >
              <XIcon />
            </button>
          )}
        </h2>
        <SettingsSearch
          sections={index}
          query={query}
          onQuery={setQuery}
          onChoose={(match) => {
            if (match.section === 'memory') openMemoryPage();
            else {
              setSheet(false);
              setQuery('');
              setTarget((t) => t + 1);
            }
            clearSettingFocus();
            if (match.section === 'memory') {
              if (match.row) requestSettingFocus(match.row);
            } else pending.current = match.row;
            if (match.section !== 'memory') onSection(match.section);
          }}
        />
        {query.trim() === '' && (
          <div role="tablist" aria-label="Settings sections" aria-orientation="vertical">
            {sections.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={entry.id === page}
                className="btn"
                onClick={() => openSection(entry.id)}
              >
                {entry.id === page && (
                  <motion.span
                    layoutId="set-nav-highlight"
                    className="set-nav-highlight"
                    transition={reveal}
                  />
                )}
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  {entry.icon}
                </svg>
                <span>{entry.label}</span>
              </button>
            ))}
          </div>
        )}
        <div className="eight-footer">
          <BlobScout size={20} /> Spark Outpost
        </div>
      </div>
      <div className="set-main eight-main" inert={showing}>
        <div className="set-head">
          {narrow && (
            <>
              <button
                ref={back}
                className="btn ghost"
                type="button"
                aria-label="Settings sections"
                aria-expanded={showing}
                onClick={() => setSheet(true)}
              >
                <BackIcon /> Settings
              </button>
              <button type="button" className="icon-btn" aria-label="Find a setting" onClick={find}>
                <SearchIcon />
              </button>
            </>
          )}
          {!narrow && <h3 id="set-title">{title}</h3>}
          {!narrow && current?.help && <RowHelp key={page} topic={title} text={current.help} />}
          {closeButton}
        </div>
        <div
          key={page}
          className="set-body settings-content"
          role="tabpanel"
          aria-labelledby="set-title"
        >
          <div>
            {narrow && (
              <h3 id="set-title">
                {title}
                {current?.help && <RowHelp topic={title} text={current.help} />}
              </h3>
            )}
            <CompactHelp value={true}>
              <SwitchWordsProvider value={true}>
                {page === 'privacy' && <AccessLinks onDevices={onDevices} />}
                {current && (
                  <SettingsPageBody
                    entry={current}
                    part={partOf(section)}
                    target={target}
                    setup={setup.data}
                    onOpenChat={onOpenChat}
                    onSection={onSection}
                  />
                )}
                {page === 'assistant' && <IslandLink />}
              </SwitchWordsProvider>
            </CompactHelp>
          </div>
        </div>
      </div>
    </>
  );
}
