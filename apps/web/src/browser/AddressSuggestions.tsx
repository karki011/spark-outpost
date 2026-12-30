import './address-suggestions.css';
import { useEffect } from 'react';
import { Keys } from '../ui/Keys.tsx';
import { GlobeIcon, SearchIcon } from '../ui/icons.tsx';
import { MAC } from '../ui/shortcuts.ts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { BrowserHistoryEntry, BrowserProfile } from '@spark-outpost/contracts';
import { browserHistoryKey, createBrowserHistoryApi } from '../api/browser-history.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { useDebouncedValue } from '../ui/use-debounced-value.ts';
import type { SearchRow } from './address-model.ts';
import { SiteIcon } from './SiteIcon.tsx';
import { pageAddress, pageLabel } from './page-label.ts';
import { recheckNativePlacement } from './use-view-placement.ts';

const HISTORY_DELAY_MS = 120;
const SHOWN_SUGGESTIONS = 6;

export function shownSuggestions(
  entries: readonly BrowserHistoryEntry[],
): readonly BrowserHistoryEntry[] {
  return entries.slice(0, SHOWN_SUGGESTIONS);
}

export function useAddressSuggestions(
  profile: BrowserProfile | null,
  typed: string | null,
): readonly BrowserHistoryEntry[] {
  const browserHistoryApi = usePlaceApi(createBrowserHistoryApi);
  const text = (typed ?? '').trim();
  const searched = useDebouncedValue(text, HISTORY_DELAY_MS);
  const asking = profile !== null && searched !== '';
  const found = useQuery({
    queryKey: [...browserHistoryKey, profile, searched],
    queryFn: ({ signal }) => browserHistoryApi.search(profile ?? 'work', searched, signal),
    enabled: asking,
    placeholderData: keepPreviousData,
  });
  return asking && text !== '' ? shownSuggestions(found.data ?? []) : [];
}

interface PressedKey {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

const MAC_LINE_KEYS: Record<string, string> = { n: 'ArrowDown', p: 'ArrowUp' };

export function suggestionKey(event: PressedKey, mac = MAC): string | null {
  if (event.metaKey || event.altKey || event.shiftKey) return null;
  if (event.ctrlKey) return mac ? (MAC_LINE_KEYS[event.key] ?? null) : null;
  return event.key;
}

export function stepSuggestion(active: number, count: number, key: string | null): number | null {
  if (count === 0) return null;
  if (key === 'ArrowDown') return active + 1 >= count ? -1 : active + 1;
  if (key === 'ArrowUp') return active < 0 ? count - 1 : active - 1;
  if (key === 'PageDown') return count - 1;
  if (key === 'PageUp') return 0;
  return null;
}

export type EscapeStep = 'close' | 'revert' | 'leave';

export function escapeStep(listOpen: boolean, edited: boolean): EscapeStep {
  if (listOpen) return 'close';
  return edited ? 'revert' : 'leave';
}

interface AddressSuggestionsProps {
  id: string;
  entries: readonly BrowserHistoryEntry[];
  search: SearchRow | null;
  active: number;
  onActive(index: number): void;
  onPick(url: string): void;
}

export function AddressSuggestions(props: AddressSuggestionsProps) {
  const { id, entries, search, active, onActive, onPick } = props;
  const last = entries.length;
  const searching = search !== null;
  useEffect(() => {
    recheckNativePlacement();
    return recheckNativePlacement;
  }, [entries.length, searching]);
  useEffect(() => {
    if (active >= 0)
      document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [id, active]);

  return (
    <div className="bp-suggest">
      <ul className="bp-suggest-list" id={id} role="listbox" aria-label="Suggestions">
        {entries.map((entry, index) => (
          <li
            key={entry.url}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === active}
            className={index === active ? 'bp-suggest-row act' : 'bp-suggest-row'}
            onPointerDown={(event) => event.preventDefault()}
            onPointerMove={() => onActive(index)}
            onClick={() => onPick(entry.url)}
          >
            <span className="bp-suggest-icon" aria-hidden="true">
              <SiteIcon
                profile={entry.profile}
                url={entry.url}
                label={entry.title}
                fallback={<GlobeIcon />}
              />
            </span>
            <span className="bp-suggest-title">{pageLabel(entry.title, entry.url)}</span>
            {pageAddress(entry.title, entry.url) && (
              <span className="bp-suggest-url">{entry.url}</span>
            )}
          </li>
        ))}
        {search && (
          <li
            id={`${id}-${last}`}
            role="option"
            aria-selected={active === last}
            className={active === last ? 'bp-suggest-row act' : 'bp-suggest-row'}
            onPointerDown={(event) => event.preventDefault()}
            onPointerMove={() => onActive(last)}
            onClick={() => onPick(search.url)}
          >
            <span className="bp-suggest-icon" aria-hidden="true">
              <SearchIcon />
            </span>
            <span className="bp-suggest-title">{search.title}</span>
            <span className="bp-suggest-url">{search.detail}</span>
          </li>
        )}
      </ul>
      <p className="bp-suggest-keys" aria-hidden="true">
        <span>
          <Keys keys={['↑', '↓']} /> choose
        </span>
        <span>
          <Keys keys={['↵']} /> open
        </span>
        <span>
          <Keys keys={['esc']} /> close
        </span>
      </p>
    </div>
  );
}
