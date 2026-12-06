import './address-bar.css';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { addressToUrl, type BrowserPaneTab, type BrowserProfile } from '@spark-outpost/contracts';
import { useSearchEngine } from '../browser-view/search-engine.ts';
import { usePaneId } from '../chat/split/chat-pane.ts';
import {
  AddressSuggestions,
  escapeStep,
  stepSuggestion,
  suggestionKey,
  useAddressSuggestions,
} from './AddressSuggestions.tsx';
import { restAddress, searchRow } from './address-model.ts';
import type { PaneCommands } from './pane-shortcuts.ts';

interface AddressBarProps {
  commands: PaneCommands;
  tab: BrowserPaneTab | null;
  placeholder?: string;
  history?: BrowserProfile | null;
}

export function AddressBar({
  commands,
  tab,
  placeholder = 'localhost:5173 or a web address',
  history = null,
}: AddressBarProps) {
  const errorId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(-1);
  const [keyed, setKeyed] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const listId = usePaneId('bp-address-suggestions');
  const found = useAddressSuggestions(history, focused ? draft : null);
  const search = searchRow(useSearchEngine(), focused ? draft : null);
  const rows = dismissed ? 0 : found.length + (search ? 1 : 0);
  const preview = keyed ? found[active]?.url : undefined;
  const picked = found[active]?.url ?? (active === found.length ? search?.url : undefined);
  const input = useRef<HTMLInputElement>(null);
  const url = tab?.url ?? '';

  useEffect(() => {
    if (focused) input.current?.select();
  }, [focused]);

  useEffect(() => {
    const choosing = document.activeElement?.closest('[role="radiogroup"]') ?? null;
    if (tab && tab.url === '' && !tab.loading && !choosing) input.current?.focus();
  }, [tab?.id, tab?.url, tab?.loading, tab]);

  const escape = () => {
    const step = escapeStep(rows > 0, draft !== null && draft !== url);
    setActive(-1);
    if (step === 'close') setDismissed(true);
    if (step === 'revert') {
      setDraft(null);
      requestAnimationFrame(() => input.current?.select());
    }
    if (step === 'leave') input.current?.blur();
  };
  const open = (opened: string) => {
    if (tab) commands.send({ command: 'navigate', tabId: tab.id, url: opened });
    else commands.send({ command: 'new_tab', url: opened });
    input.current?.blur();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const typed = picked ?? draft ?? url;
    const wanted = addressToUrl(typed) ? typed : (search?.url ?? null);
    setInvalid(wanted === null);
    if (wanted !== null) open(wanted);
  };
  const pick = (opened: string) => {
    open(opened);
    setDraft(opened);
  };

  return (
    <form className="bp-address" onSubmit={submit}>
      <span className="bp-url-wrap">
        <input
          ref={input}
          className="inp bp-url"
          type="text"
          inputMode="url"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          aria-label="Address"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={rows > 0}
          aria-controls={rows > 0 ? listId : undefined}
          aria-activedescendant={picked ? `${listId}-${active}` : undefined}
          aria-invalid={invalid}
          aria-describedby={invalid ? errorId : undefined}
          placeholder={placeholder}
          value={preview ?? draft ?? (focused ? url : restAddress(url))}
          onChange={(event) => {
            setDraft(event.target.value);
            setActive(-1);
            setKeyed(false);
            setDismissed(false);
            setInvalid(false);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setActive(-1);
            setKeyed(false);
            setDismissed(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              escape();
              return;
            }
            const next = stepSuggestion(active, rows, suggestionKey(event));
            if (next === null) return;
            event.preventDefault();
            setKeyed(true);
            setActive(next);
          }}
        />
        {tab?.loading && (
          <span className="bp-progress" role="progressbar" aria-label="Loading page" />
        )}
      </span>
      {rows > 0 && (
        <AddressSuggestions
          id={listId}
          entries={found}
          search={search}
          active={active}
          onActive={(index) => {
            setKeyed(false);
            setActive(index);
          }}
          onPick={pick}
        />
      )}
      {invalid && (
        <p id={errorId} className="bp-address-error" role="alert">
          Type a web address, like localhost:5173 or example.com.
        </p>
      )}
    </form>
  );
}
