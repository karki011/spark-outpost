import './about-me-note.css';
import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AboutMeActivity, AboutMeNote as StoredNote } from '@spark-outpost/contracts';
import { aboutMeKey, createAboutMeApi } from '../../api/about-me.ts';
import { usePaneRemote } from '../../phone/use-pane-remote.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { useAboutMe, useAboutMeChange } from '../../memory/about-me/use-about-me.ts';
import { openMemoryPage } from '../../memory/memory-route.ts';
import { BookIcon, WarnIcon } from '../../ui/icons.tsx';
import { InlineMarkdown } from '../markdown/InlineMarkdown.tsx';

const FULL = 'About me is full, so this wasn’t saved.';

function FullNote({ canAct }: { canAct: boolean }) {
  return (
    <p className="ai-note about-me-note" role="status">
      <WarnIcon />
      <span>{FULL}</span>
      {canAct && (
        <button type="button" className="btn line xs" onClick={openMemoryPage}>
          Open Memory
        </button>
      )}
    </p>
  );
}

interface RememberedNoteProps {
  lineId: string;
  text: string;
  canAct: boolean;
}

function RememberedNote({ lineId, text, canAct }: RememberedNoteProps) {
  const note = useRef<HTMLParagraphElement>(null);
  const view = useAboutMe(canAct);
  const aboutMeApi = usePlaceApi(createAboutMeApi);
  const undo = useAboutMeChange((id: string) => aboutMeApi.remove(id, false));
  const queryClient = useQueryClient();
  useEffect(() => {
    if (canAct) void queryClient.invalidateQueries({ queryKey: aboutMeKey });
  }, [canAct, lineId, queryClient]);
  const listed = view.data?.lines.some((line) => line.id === lineId) ?? false;
  const kept = !view.data || listed || view.isFetching;
  if (!kept) {
    return (
      <p ref={note} className="ai-note about-me-note" role="status" tabIndex={-1}>
        <BookIcon />
        <span>Not remembered</span>
      </p>
    );
  }
  return (
    <p ref={note} className="ai-note about-me-note" role="status" tabIndex={-1}>
      <BookIcon />
      <b>Remembered</b>
      <InlineMarkdown text={text} />
      {canAct && (
        <button
          type="button"
          className="btn line xs"
          aria-label={`Undo remembering “${text}”`}
          disabled={undo.isPending}
          onClick={() => undo.mutate(lineId, { onSuccess: () => note.current?.focus() })}
        >
          Undo
        </button>
      )}
      {undo.error && (
        <span className="about-me-note-error" role="alert">
          {undo.error.message}
        </span>
      )}
    </p>
  );
}

export function storedAboutMeNote(
  stored: readonly StoredNote[] | undefined,
  runIds: readonly (string | undefined)[],
): AboutMeActivity | null {
  return stored?.find((entry) => runIds.includes(entry.runId))?.note ?? null;
}

export function AboutMeNote({ note }: { note: AboutMeActivity | null }) {
  const { remote, session } = usePaneRemote();
  if (!note) return null;
  const canAct = session !== undefined && !remote;
  if ('full' in note) return <FullNote canAct={canAct} />;
  return <RememberedNote lineId={note.lineId} text={note.text} canAct={canAct} />;
}
