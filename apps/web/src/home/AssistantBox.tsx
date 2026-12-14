import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  assistantSpeaker,
  type AssistantActs,
  type AssistantIdentity,
  type TeammateView,
} from '@spark-outpost/contracts';
import { useAsk } from '../ask/use-ask.ts';
import { openWorkflowRun } from '../crew-flows/run-route.ts';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import { ArrowUpIcon } from '../ui/icons.tsx';
import { SecretWarning } from '../ui/SecretWarning.tsx';
import { useSecretGuard } from '../ui/use-secret-guard.ts';
import { MemoryCommandNote } from '../memory/MemoryCommandNote.tsx';
import { useMemoryCommand } from '../memory/use-memory-command.ts';
import { MicButton } from '../voice/MicButton.tsx';
import { useVoicePressTarget } from '../voice/press-target.ts';
import { useDictationDraft } from '../voice/use-dictation-draft.ts';
import { AssistantTalk } from './AssistantTalk.tsx';
import { ConfirmHandoff } from './ConfirmHandoff.tsx';
import { boxIntent, unknownSparkLine, type HandoffCamp } from './handoff-model.ts';
import { homeSession, rememberHomeDraft } from './home-session.ts';
import { useHomeHandoff } from './use-home-handoff.ts';

interface AssistantBoxProps {
  identity: AssistantIdentity;
  acts: AssistantActs;
  sparks: readonly TeammateView[];
  camps: readonly HandoffCamp[];
  targets: ReactNode;
  onOpenId: (conversationId: string) => void;
}

const STRIP = '.hstrip';

function useKeptFocus(input: React.RefObject<HTMLTextAreaElement | null>) {
  useLayoutEffect(() => {
    const session = homeSession();
    const field = input.current;
    if (!session.focused || !field) return;
    field.focus({ preventScroll: true });
    const caret = session.caret ?? field.value.length;
    field.setSelectionRange(caret, caret);
  }, [input]);
  useLayoutEffect(() => {
    const field = input.current;
    return () => {
      if (field) homeSession().caret = field.selectionStart;
    };
  }, [input]);
}

export function AssistantBox(props: AssistantBoxProps) {
  const { identity, sparks } = props;
  const speaker = assistantSpeaker(identity);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(() => homeSession().draft);
  const [problem, setProblem] = useState<string | null>(null);
  const [dictated, setDictated] = useState(false);
  const ask = useAsk();
  const secrets = useSecretGuard(text);
  const change = (next: string) => {
    setText(next);
    rememberHomeDraft(next);
    setProblem(null);
  };
  const handoff = useHomeHandoff(props.acts, (submitted) => {
    if (homeSession().draft === submitted) change('');
  });
  const memory = useMemoryCommand({
    conversationId: null,
    draft: text,
    onSaved: (submitted) => {
      if (homeSession().draft === submitted) change('');
    },
  });
  useKeptFocus(inputRef);
  const voice = useDictationDraft(text, change, 'home-ask', () => {
    setDictated(true);
    inputRef.current?.focus({ preventScroll: true });
  });
  useVoicePressTarget(voice.dictation.toggle, voice.dictation.available, inputRef);

  const submit = (plain = false) => {
    if (voice.dictation.active || handoff.busy) return;
    if (!plain && memory.take(text, false)) return;
    const intent = boxIntent(text, sparks);
    if (intent.kind === 'unknown') return setProblem(unknownSparkLine(intent.name, sparks));
    if (intent.kind === 'no-request') {
      return setProblem(`Say what ${intent.spark.name} should do, after its name.`);
    }
    if (secrets.blocks(text)) return;
    if (intent.kind === 'handoff') {
      handoff.start({ spark: intent.spark, request: intent.request, text, spoken: dictated });
      return setDictated(false);
    }
    if (!intent.question) return;
    change('');
    handoff.clearHanded();
    ask.send(intent.question, dictated);
    setDictated(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  const mention = (name: string) => {
    change(`@${name} ${text.replace(/^@\S+\s*/, '')}`);
    inputRef.current?.focus({ preventScroll: true });
  };

  const error = problem ?? ask.error?.message ?? (handoff.pending ? null : handoff.failure);
  return (
    <section className="hbox" aria-label={`Message ${speaker}`}>
      <div className="hbox-field">
        <SecretWarning
          guard={secrets}
          input={inputRef}
          onText={change}
          onSendAnyway={() => submit()}
        />
        <label className="sr-only" htmlFor="home-ask-text">
          {identity.name ? `Ask ${identity.name}` : speaker}
        </label>
        <textarea
          id="home-ask-text"
          ref={inputRef}
          rows={2}
          placeholder={`${identity.name ? `Ask ${identity.name}` : speaker} anything, or @ a Spark…`}
          value={voice.value}
          onChange={(event) => voice.change(event.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => {
            homeSession().focused = true;
          }}
          onBlur={(event) => {
            homeSession().caret = event.currentTarget.selectionStart;
            const next = event.relatedTarget as Element | null;
            homeSession().focused = next?.closest(STRIP) !== null && next !== null;
          }}
        />
        <div className="hbox-bar">
          <div className="hbox-tools">
            {props.targets}
            {sparks.length > 0 && (
              <ChoicePicker
                label="Hand a job to a Spark"
                placeholder="@ Spark"
                showNote={false}
                choices={sparks.map((spark) => ({ id: spark.name, label: spark.name }))}
                value=""
                onChange={mention}
              />
            )}
          </div>
          <MicButton dictation={voice.dictation} />
          <button
            type="button"
            className="btn primary sm hbox-send"
            aria-label="Send"
            disabled={!text.trim() || handoff.busy || memory.busy}
            onClick={() => submit()}
          >
            <ArrowUpIcon />
          </button>
        </div>
      </div>
      {error && (
        <p className="hbox-err" role="alert">
          {error}
        </p>
      )}
      <p className="hbox-note" role="status" aria-live="polite">
        {memory.hint}
        {!memory.hint && handoff.handed && (
          <>
            Handed a read-only job to {handoff.handed.sparkName}
            {' · '}
            <button
              type="button"
              className="hlink"
              onClick={() => openWorkflowRun(handoff.handed!.workflowRunId)}
            >
              Open run
            </button>
          </>
        )}
      </p>
      <MemoryCommandNote memory={memory} onSendAsMessage={() => submit(true)} />
      <AssistantTalk
        speaker={speaker}
        pages={ask.pages}
        asks={ask.asks}
        onOpenConversation={props.onOpenId}
      />
      {handoff.pending && (
        <ConfirmHandoff
          draft={handoff.pending}
          from={speaker}
          camps={props.camps}
          campId={handoff.campId}
          busy={handoff.busy}
          failure={handoff.failure}
          onCamp={handoff.setCampId}
          onConfirm={handoff.confirm}
          onClose={handoff.cancel}
        />
      )}
    </section>
  );
}
