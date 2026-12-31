import { RowHelp } from '../../settings/RowHelp.tsx';
import './about-me.css';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  ABOUT_ME_TEXT_MAX_LENGTH,
  aboutMeRows,
  aboutMeUsedChars,
  type AboutMeView,
} from '@spark-outpost/contracts';
import { createAboutMeApi } from '../../api/about-me.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { MarkdownInput } from '../../chat/composer/markdown/MarkdownInput.tsx';
import { CheckIcon, WarnIcon } from '../../ui/icons.tsx';
import { useSettingFocus } from '../../settings/setting-focus.ts';
import { ABOUT_ME_LABEL } from './about-me-words.ts';
import { useKeptDraft } from '../use-kept-draft.ts';
import { useAboutMeChange } from './use-about-me.ts';
import { AboutMeSuggested } from '../suggested/AboutMeSuggested.tsx';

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

function sameRows(one: string, other: string): boolean {
  return aboutMeRows(one).join('\n') === aboutMeRows(other).join('\n');
}

interface AboutMeDraft {
  base: string;
  text: string;
}

export function AboutMe({ view }: { view: AboutMeView }) {
  const row = useRef<HTMLElement>(null);
  const control = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const headingId = useId();
  const hintId = useId();
  const errorId = useId();
  const [kept, keep] = useKeptDraft<AboutMeDraft>('about-me');
  const draft = kept?.text ?? view.text;
  const base = kept && draft !== view.text ? kept.base : view.text;
  const [saved, setSaved] = useState(false);
  const aboutMeApi = usePlaceApi(createAboutMeApi);
  const save = useAboutMeChange(aboutMeApi.save, (_, sent: AboutMeDraft) => {
    keep((now) => (!now || now.text === sent.text ? null : { base: sent.text, text: now.text }));
    setSaved(true);
  });
  useSettingFocus(ABOUT_ME_LABEL, row, control);

  const dirty = draft !== view.text;
  const used = aboutMeUsedChars(aboutMeRows(draft));
  const error = save.error?.message ?? null;

  const edit = (text: string) => {
    save.reset();
    setSaved(false);
    keep(() => (text === base ? null : { base, text }));
  };
  const submit = () => {
    if (!dirty || save.isPending) return;
    save.mutate({ text: draft, base });
  };
  const revert = () => {
    save.reset();
    setSaved(false);
    keep(() => null);
    editor.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!savesWith(event)) return;
    event.preventDefault();
    submit();
  };

  return (
    <section ref={row} className="about-me" aria-labelledby={headingId}>
      <div className="settings-heading mem-title">
        <h2 id={headingId}>{ABOUT_ME_LABEL}</h2>
        <RowHelp
          topic={ABOUT_ME_LABEL}
          text={HINT}
          hint={view.lines.length === 0 ? EMPTY : undefined}
        />
      </div>
      <p id={hintId} className="sr-only">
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
      <AboutMeSuggested onDecided={() => editor.current?.focus()} />
      {error && (
        <p id={errorId} className="about-me-error" role="alert">
          {error}
        </p>
      )}
      {dirty && !sameRows(base, view.text) && <Status text={CHANGED} />}
      {used === view.maxChars && <Status text={FULL} />}
      {view.sentChars < view.usedChars && <Status text={NOT_ALL_SENT} />}
    </section>
  );
}
