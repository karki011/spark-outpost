import { RowHelp } from '../RowHelp.tsx';
import './memory.css';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  ABOUT_ME_TEXT_MAX_LENGTH,
  aboutMeRows,
  aboutMeUsedChars,
  type AboutMeView,
} from '@spark-outpost/contracts';
import { aboutMeApi } from '../../api/about-me.ts';
import { MarkdownInput } from '../../chat/composer/markdown/MarkdownInput.tsx';
import { onWindows } from '../../desktop/desktop-bridge.ts';
import { hostWords } from '../../desktop/host-words.ts';
import { useRemoteClient } from '../../phone/use-remote-client.ts';
import { CheckIcon, WarnIcon } from '../../ui/icons.tsx';
import { QueryWait } from '../../ui/loading/QueryWait.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { useSettingFocus } from '../setting-focus.ts';
import { CampLessons } from './camp/CampLessons.tsx';
import { HistoryPreview } from './history/HistoryPreview.tsx';
import { MemoryLearning } from './learning/MemoryLearning.tsx';
import { MemorySuggestions } from './suggestions/MemorySuggestions.tsx';
import { useAboutMe, useAboutMeChange } from './use-about-me.ts';

export const ABOUT_ME_LABEL = 'About me';

const HINT =
  'Short lines about how you work, in your own words. Every chat, Spark and Ask Spark follows them.';
const FULL = 'About me is full. Remove or merge lines to add more.';
const OVER = 'Shorten or remove rows.';
const NOT_ALL_SENT =
  'Some lines are not sent to chats: they don’t fit beside your custom instructions, or look like a secret.';
const EMPTY = 'Say “remember …” or “I prefer …” in a chat, or type a line here.';
const CHANGED =
  'Spark learned a line while you were editing. Save keeps it and your changes; Revert shows it now.';
const PLACEHOLDER = 'I prefer short answers';
const MIN_ROWS = 8;

function Status({ text }: { text: string }) {
  return (
    <p className="about-me-status" role="status">
      <WarnIcon />
      <span>{text}</span>
    </p>
  );
}

function Meter({ used, max }: { used: number; max: number }) {
  const count = `${used.toLocaleString()} of ${max.toLocaleString()} characters`;
  if (used > max) return <Status text={`${count}. ${OVER}`} />;
  return <p className="about-me-meter">{count}</p>;
}

function savesWith(event: KeyboardEvent): boolean {
  const modifier = event.metaKey || event.ctrlKey;
  return modifier && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's';
}

function AboutMe({ view }: { view: AboutMeView }) {
  const row = useRef<HTMLElement>(null);
  const control = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const headingId = useId();
  const hintId = useId();
  const errorId = useId();
  const [base, setBase] = useState(view.text);
  const [draft, setDraft] = useState(view.text);
  const [saved, setSaved] = useState(false);
  const save = useAboutMeChange(aboutMeApi.save);
  useSettingFocus(ABOUT_ME_LABEL, row, control);

  if (base !== view.text && draft === base) {
    setBase(view.text);
    setDraft(view.text);
  }
  const dirty = draft !== view.text;
  const used = aboutMeUsedChars(aboutMeRows(draft));
  const error = save.error?.message ?? null;

  const edit = (text: string) => {
    save.reset();
    setSaved(false);
    setDraft(text);
  };
  const submit = () => {
    if (!dirty || save.isPending) return;
    const sent = draft;
    save.mutate(
      { text: sent, base },
      {
        onSuccess: (next) => {
          setBase(next.text);
          setDraft((now) => (now === sent ? next.text : now));
          setSaved(true);
        },
      },
    );
  };
  const revert = () => {
    save.reset();
    setSaved(false);
    setBase(view.text);
    setDraft(view.text);
    editor.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!savesWith(event)) return;
    event.preventDefault();
    submit();
  };

  return (
    <section ref={row} className="about-me" aria-labelledby={headingId}>
      <div className="settings-heading set-part-title about-me-title">
        <h4 id={headingId}>{ABOUT_ME_LABEL}</h4>
        <RowHelp
          topic={ABOUT_ME_LABEL}
          text={HINT}
          hint={view.lines.length === 0 ? EMPTY : undefined}
        />
      </div>
      <p hidden id={hintId} className="set-hint about-me-hint">
        {HINT}
      </p>
      <div ref={control} className="about-me-editor">
        <MarkdownInput
          ref={editor}
          formatting={false}
          value={draft}
          className="about-me-input"
          rows={MIN_ROWS}
          maxLength={ABOUT_ME_TEXT_MAX_LENGTH}
          spellCheck
          placeholder={PLACEHOLDER}
          aria-label={ABOUT_ME_LABEL}
          aria-describedby={error ? `${hintId} ${errorId}` : hintId}
          aria-invalid={error ? true : undefined}
          onChange={(event) => edit(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className="about-me-foot">
        <Meter used={used} max={view.maxChars} />
        {saved && !dirty && (
          <p className="about-me-saved" role="status">
            <CheckIcon />
            <span>Saved</span>
          </p>
        )}
        <div className="about-me-acts">
          {dirty && (
            <button type="button" className="btn sm" onClick={revert}>
              Revert
            </button>
          )}
          <button
            type="button"
            className="btn primary sm"
            disabled={!dirty || save.isPending}
            onClick={submit}
          >
            Save
          </button>
        </div>
      </div>
      {error && (
        <p id={errorId} className="about-me-error" role="alert">
          {error}
        </p>
      )}
      {dirty && base !== view.text && <Status text={CHANGED} />}
      {used === view.maxChars && <Status text={FULL} />}
      {view.sentChars < view.usedChars && <Status text={NOT_ALL_SENT} />}
    </section>
  );
}

function MemoryOnThisComputer({ onOpenChat }: MemorySectionProps) {
  const view = useAboutMe();
  return (
    <>
      <QueryWait query={view} what="About me">
        <Skeleton label="Loading About me" rows={3} />
      </QueryWait>
      {view.data && <AboutMe view={view.data} />}
      <HistoryPreview onOpenChat={onOpenChat} />
      <MemorySuggestions onOpenChat={onOpenChat} />
      <MemoryLearning onOpenChat={onOpenChat} />
      {!onWindows() && <CampLessons />}
    </>
  );
}

interface MemorySectionProps {
  onOpenChat: (conversationId: string) => void;
}

export function MemorySection({ onOpenChat }: MemorySectionProps) {
  const { remote, session } = useRemoteClient();
  if (!session) return null;
  if (remote) return <p className="set-hint">Memory is on your {hostWords().computer}.</p>;
  return <MemoryOnThisComputer onOpenChat={onOpenChat} />;
}
