import { useId, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence } from 'motion/react';
import type { CustomAgent, FoundAgent } from '@spark-outpost/contracts';
import { FolderDialog } from '../../chat/project/FolderDialog.tsx';
import { formatArgs, parseArgs } from './command-line.ts';
import { EnvEditor } from './EnvEditor.tsx';
import { envMissingValue, envRequest, envRows, newEnvRow, type EnvRow } from './env-draft.ts';
import { FoundOnMac } from './FoundOnMac.tsx';

export interface AgentDraft {
  name: string;
  command: string;
  args: string[];
  env: Record<string, string | null>;
}

interface AgentCommandFormProps {
  agent: CustomAgent | null;
  saving: boolean;
  busy?: boolean;
  error: string | null;
  onSave: (draft: AgentDraft, onSaved: (agent: CustomAgent) => void) => void;
}

function folderOf(command: string): string | null {
  const at = command.lastIndexOf('/');
  return at > 0 ? command.slice(0, at) : null;
}

function savedDraft(agent: CustomAgent): AgentDraft {
  return {
    name: agent.name,
    command: agent.command,
    args: [...agent.args],
    env: envRequest(envRows(agent)),
  };
}

export function AgentCommandForm({
  agent,
  saving,
  busy = false,
  error,
  onSave,
}: AgentCommandFormProps) {
  const id = useId();
  const locked = agent?.source === 'registry';
  const disabled = saving || busy;
  const [name, setName] = useState(agent?.name ?? '');
  const [command, setCommand] = useState(agent?.command ?? '');
  const [args, setArgs] = useState(formatArgs(agent?.args ?? []));
  const [env, setEnv] = useState<EnvRow[]>(() => envRows(agent));
  const [filledFrom, setFilledFrom] = useState<FoundAgent | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const chooseRef = useRef<HTMLButtonElement>(null);

  const draft: AgentDraft = {
    name: name.trim(),
    command: command.trim(),
    args: parseArgs(args),
    env: envRequest(env),
  };
  const missing = !draft.name
    ? 'Give the agent a name.'
    : !draft.command
      ? 'Enter its command.'
      : envMissingValue(env);
  const changed = !agent || JSON.stringify(draft) !== JSON.stringify(savedDraft(agent));

  const use = (found: FoundAgent) => {
    setFilledFrom(found);
    setName(found.name);
    setCommand(found.path);
    setArgs(formatArgs(found.args));
    setEnv(Object.entries(found.env).map(([key, value]) => newEnvRow(key, value)));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!missing && changed && !disabled) onSave(draft, (saved) => setEnv(envRows(saved)));
  };

  return (
    <form className="mpanel ep-form agent-form" onSubmit={submit} aria-label="Connection details">
      {!agent && <FoundOnMac chosen={filledFrom?.path ?? null} disabled={disabled} onUse={use} />}
      <div className="ep-field">
        <label htmlFor={`${id}-name`}>Name</label>
        <input
          id={`${id}-name`}
          className="inp"
          value={name}
          maxLength={60}
          placeholder="OpenCode"
          autoComplete="off"
          disabled={disabled}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="ep-field">
        <label htmlFor={`${id}-command`}>Command</label>
        <div className="keyrow">
          <input
            id={`${id}-command`}
            className="inp mono"
            value={command}
            placeholder="/opt/homebrew/bin/opencode"
            spellCheck={false}
            autoComplete="off"
            readOnly={locked}
            disabled={disabled}
            onChange={(event) => setCommand(event.target.value)}
          />
          {!locked && (
            <button
              ref={chooseRef}
              type="button"
              className="btn line sm"
              disabled={disabled}
              onClick={() => setBrowsing(true)}
            >
              Choose file…
            </button>
          )}
        </div>
      </div>
      <div className="ep-field">
        <label htmlFor={`${id}-args`}>Arguments</label>
        <input
          id={`${id}-args`}
          className="inp mono"
          value={args}
          placeholder="acp"
          spellCheck={false}
          autoComplete="off"
          aria-describedby={`${id}-args-note`}
          readOnly={locked}
          disabled={disabled}
          onChange={(event) => setArgs(event.target.value)}
        />
        <small className="note" id={`${id}-args-note`}>
          {locked ? (
            'The registry sets the command and arguments. They change only when you update.'
          ) : filledFrom ? (
            <>
              Filled from the registry’s entry for {filledFrom.name}
              {filledFrom.docs && (
                <>
                  {' · '}
                  <a href={filledFrom.docs} target="_blank" rel="noreferrer">
                    {filledFrom.name}’s docs
                  </a>
                </>
              )}
            </>
          ) : (
            'Most agents need an argument such as acp or --acp to speak ACP. Separate words with spaces.'
          )}
        </small>
      </div>
      <EnvEditor rows={env} disabled={disabled} onChange={setEnv} />
      {error && (
        <p className="agent-error" role="alert">
          {error}
        </p>
      )}
      <div className="agent-form-actions">
        {missing && <small className="note">{missing}</small>}
        <button
          type="submit"
          className="btn primary sm"
          disabled={Boolean(missing) || !changed || disabled}
        >
          {saving ? 'Saving…' : agent ? 'Save and test' : 'Add and test'}
        </button>
      </div>
      <AnimatePresence>
        {browsing && (
          <FolderDialog
            key="program"
            purpose="program"
            startPath={folderOf(command)}
            linking={false}
            error={null}
            onUse={(picked) => {
              setCommand(picked);
              setBrowsing(false);
              chooseRef.current?.focus();
            }}
            onClose={() => {
              setBrowsing(false);
              chooseRef.current?.focus();
            }}
          />
        )}
      </AnimatePresence>
    </form>
  );
}
