import './memory.css';
import { useEffect, useId, useRef, useState } from 'react';
import type { AboutMeLine, AboutMeView } from '@spark-outpost/contracts';
import { aboutMeApi } from '../../api/about-me.ts';
import { hostWords } from '../../desktop/host-words.ts';
import { useRemoteClient } from '../../phone/use-remote-client.ts';
import { WarnIcon } from '../../ui/icons.tsx';
import { QueryWait } from '../../ui/loading/QueryWait.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { useSettingFocus } from '../setting-focus.ts';
import { AboutMeLineField } from './AboutMeLineField.tsx';
import { AboutMeRow } from './AboutMeRow.tsx';
import { useAboutMe, useAboutMeChange } from './use-about-me.ts';

export const ABOUT_ME_LABEL = 'About me';

const HINT =
  'Short lines about how you work, in your own words. Every chat, Spark and Ask Spark follows them.';
const FULL = 'About me is full. Remove or merge lines to add more.';
const NOT_ALL_SENT =
  'Some lines are not sent to chats: they don’t fit beside your custom instructions, or look like a secret.';
const EMPTY = 'Nothing yet. Say “remember …” or “I prefer …” in a chat, or add a line here.';
const REMOVED = 'Removed. Spark won’t learn this again from a chat.';

interface OpenChat {
  onOpenChat: (conversationId: string) => void;
}

interface Removed {
  text: string;
  index: number;
}

function Status({ text }: { text: string }) {
  return (
    <p className="about-me-status" role="status">
      <WarnIcon />
      <span>{text}</span>
    </p>
  );
}

function Meter({ view }: { view: AboutMeView }) {
  return (
    <>
      <p className="about-me-meter">
        {view.usedChars.toLocaleString()} of {view.maxChars.toLocaleString()} characters
      </p>
      {view.usedChars >= view.maxChars && <Status text={FULL} />}
      {view.sentChars < view.usedChars && <Status text={NOT_ALL_SENT} />}
    </>
  );
}

function AddLine({ onAction }: { onAction: () => void }) {
  const [text, setText] = useState('');
  const add = useAboutMeChange(aboutMeApi.add);
  const submit = () => {
    const line = text.trim();
    if (line === '' || add.isPending) return;
    onAction();
    add.mutate(line, { onSuccess: () => setText('') });
  };
  return (
    <AboutMeLineField
      label="Add a line to About me"
      value={text}
      onChange={(value) => {
        add.reset();
        setText(value);
      }}
      onSubmit={submit}
      error={add.error?.message ?? null}
      placeholder="I prefer short answers"
    >
      <button
        type="submit"
        className="btn primary sm"
        disabled={text.trim() === '' || add.isPending}
      >
        Add
      </button>
    </AboutMeLineField>
  );
}

interface RemovedNoticeProps {
  error: string | null;
  pending: boolean;
  onUndo: () => void;
}

function RemovedNotice({ error, pending, onUndo }: RemovedNoticeProps) {
  const textId = useId();
  const undo = useRef<HTMLButtonElement>(null);
  useEffect(() => undo.current?.focus(), []);
  return (
    <li className="about-me-line about-me-removed">
      <span id={textId} className="about-me-text">
        {REMOVED}
      </span>
      <div className="about-me-acts">
        <button
          ref={undo}
          type="button"
          className="btn sm"
          aria-describedby={textId}
          disabled={pending}
          onClick={onUndo}
        >
          Undo
        </button>
      </div>
      {error && (
        <p className="about-me-error" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}

function AboutMe({ view, onOpenChat }: { view: AboutMeView } & OpenChat) {
  const row = useRef<HTMLElement>(null);
  const control = useRef<HTMLDivElement>(null);
  const headingId = useId();
  const [removed, setRemoved] = useState<Removed | null>(null);
  const [focusLine, setFocusLine] = useState<string | null>(null);
  const remove = useAboutMeChange((line: AboutMeLine) => aboutMeApi.remove(line.id, true));
  const undo = useAboutMeChange(aboutMeApi.add);
  useSettingFocus(ABOUT_ME_LABEL, row, control);

  const forgetNotice = () => {
    undo.reset();
    setRemoved(null);
    setFocusLine(null);
  };
  const removeLine = (line: AboutMeLine, index: number) => {
    forgetNotice();
    remove.mutate(line, { onSuccess: () => setRemoved({ text: line.text, index }) });
  };
  const undoRemove = (text: string) =>
    undo.mutate(text, {
      onSuccess: (next) => {
        setRemoved(null);
        setFocusLine(next.lines.find((line) => line.text === text)?.id ?? null);
      },
    });

  const rows = view.lines.map((line, index) => (
    <AboutMeRow
      key={line.id}
      line={line}
      focusEdit={line.id === focusLine}
      busy={remove.isPending}
      onAction={forgetNotice}
      onRemove={() => removeLine(line, index)}
      onOpenChat={onOpenChat}
    />
  ));
  if (removed) {
    rows.splice(
      Math.min(removed.index, rows.length),
      0,
      <RemovedNotice
        key="removed"
        error={undo.error?.message ?? null}
        pending={undo.isPending}
        onUndo={() => undoRemove(removed.text)}
      />,
    );
  }

  return (
    <section ref={row} className="about-me" aria-labelledby={headingId}>
      <h4 id={headingId} className="set-part-title about-me-title">
        {ABOUT_ME_LABEL}
      </h4>
      <p className="set-hint about-me-hint">{HINT}</p>
      <Meter view={view} />
      <div ref={control}>
        <AddLine onAction={forgetNotice} />
      </div>
      {remove.error && (
        <p className="about-me-error" role="alert">
          {remove.error.message}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="about-me-empty">{EMPTY}</p>
      ) : (
        <ul className="about-me-list" aria-label={ABOUT_ME_LABEL}>
          {rows}
        </ul>
      )}
    </section>
  );
}

function MemoryOnThisComputer({ onOpenChat }: OpenChat) {
  const view = useAboutMe();
  return (
    <>
      <QueryWait query={view} what="About me">
        <Skeleton label="Loading About me" rows={3} />
      </QueryWait>
      {view.data && <AboutMe view={view.data} onOpenChat={onOpenChat} />}
    </>
  );
}

export function MemorySection({ onOpenChat }: OpenChat) {
  const { remote, session } = useRemoteClient();
  if (!session) return null;
  if (remote) return <p className="set-hint">Memory is on your {hostWords().computer}.</p>;
  return <MemoryOnThisComputer onOpenChat={onOpenChat} />;
}
