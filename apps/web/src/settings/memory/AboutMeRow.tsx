import { useEffect, useRef, useState } from 'react';
import { UNTITLED_CONVERSATION, type AboutMeLine } from '@spark-outpost/contracts';
import { aboutMeApi } from '../../api/about-me.ts';
import { InlineMarkdown } from '../../chat/markdown/InlineMarkdown.tsx';
import { AboutMeLineField } from './AboutMeLineField.tsx';
import { useAboutMeChange } from './use-about-me.ts';

interface AboutMeRowProps {
  line: AboutMeLine;
  focusEdit: boolean;
  busy: boolean;
  onAction: () => void;
  onRemove: () => void;
  onOpenChat: (conversationId: string) => void;
}

function Source({ line, onOpenChat }: Pick<AboutMeRowProps, 'line' | 'onOpenChat'>) {
  const { conversationId } = line;
  if (line.source === 'you') return <span className="about-me-source">You wrote this</span>;
  if (!conversationId) return <span className="about-me-source">From a chat</span>;
  return (
    <button
      type="button"
      className="btn ghost xs about-me-source"
      onClick={() => onOpenChat(conversationId)}
    >
      <span>From the chat “{line.conversationTitle ?? UNTITLED_CONVERSATION}”</span>
    </button>
  );
}

export function AboutMeRow({
  line,
  focusEdit,
  busy,
  onAction,
  onRemove,
  onOpenChat,
}: AboutMeRowProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const wasEditing = useRef(false);
  const edit = useAboutMeChange((text: string) => aboutMeApi.edit(line.id, text));
  const editing = draft !== null;

  useEffect(() => {
    if (editing) field.current?.focus();
    else if (wasEditing.current || focusEdit) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing, focusEdit]);

  const stopEditing = () => {
    edit.reset();
    setDraft(null);
  };
  const save = () => {
    const text = (draft ?? '').trim();
    if (text === '' || edit.isPending) return;
    if (text === line.text) {
      stopEditing();
      return;
    }
    edit.mutate(text, { onSuccess: () => setDraft(null) });
  };

  if (editing) {
    return (
      <li className="about-me-line">
        <AboutMeLineField
          label={`Edit “${line.text}”`}
          value={draft}
          onChange={(value) => {
            edit.reset();
            setDraft(value);
          }}
          onSubmit={save}
          onEscape={stopEditing}
          error={edit.error?.message ?? null}
          inputRef={field}
        >
          <button
            type="submit"
            className="btn primary sm"
            disabled={draft.trim() === '' || edit.isPending}
          >
            Save
          </button>
          <button type="button" className="btn sm" onClick={stopEditing}>
            Cancel
          </button>
        </AboutMeLineField>
      </li>
    );
  }
  return (
    <li className="about-me-line">
      <div className="about-me-text">
        <InlineMarkdown text={line.text} />
        <Source line={line} onOpenChat={onOpenChat} />
      </div>
      <div className="about-me-acts">
        <button
          ref={editButton}
          type="button"
          className="btn sm"
          aria-label={`Edit “${line.text}”`}
          disabled={busy}
          onClick={() => {
            onAction();
            setDraft(line.text);
          }}
        >
          Edit
        </button>
        <button
          type="button"
          className="btn sm"
          aria-label={`Remove “${line.text}”`}
          disabled={busy}
          onClick={onRemove}
        >
          Remove
        </button>
      </div>
    </li>
  );
}
