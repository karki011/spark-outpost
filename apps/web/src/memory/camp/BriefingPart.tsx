import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import type {
  CampMemoryLine,
  CampSection,
  MemoryCommandResult,
  SuggestedLine,
} from '@spark-outpost/contracts';
import { anchorFor } from '../../conversations/menu-anchor.ts';
import { MenuItem, MenuShell, type MenuAnchor } from '../../conversations/MenuShell.tsx';
import { PenIcon, TrashIcon, WarnIcon } from '../../ui/icons.tsx';
import { useKeptDraft } from '../use-kept-draft.ts';
import { partText } from './briefing-words.ts';
import { CodeText } from './CodeText.tsx';
import { LineEditor, draftOf, lineDraftKey, type LineDraft } from './LineEditor.tsx';
import { LineNote } from './LineNote.tsx';
import { SuggestedSentence } from '../suggested/SuggestedSentence.tsx';

export const sentenceId = (lineId: string) => `camp-line-${lineId}`;

function focusSentence(lineId: string): void {
  document.getElementById(sentenceId(lineId))?.focus();
}

interface SentenceProps {
  campId: string;
  line: CampMemoryLine;
  text: string;
  maxLength: number;
  selected: boolean;
  removing: boolean;
  onSelect: (selected: boolean) => void;
  onRemove: () => void;
}

function Sentence(props: SentenceProps) {
  const { campId, line, text, maxLength, selected, removing, onSelect, onRemove } = props;
  const [draft, keepDraft] = useKeptDraft<LineDraft>(lineDraftKey(line.id));
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const [top, setTop] = useState(0);
  const sentence = useRef<HTMLSpanElement>(null);
  const noteId = `${sentenceId(line.id)}-note`;
  const unsent = line.held || line.paused;

  useLayoutEffect(() => {
    if (selected) setTop(sentence.current?.offsetTop ?? 0);
  }, [selected, text]);

  const edit = () => {
    onSelect(false);
    keepDraft((now) => now ?? draftOf(line));
  };
  const close = () => {
    keepDraft(() => null);
    requestAnimationFrame(() => focusSentence(line.id));
  };
  if (draft) {
    return (
      <LineEditor
        campId={campId}
        lineId={line.id}
        maxLength={maxLength}
        onSaved={() => requestAnimationFrame(() => focusSentence(line.id))}
        onCancel={close}
      />
    );
  }
  const openMenu = (event: MouseEvent<HTMLSpanElement>) => {
    event.preventDefault();
    const point = event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : null;
    setMenu(anchorFor(event.currentTarget, point));
  };
  return (
    <>
      <span
        ref={sentence}
        id={sentenceId(line.id)}
        className="cb-sentence"
        role="button"
        tabIndex={0}
        aria-expanded={selected}
        aria-controls={selected ? noteId : undefined}
        data-unsent={unsent || undefined}
        onClick={() => onSelect(!selected)}
        onContextMenu={openMenu}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && selected) onSelect(false);
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          onSelect(!selected);
        }}
      >
        <CodeText text={text} />
        {unsent && (
          <span className="cb-flag">
            <WarnIcon /> {line.held ? 'Not sent' : 'Paused'}
          </span>
        )}
      </span>{' '}
      {selected && (
        <LineNote
          id={noteId}
          line={line}
          top={top}
          removing={removing}
          onEdit={edit}
          onRemove={onRemove}
          onClose={() => {
            onSelect(false);
            sentence.current?.focus();
          }}
        />
      )}
      {menu && (
        <MenuShell
          anchor={menu}
          label="Options for this sentence"
          page="main"
          onClose={() => setMenu(null)}
        >
          <MenuItem
            icon={<PenIcon />}
            label="Edit"
            onSelect={() => {
              setMenu(null);
              edit();
            }}
          />
          <MenuItem
            icon={<TrashIcon />}
            label="Remove"
            danger
            disabled={removing}
            onSelect={() => {
              setMenu(null);
              onRemove();
            }}
          />
        </MenuShell>
      )}
    </>
  );
}

interface BriefingPartProps {
  campId: string;
  section: CampSection;
  lines: readonly CampMemoryLine[];
  suggested: readonly SuggestedLine[];
  onKept: (result: MemoryCommandResult) => void;
  onDismissed: (lineId: string) => void;
  onGone: (lineId: string, words: string) => void;
  maxLength: number;
  selected: string | null;
  removing: boolean;
  onSelect: (lineId: string | null) => void;
  onRemove: (lineId: string) => void;
}

export function BriefingPart(props: BriefingPartProps) {
  const { campId, section, lines, suggested, maxLength, selected, removing } = props;
  const { onSelect, onRemove, onKept, onDismissed, onGone } = props;
  const { opening, sentences } = partText(section, [...lines, ...suggested]);
  return (
    <div className="cb-part">
      <b>{opening}</b>{' '}
      {lines.map((line, index) => (
        <Sentence
          key={line.id}
          campId={campId}
          line={line}
          text={sentences[index]?.text ?? line.text}
          maxLength={maxLength}
          selected={selected === line.id}
          removing={removing}
          onSelect={(on) => onSelect(on ? line.id : null)}
          onRemove={() => onRemove(line.id)}
        />
      ))}
      {suggested.map((line, index) => (
        <SuggestedSentence
          key={line.id}
          campId={campId}
          line={line}
          text={sentences[lines.length + index]?.text ?? line.text}
          selected={selected === line.id}
          onSelect={(on) => onSelect(on ? line.id : null)}
          onKept={onKept}
          onDismissed={() => onDismissed(line.id)}
          onGone={(words) => onGone(line.id, words)}
        />
      ))}
    </div>
  );
}
