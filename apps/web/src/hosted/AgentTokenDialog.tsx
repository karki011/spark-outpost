import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  AGENT_TOKEN_DAYS,
  AGENT_TOKEN_NAME_MAX,
  type AgentScope,
  type CreateAgentTokenRequest,
} from '@spark-outpost/contracts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { ModalFrame } from '../ui/ModalFrame.tsx';
import { copyButtonText, useCopyFeedback } from '../ui/use-copy-feedback.ts';
import { createAgentTokensApi } from './agent-tokens-api.ts';

export interface AgentRepository {
  id: string;
  name: string;
}

type Days = (typeof AGENT_TOKEN_DAYS)[number];

export const SCOPE_WORDS: Record<AgentScope, string> = {
  'run:create': 'Start runs',
  'run:read': 'Read runs',
  'run:followup': 'Follow up and stop',
};

const SCOPES = Object.keys(SCOPE_WORDS) as AgentScope[];

interface Created {
  name: string;
  secret: string;
  signingKey: string;
}

interface AgentTokenDialogProps {
  repositories: readonly AgentRepository[] | null;
  repositoriesFailure: string | null;
  onCreated: () => void;
  onClose: () => void;
}

export function AgentTokenDialog({
  repositories,
  repositoriesFailure,
  onCreated,
  onClose,
}: AgentTokenDialogProps) {
  const [created, setCreated] = useState<Created | null>(null);
  if (created) return <AgentTokenSecret created={created} onDone={onClose} />;
  return (
    <AgentTokenForm
      repositories={repositories}
      repositoriesFailure={repositoriesFailure}
      onCreated={(next) => {
        setCreated(next);
        onCreated();
      }}
      onClose={onClose}
    />
  );
}

function toggled<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((each) => each !== item) : [...list, item];
}

function AgentTokenForm({
  repositories,
  repositoriesFailure,
  onCreated,
  onClose,
}: Omit<AgentTokenDialogProps, 'onCreated'> & { onCreated: (created: Created) => void }) {
  const titleId = useId();
  const textId = useId();
  const formId = useId();
  const prNoteId = useId();
  const agentTokensApi = usePlaceApi(createAgentTokensApi);
  const mounted = useRef(true);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[] | null>(null);
  const [scopes, setScopes] = useState<AgentScope[]>(SCOPES);
  const [pullRequests, setPullRequests] = useState(false);
  const [days, setDays] = useState<Days>(30);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const only = repositories?.length === 1 ? [repositories[0]!.id] : [];
  const chosen = picked ?? only;
  const canStart = scopes.includes('run:create');
  const ready = name.trim() !== '' && chosen.length > 0 && scopes.length > 0;

  const toggleScope = (scope: AgentScope) => {
    const next = SCOPES.filter((each) => (each === scope) !== scopes.includes(each));
    setScopes(next);
    if (!next.includes('run:create')) setPullRequests(false);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready || saving) return;
    const body: CreateAgentTokenRequest = {
      name: name.trim(),
      repositories: chosen,
      scopes,
      pullRequests: canStart && pullRequests,
      days,
    };
    setSaving(true);
    setFailure(null);
    agentTokensApi.create(body).then(
      (response) => {
        if (!mounted.current) return;
        onCreated({
          name: response.token.name,
          secret: response.secret,
          signingKey: response.signingKey,
        });
      },
      (error: unknown) => {
        if (!mounted.current) return;
        setSaving(false);
        setFailure(
          `Could not create the token: ${error instanceof Error ? error.message : String(error)}`,
        );
      },
    );
  };

  return (
    <ModalFrame
      className="hp-dialog at-dialog"
      labelledBy={titleId}
      describedBy={textId}
      busy={saving}
      failure={failure}
      footClassName="hp-dialog-foot"
      foot={
        <>
          <button type="button" className="btn line sm" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            className="btn primary sm"
            disabled={!ready || saving}
          >
            {saving ? 'Creating…' : 'Create token'}
          </button>
        </>
      }
      onClose={onClose}
    >
      <h3 id={titleId}>Create an agent token</h3>
      <p id={textId}>
        The agent can work only on the repositories you pick, and only in the ways you allow.
      </p>
      <form id={formId} className="hp-dialog-form at-form" onSubmit={submit}>
        <label className="field">
          <span>Name</span>
          <input
            className="inp"
            autoComplete="off"
            maxLength={AGENT_TOKEN_NAME_MAX}
            data-autofocus
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <fieldset className="at-group">
          <legend>Repositories</legend>
          {repositoriesFailure ? (
            <p className="at-note">{repositoriesFailure}</p>
          ) : repositories === null ? (
            <Skeleton label="Loading repositories" shape="lines" rows={2} />
          ) : repositories.length === 0 ? (
            <p className="at-note">This Spark lists no repositories yet.</p>
          ) : (
            repositories.map((repository) => (
              <label key={repository.id} className="at-check">
                <input
                  type="checkbox"
                  checked={chosen.includes(repository.id)}
                  onChange={() => setPicked(toggled(chosen, repository.id))}
                />
                <span>{repository.name}</span>
              </label>
            ))
          )}
        </fieldset>
        <fieldset className="at-group">
          <legend>What it may do</legend>
          {SCOPES.map((scope) => (
            <label key={scope} className="at-check">
              <input
                type="checkbox"
                checked={scopes.includes(scope)}
                onChange={() => toggleScope(scope)}
              />
              <span>{SCOPE_WORDS[scope]}</span>
            </label>
          ))}
          <label className="at-check">
            <input
              type="checkbox"
              checked={canStart && pullRequests}
              disabled={!canStart}
              aria-describedby={canStart ? undefined : prNoteId}
              onChange={() => setPullRequests(!pullRequests)}
            />
            <span>May open pull requests</span>
          </label>
          {!canStart && (
            <p id={prNoteId} className="at-note">
              Needs Start runs.
            </p>
          )}
        </fieldset>
        <fieldset className="at-group at-days">
          <legend>Expires in</legend>
          {AGENT_TOKEN_DAYS.map((each) => (
            <label key={each} className="at-check">
              <input
                type="radio"
                name={`${formId}-days`}
                checked={days === each}
                onChange={() => setDays(each)}
              />
              <span>{each} days</span>
            </label>
          ))}
        </fieldset>
      </form>
    </ModalFrame>
  );
}

