import './mcp-form.css';
import { useId, useState, type FormEvent } from 'react';
import {
  MCP_CALLBACK_PORT_MAX,
  MCP_CALLBACK_PORT_MIN,
  MCP_NAME_PATTERN,
  mcpCallbackAddress,
  type McpTransport,
  type SaveUserMcpRequest,
  type UserMcpServer,
} from '@spark-outpost/contracts';
import { countLabel } from '../../ui/count-label.ts';
import { Segmented } from '../../ui/Segmented.tsx';
import { joinCommandLine, splitCommandLine, type SplitResult } from './mcp-command-line.ts';
import { McpPairsField, newPair, type Pair } from './McpPairsField.tsx';
import { McpPasteConfig } from './McpPasteConfig.tsx';
import type { PastedServer } from './mcp-paste.ts';

interface McpServerFormProps {
  server: UserMcpServer | null;
  busy: boolean;
  error: string | null;
  onSave: (body: SaveUserMcpRequest) => void;
  onCancel: () => void;
}

const TRANSPORTS: { id: McpTransport; label: string }[] = [
  { id: 'stdio', label: 'Command' },
  { id: 'http', label: 'HTTP' },
  { id: 'sse', label: 'SSE' },
];

type Field = 'name' | 'command' | 'url' | 'port';
const ALL_FIELDS: Field[] = ['name', 'command', 'url', 'port'];

function initialPairs(server: UserMcpServer | null): Pair[] {
  if (!server) return [];
  const names = server.transport === 'stdio' ? server.envNames : server.headerNames;
  return names.map((name) => newPair(name, '', server.secretNames.includes(name)));
}

function nameProblem(name: string): string | null {
  if (!name.trim()) return 'Enter a name.';
  return MCP_NAME_PATTERN.test(name.trim()) ? null : 'Use letters, numbers, - and _ (up to 64).';
}

function commandProblem(split: SplitResult): string | null {
  if (!split.ok) return split.error;
  return split.parts.length === 0 ? 'Enter the command that starts the server.' : null;
}

function urlProblem(url: string): string | null {
  const parsed = URL.parse(url.trim());
  return parsed && /^https?:$/.test(parsed.protocol) ? null : 'Enter an http:// or https:// URL.';
}

function portOf(text: string): number | null {
  const port = Number(text.trim());
  const whole = /^\d+$/.test(text.trim()) && Number.isInteger(port);
  return whole && port >= MCP_CALLBACK_PORT_MIN && port <= MCP_CALLBACK_PORT_MAX ? port : null;
}

function portProblem(text: string): string | null {
  if (!text.trim() || portOf(text) !== null) return null;
  return `Enter a port from ${MCP_CALLBACK_PORT_MIN} to ${MCP_CALLBACK_PORT_MAX}, or leave it empty.`;
}

