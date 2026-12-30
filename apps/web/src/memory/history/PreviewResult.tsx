import { useId } from 'react';
import type { MemoryPreview, MemoryPreviewCandidate } from '@spark-outpost/contracts';
import { createMemoryHistoryApi } from '../../api/memory-history.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { countLabel } from '../../ui/count-label.ts';
import { CheckIcon, WarnIcon } from '../../ui/icons.tsx';
import {
  ALREADY_SAVED,
  NOTHING_SAVED,
  NO_CANDIDATES,
  droppedLine,
  examplesTitle,
  exclusionWords,
  progressLine,
  spentLine,
  targetName,
  unreadableLine,
} from './history-words.ts';
import { useHistoryChange } from './use-memory-history.ts';

interface CandidateProps {
  candidate: MemoryPreviewCandidate;
  onOpenChat: (conversationId: string) => void;
}

function Candidate({ candidate, onOpenChat }: CandidateProps) {
  const id = useId();
  return (
    <li className="mh-candidate" aria-labelledby={id}>
      <div className="mh-candidate-head">
        <span className="mh-chip">{targetName(candidate.target)}</span>
        {candidate.alreadySaved && (
          <span className="mh-saved">
            <CheckIcon />
            {ALREADY_SAVED}
          </span>
        )}
      </div>
      <p id={id} className="mh-candidate-text">
        {candidate.text}
      </p>
      <ul className="mh-evidence" aria-label="What you typed">
        {candidate.evidence.map((evidence) => (
          <li key={evidence.messageId}>
            <blockquote>{evidence.quote}</blockquote>
            <button
              type="button"
              className="btn xs line"
              aria-label={`Open chat: ${evidence.title || 'Untitled chat'}`}
              onClick={() => onOpenChat(evidence.conversationId)}
            >
              {evidence.title || 'Untitled chat'}
            </button>
          </li>
        ))}
      </ul>
    </li>
  );
}

function Examples({ preview, onOpenChat }: Props) {
  const id = useId();
  const dropped = droppedLine(preview);
  const settled = preview.status === 'finished';
  return (
    <section className="mh-examples" aria-labelledby={id}>
      <h3 id={id} className="mh-sub">
        {examplesTitle(preview)}
      </h3>
      <p className="mh-note">
        <CheckIcon />
        <span>{NOTHING_SAVED}</span>
      </p>
      {preview.candidates.length === 0 && settled && <p className="mh-line">{NO_CANDIDATES}</p>}
      <ul className="mh-candidates">
        {preview.candidates.map((candidate) => (
          <Candidate key={candidate.id} candidate={candidate} onOpenChat={onOpenChat} />
        ))}
      </ul>
      {dropped && <p className="mh-line mh-muted">{dropped}</p>}
    </section>
  );
}

function Coverage({ preview }: { preview: MemoryPreview }) {
  const id = useId();
  const { exclusions } = preview.coverage;
  if (exclusions.length === 0) return null;
  return (
    <details className="mh-coverage">
      <summary id={id}>Left out of this preview</summary>
      <ul aria-labelledby={id}>
        {exclusions.map((row) => (
          <li key={row.reason}>
            <span>{exclusionWords(row.reason)}</span>
            <span className="mh-num">{countLabel(row.chats, 'chat')}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

interface Props {
  preview: MemoryPreview;
  onOpenChat: (conversationId: string) => void;
}

export function PreviewResult({ preview, onOpenChat, canRead }: Props & { canRead: boolean }) {
  const memoryHistoryApi = usePlaceApi(createMemoryHistoryApi);
  const stop = useHistoryChange(memoryHistoryApi.stop);
  const resume = useHistoryChange(memoryHistoryApi.resume);
  const clear = useHistoryChange(memoryHistoryApi.clear);
  const busy = stop.isPending || resume.isPending || clear.isPending;
  const failure = stop.error ?? resume.error ?? clear.error;
  const { chats, read, unreadable } = preview.coverage;
  const unread = unreadableLine(preview);
  const spent = spentLine(preview);
  return (
    <div className="mh-result">
      <p className="mh-line" role="status">
        {progressLine(preview)}
      </p>
      <progress
        className="mh-progress"
        aria-label="Chats read"
        max={Math.max(chats, 1)}
        value={read + unreadable}
      />
      {preview.error && (
        <p className="mh-warn" role="status">
          <WarnIcon />
          <span>{preview.error}</span>
        </p>
      )}
      {unread && <p className="mh-line mh-muted">{unread}</p>}
      {spent && <p className="mh-line mh-muted">{spent}</p>}
      <div className="mh-acts">
        {preview.status === 'running' && (
          <button type="button" className="btn sm" disabled={busy} onClick={() => stop.mutate()}>
            Stop
          </button>
        )}
        {preview.status === 'stopped' && canRead && (
          <button
            type="button"
            className="btn primary sm"
            disabled={busy}
            onClick={() => resume.mutate()}
          >
            Resume
          </button>
        )}
        {preview.status !== 'running' && (
          <button type="button" className="btn sm" disabled={busy} onClick={() => clear.mutate()}>
            Clear preview
          </button>
        )}
      </div>
      {failure && (
        <p className="mh-error" role="alert">
          {failure.message}
        </p>
      )}
      <Coverage preview={preview} />
      <Examples preview={preview} onOpenChat={onOpenChat} />
    </div>
  );
}
