import { useState } from 'react';
import { useNavigation } from './navigation-context.ts';
import { defaults, MAX_PINS } from './use-navigation-pins.ts';
import type { AppView } from '../Destinations.tsx';
import { StrokeIcon } from '../../ui/icons.tsx';

export function ShortcutEditor({ phone, close }: { phone: boolean; close: () => void }) {
  const { destinations, pins, savePins } = useNavigation();
  const [selected, setDraft] = useState(pins);
  const draft = selected.filter((id) => destinations.some((d) => d.id === id));
  const [removed, setRemoved] = useState<Set<AppView> | 'replace'>(() => new Set());
  const [failed, setFailed] = useState(false);
  const choices = destinations.filter((d) => d.id !== 'chats');
  function move(id: AppView, delta: number) {
    const next = draft.filter((p) => p !== id);
    next.splice(draft.indexOf(id) + delta, 0, id);
    setDraft(next);
  }
  return (
    <>
      <p>
        {phone
          ? 'Choose one shortcut between Camps and More.'
          : 'Add up to six shortcuts after Camps.'}
      </p>
      {phone ? (
        <label>
          <input
            type="radio"
            name="shortcut"
            checked={!draft.length}
            onChange={() => setDraft([])}
          />
          None
        </label>
      ) : (
        draft.map((id, i) => {
          const item = choices.find((d) => d.id === id);
          if (!item) return null;
          return (
            <div key={id} className="rail-sort">
              {item.icon}
              <span>{item.label}</span>
              <button
                type="button"
                className="icon-btn"
                disabled={!i}
                aria-label={'Move ' + item.label + ' up'}
                onClick={() => move(id, -1)}
              >
                <StrokeIcon path="M6 15l6-6 6 6" />
              </button>
              <button
                type="button"
                className="icon-btn"
                disabled={i === draft.length - 1}
                aria-label={'Move ' + item.label + ' down'}
                onClick={() => move(id, 1)}
              >
                <StrokeIcon path="M6 9l6 6 6-6" />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={'Remove ' + item.label}
                onClick={() => {
                  if (removed !== 'replace') setRemoved(new Set(removed).add(id));
                  setDraft(draft.filter((p) => p !== id));
                }}
              >
                <StrokeIcon path="M5 12h14" />
              </button>
            </div>
          );
        })
      )}
      {!phone && <hr />}
      {choices.map(({ id, label, icon }) =>
        phone ? (
          <label key={id}>
            <input
              type="radio"
              name="shortcut"
              checked={draft.includes(id)}
              onChange={() => setDraft([id])}
            />
            {icon}
            {label}
          </label>
        ) : (
          !draft.includes(id) && (
            <button
              type="button"
              className="rail-link"
              key={id}
              disabled={draft.length >= MAX_PINS}
              onClick={() => {
                if (removed !== 'replace' && removed.has(id)) {
                  const remaining = new Set(removed);
                  remaining.delete(id);
                  setRemoved(remaining);
                }
                setDraft([...draft, id]);
              }}
            >
              {icon}
              {label}
              <span>+</span>
            </button>
          )
        ),
      )}
      {failed && <p role="alert">Couldn’t save pins on this device.</p>}
      <footer>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setRemoved('replace');
            setDraft(defaults(phone));
          }}
        >
          Reset
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            if (savePins(draft, removed)) close();
            else setFailed(true);
          }}
        >
          Save
        </button>
      </footer>
    </>
  );
}