export function McpServerForm({ server, busy, error, onSave, onCancel }: McpServerFormProps) {
  const ids = useId();
  const [name, setName] = useState(server?.name ?? '');
  const [transport, setTransport] = useState<McpTransport>(server?.transport ?? 'stdio');
  const [commandLine, setCommandLine] = useState(
    server?.command ? joinCommandLine([server.command, ...server.args]) : '',
  );
  const [url, setUrl] = useState(server?.url ?? '');
  const [pairs, setPairs] = useState<Pair[]>(() => initialPairs(server));
  const [clientId, setClientId] = useState(server?.oauthClient?.clientId ?? '');
  const [clientSecret, setClientSecret] = useState('');
  const [portText, setPortText] = useState(
    server?.oauthClient?.callbackPort ? String(server.oauthClient.callbackPort) : '',
  );
  const [touched, setTouched] = useState<ReadonlySet<Field>>(new Set());
  const stdio = transport === 'stdio';
  const split = splitCommandLine(commandLine);
  const parts = split.ok ? split.parts : [];
  const problems: Record<Field, string | null> = {
    name: nameProblem(name),
    command: stdio ? commandProblem(split) : null,
    url: stdio ? null : urlProblem(url),
    port: stdio || !clientId.trim() ? null : portProblem(portText),
  };
  const port = portOf(portText);
  const secretKept =
    server?.oauthClient?.secretSaved && server.oauthClient.clientId === clientId.trim();
  const valid = Object.values(problems).every((problem) => problem === null);
  const touch = (field: Field) => setTouched((current) => new Set(current).add(field));
  const shown = (field: Field) => (touched.has(field) ? problems[field] : null);
  const describedBy = (field: Field) => (shown(field) ? `${ids}-${field}` : undefined);

  const fill = (pasted: PastedServer) => {
    if (pasted.name) setName(pasted.name);
    setTransport(pasted.transport);
    setCommandLine(pasted.commandLine);
    setUrl(pasted.url);
    setPairs(pasted.values.map((entry) => newPair(entry.name, entry.value)));
    setTouched(new Set(ALL_FIELDS));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(new Set(ALL_FIELDS));
    if (!valid) return;
    const values = Object.fromEntries(
      pairs.filter((pair) => pair.name.trim() !== '').map((pair) => [pair.name.trim(), pair.value]),
    );
    onSave({
      name: name.trim(),
      transport,
      command: stdio ? (parts[0] ?? '') : null,
      args: stdio ? parts.slice(1) : [],
      url: stdio ? null : url.trim(),
      env: stdio ? values : {},
      headers: stdio ? {} : values,
      oauthClient:
        stdio || !clientId.trim()
          ? null
          : { clientId: clientId.trim(), clientSecret, callbackPort: port },
    });
  };

  const fieldError = (field: Field) =>
    shown(field) && (
      <small className="mcp-field-error" id={`${ids}-${field}`}>
        {shown(field)}
      </small>
    );

  return (
    <form className="mcp-form" aria-labelledby={`${ids}-title`} noValidate onSubmit={submit}>
      <div className="mcp-form-head">
        <h4 id={`${ids}-title`}>{server ? `Edit ${server.name}` : 'Add MCP server'}</h4>
        <McpPasteConfig onFill={fill} />
      </div>
      <div className="mcp-form-row">
        <div className="field">
          <label htmlFor={`${ids}-name-input`}>Name</label>
          <input
            id={`${ids}-name-input`}
            className="inp mono"
            value={name}
            placeholder="github"
            spellCheck={false}
            aria-invalid={Boolean(shown('name'))}
            aria-describedby={describedBy('name')}
            onBlur={() => touch('name')}
            onChange={(event) => setName(event.target.value)}
          />
          {fieldError('name')}
        </div>
        <div className="field">
          <span aria-hidden="true">Connection</span>
          <Segmented
            ariaLabel="Connection"
            options={TRANSPORTS}
            value={transport}
            onChange={(id) => {
              const next = TRANSPORTS.find((option) => option.id === id);
              if (next) setTransport(next.id);
            }}
          />
        </div>
      </div>
      {stdio ? (
        <div className="field">
          <label htmlFor={`${ids}-command-input`}>Command</label>
          <input
            id={`${ids}-command-input`}
            className="inp mono"
            value={commandLine}
            placeholder="npx -y @modelcontextprotocol/server-github"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={Boolean(shown('command'))}
            aria-describedby={describedBy('command')}
            onBlur={() => touch('command')}
            onChange={(event) => setCommandLine(event.target.value)}
          />
          {fieldError('command')}
          {parts.length > 1 && (
            <span className="mcp-parsed" aria-live="polite">
              Runs <code>{parts[0]}</code> with {countLabel(parts.length - 1, 'argument')}
              {parts.slice(1).map((part, index) => (
                <code key={index}>{part || '""'}</code>
              ))}
            </span>
          )}
        </div>
      ) : (
        <div className="field">
          <label htmlFor={`${ids}-url-input`}>URL</label>
          <input
            id={`${ids}-url-input`}
            className="inp mono"
            type="url"
            value={url}
            placeholder="https://example.com/mcp"
            spellCheck={false}
            aria-invalid={Boolean(shown('url'))}
            aria-describedby={describedBy('url')}
            onBlur={() => touch('url')}
            onChange={(event) => setUrl(event.target.value)}
          />
          {fieldError('url')}
        </div>
      )}
      <McpPairsField
        legend={stdio ? 'Environment variables' : 'Headers'}
        label={stdio ? 'Environment variable' : 'Header'}
        addLabel={stdio ? 'Add variable' : 'Add header'}
        namePlaceholder={stdio ? 'API_KEY' : 'Authorization'}
        pairs={pairs}
        onChange={setPairs}
      />
      {!stdio && (
        <fieldset className="mcp-oauth">
          <legend>Sign-in app (optional)</legend>
          <p className="mcp-oauth-hint" id={`${ids}-oauth-hint`}>
            Only for a server that asks you to register an app first, such as Slack. Leave empty and
            Spark registers itself.
          </p>
          <div className="mcp-form-row">
            <div className="field">
              <label htmlFor={`${ids}-client-id`}>Client ID</label>
              <input
                id={`${ids}-client-id`}
                className="inp mono"
                value={clientId}
                spellCheck={false}
                autoComplete="off"
                aria-describedby={`${ids}-oauth-hint`}
                onChange={(event) => setClientId(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${ids}-port-input`}>Callback port</label>
              <input
                id={`${ids}-port-input`}
                className="inp mono"
                inputMode="numeric"
                value={portText}
                placeholder="Any"
                disabled={!clientId.trim()}
                aria-invalid={Boolean(shown('port'))}
                aria-describedby={describedBy('port')}
                onBlur={() => touch('port')}
                onChange={(event) => setPortText(event.target.value)}
              />
              {fieldError('port')}
            </div>
          </div>
          <div className="field">
            <label htmlFor={`${ids}-client-secret`}>Client secret</label>
            <input
              id={`${ids}-client-secret`}
              className="inp mono"
              type="password"
              value={clientSecret}
              placeholder={secretKept ? 'Saved in your keychain' : 'Only if the app has one'}
              autoComplete="off"
              disabled={!clientId.trim()}
              onChange={(event) => setClientSecret(event.target.value)}
            />
          </div>
          {clientId.trim() && port !== null && (
            <p className="mcp-oauth-hint" aria-live="polite">
              Add this redirect address to the app: <code>{mcpCallbackAddress(port)}</code>
            </p>
          )}
        </fieldset>
      )}
      {error && (
        <p className="mcp-error" role="alert">
          {error}
        </p>
      )}
      <div className="mcp-form-foot">
        <button type="button" className="btn ghost sm" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn primary sm" disabled={busy || !valid}>
          {server ? 'Save changes' : 'Add server'}
        </button>
      </div>
    </form>
  );
}