function SecretField({ label, value, first }: { label: string; value: string; first: boolean }) {
  const { state, copy } = useCopyFeedback();
  return (
    <div className="at-secret">
      <label className="field">
        <span>{label}</span>
        <input
          className="inp"
          readOnly
          spellCheck={false}
          autoComplete="off"
          value={value}
          data-autofocus={first ? true : undefined}
          onFocus={(event) => event.currentTarget.select()}
        />
      </label>
      <button
        type="button"
        className="btn line sm"
        aria-label={`Copy ${label.toLowerCase()}`}
        onClick={() => copy(value)}
      >
        Copy
      </button>
      <span className="at-copied" role="status">
        {state === 'idle' ? '' : copyButtonText(state)}
      </span>
    </div>
  );
}

function AgentTokenSecret({ created, onDone }: { created: Created; onDone: () => void }) {
  const titleId = useId();
  const textId = useId();
  return (
    <ModalFrame
      className="hp-dialog at-dialog"
      labelledBy={titleId}
      describedBy={textId}
      footClassName="hp-dialog-foot"
      foot={
        <button type="button" className="btn primary sm" onClick={onDone}>
          Done
        </button>
      }
      dismissible={false}
      onClose={onDone}
    >
      <h3 id={titleId}>{created.name} is ready</h3>
      <p id={textId}>Copy it now. Spark won’t show it again.</p>
      <SecretField label="Token" value={created.secret} first />
      <SecretField label="Signing key" value={created.signingKey} first={false} />
      <p className="at-note">
        Callbacks carry <code>X-Spark-Signature: t=&lt;unix seconds&gt;,v1=&lt;hex&gt;</code>, an
        HMAC-SHA256 of <code>&lt;t&gt;.&lt;body&gt;</code> with this signing key.
      </p>
    </ModalFrame>
  );
}
