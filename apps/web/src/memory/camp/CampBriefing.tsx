import './camp-briefing.css';
import { useEffect, useId, useRef, useState } from 'react';
import {
  CAMP_SECTIONS,
  type CampBriefing as CampBriefingView,
  type CampFoundChoice,
} from '@spark-outpost/contracts';
import { ApiError } from '../../api/client.ts';
import { createCampMemoryApi } from '../../api/camp-memory.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { countLabel } from '../../ui/count-label.ts';
import { AskIcon, BackIcon } from '../../ui/icons.tsx';
import { QueryWait } from '../../ui/loading/QueryWait.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { MemoryReceipt, type ReceiptFacts } from '../MemoryReceipt.tsx';
import { showCampBriefing } from '../memory-route.ts';
import { suggestedId } from '../suggested/SuggestedSentence.tsx';
import { waitingWords } from '../suggested/suggested-words.ts';
import { BriefingAdd, type SavedLines } from './BriefingAdd.tsx';
import { BriefingPart, sentenceId } from './BriefingPart.tsx';
import { CampSwitch } from './CampSwitch.tsx';
import { BriefingSignIns } from './sign-ins/BriefingSignIns.tsx';
import { useBriefingChange, useCampBriefing } from './use-camp-briefing.ts';

function savedWords({ added, known }: SavedLines): string {
  const parts = [
    ...(added > 0 ? [`Added ${countLabel(added, 'line')}`] : []),
    ...(known > 0 ? [`${countLabel(known, 'line')} already in this briefing`] : []),
  ];
  return parts.join(', ');
}

const backToMemory = () => showCampBriefing(null);

function Found({ view, onSaid }: { view: CampBriefingView; onSaid: (words: string) => void }) {
  const campMemoryApi = usePlaceApi(createCampMemoryApi);
  const choose = useBriefingChange(
    view.campId,
    (choice: CampFoundChoice) => campMemoryApi.choose(view.campId, choice),
    (_, { action }) => onSaid(action === 'add' ? 'Added' : 'Dismissed'),
  );
  if (view.found.length === 0 && !choose.error) return null;
  return (
    <section className="cb-found" aria-label="Found in package.json">
      <p className="cb-found-head">Spark found this in package.json. Agents aren’t told yet.</p>
      {view.found.map(({ kind, fingerprint, text }) => (
        <div key={kind} className="cb-fact">
          <p>{text}</p>
          <button
            type="button"
            className="btn line xs"
            aria-label={`Add: ${text}`}
            disabled={choose.isPending}
            onClick={() => choose.mutate({ action: 'add', kind, fingerprint })}
          >
            Add
          </button>
          <button
            type="button"
            className="btn ghost xs"
            aria-label={`Dismiss: ${text}`}
            disabled={choose.isPending}
            onClick={() => choose.mutate({ action: 'dismiss', kind, fingerprint })}
          >
            Dismiss
          </button>
        </div>
      ))}
      {choose.error && (
        <p className="cb-problem" role="alert">
          {choose.error.message}
        </p>
      )}
    </section>
  );
}

