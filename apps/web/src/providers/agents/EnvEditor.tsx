import { XIcon } from '../../ui/icons.tsx';
import { newEnvRow, type EnvRow } from './env-draft.ts';

interface EnvEditorProps {
  rows: readonly EnvRow[];
  disabled: boolean;
  onChange: (rows: EnvRow[]) => void;
}

export function EnvEditor({ rows, disabled, onChange }: EnvEditorProps) {
  const set = (key: string, change: Partial<EnvRow>) =>
    onChange(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));

  return (
    <fieldset className="agent-env" disabled={disabled}>
      <legend>
        Environment <span className="muted">· optional</span>
      </legend>
      <p className="note">
        Most agents need none. Values that look like keys are kept in your keychain.
      </p>
      {rows.map((row) => (
        <div className="agent-env-row" key={row.key}>
          <input
            className="inp mono"
            aria-label="Variable name"
            placeholder="NAME"
            value={row.name}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) =>
              set(row.key, { name: event.target.value, ...(row.stored ? { stored: false } : {}) })
            }
          />
          <input
            className="inp mono"
            aria-label={`Value of ${row.name || 'the variable'}`}
            placeholder={row.stored ? 'Kept in your keychain' : 'value'}
            type={row.stored ? 'password' : 'text'}
            value={row.value}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => set(row.key, { value: event.target.value })}
          />
          <button
            type="button"
            className="icon-btn"
            aria-label={`Remove ${row.name || 'variable'}`}
            onClick={() => onChange(rows.filter((other) => other.key !== row.key))}
          >
            <XIcon />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn line sm"
        onClick={() => onChange([...rows, newEnvRow()])}
      >
        Add variable
      </button>
    </fieldset>
  );
}