function Document({ view }: { view: CampBriefingView }) {
  const addId = useId();
  const [selected, setSelected] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const { campId, lines, suggested } = view;
  const shown = CAMP_SECTIONS.map((section) => ({
    section,
    lines: lines.filter((line) => line.section === section),
    suggested: suggested.filter((line) => (line.section ?? 'know') === section),
  })).filter((part) => part.lines.length + part.suggested.length > 0);
  const inOrder = shown.flatMap((part) => part.lines);
  const suggestedInOrder = shown.flatMap((part) => part.suggested);
  const [receipts, setReceipts] = useState<ReceiptFacts[]>([]);
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    const next = focusNext.current && document.getElementById(focusNext.current);
    if (!next) return;
    focusNext.current = null;
    next.focus();
  });
  const decided = (words: string, elementId: string) => {
    focusNext.current = elementId;
    setSelected(null);
    setSaid(words);
  };
  const [gone, setGone] = useState<string | null>(null);
  const leave = (lineId: string, words: string) => {
    const index = suggestedInOrder.findIndex((line) => line.id === lineId);
    const next = suggestedInOrder[index + 1] ?? suggestedInOrder[index - 1];
    setGone(null);
    decided(words, next ? suggestedId(next.id) : addId);
  };

  const campMemoryApi = usePlaceApi(createCampMemoryApi);
  const remove = useBriefingChange(
    campId,
    (lineId: string) => campMemoryApi.remove(campId, lineId),
    (_, lineId) => {
      const index = inOrder.findIndex((line) => line.id === lineId);
      const next = inOrder[index + 1] ?? inOrder[index - 1];
      setSelected(null);
      setSaid('Removed');
      requestAnimationFrame(() =>
        document.getElementById(next ? sentenceId(next.id) : addId)?.focus(),
      );
    },
  );
  return (
    <>
      {suggested.length > 0 && (
        <p className="ms-waiting">
          <AskIcon />
          <span>{waitingWords(suggested.length)}</span>
        </p>
      )}
      {shown.length === 0 && (
        <p className="cb-empty">
          Nothing yet. Write how to get this camp running, what never to do and what is good to
          know. Or type “for this camp, remember …” in one of its chats.
        </p>
      )}
      {shown.map((part) => (
        <BriefingPart
          key={part.section}
          campId={campId}
          section={part.section}
          lines={part.lines}
          suggested={part.suggested}
          onKept={(result) => {
            setReceipts((shown) => [result, ...shown]);
            setGone(null);
            decided('', result.lineId ? sentenceId(result.lineId) : addId);
          }}
          onDismissed={(lineId) => leave(lineId, 'Dismissed')}
          onGone={(lineId, words) => {
            leave(lineId, '');
            setGone(words);
          }}
          maxLength={view.lineMaxLength}
          selected={selected}
          removing={remove.isPending}
          onSelect={setSelected}
          onRemove={(lineId) => remove.mutate(lineId)}
        />
      ))}
      {receipts.map((receipt) => (
        <MemoryReceipt key={receipt.operationId} receipt={receipt} conversationId={null} />
      ))}
      {gone && (
        <p className="cb-problem" role="alert">
          {gone}
        </p>
      )}
      {remove.error && (
        <p className="cb-problem" role="alert">
          {remove.error.message}
        </p>
      )}
      <BriefingAdd
        view={view}
        fieldId={addId}
        onSaved={(saved) => {
          setSaid(savedWords(saved));
          document.getElementById(addId)?.focus();
        }}
      />
      <Found view={view} onSaid={setSaid} />
      <BriefingSignIns camp={{ id: campId, name: view.name }} />
      <p className="cb-foot">
        Every chat in this camp gets this on its next message. A chat in several camps gets none.
        {view.aboutMe > 0 && (
          <>
            {' '}
            Agents here are also told{' '}
            <button type="button" className="hlink" onClick={backToMemory}>
              {countLabel(view.aboutMe, 'thing')} about you
            </button>
            .
          </>
        )}
      </p>
      <p className="sr-only" role="status">
        {said}
      </p>
    </>
  );
}

export function CampBriefing({ campId, titleId }: { campId: string; titleId: string }) {
  const briefing = useCampBriefing(campId);
  const gone = briefing.error instanceof ApiError && briefing.error.status === 404;
  const view = gone ? undefined : briefing.data;
  return (
    <div className="cb">
      <nav className="cb-bar" aria-label="Briefing">
        <button type="button" className="btn ghost sm" onClick={backToMemory}>
          <BackIcon /> Memory
        </button>
        {view && <CampSwitch campId={campId} name={view.name} />}
      </nav>
      <div className="cb-doc">
        <h1 id={titleId}>{view?.name ?? 'Briefing'}</h1>
        {gone ? (
          <p className="cb-empty">That camp no longer exists.</p>
        ) : (
          <>
            <p className="cb-sub">What agents are told in this camp.</p>
            <QueryWait query={briefing} what="this briefing">
              <Skeleton label="Loading the briefing" rows={4} />
            </QueryWait>
          </>
        )}
        {view && <Document key={campId} view={view} />}
      </div>
    </div>
  );
}
