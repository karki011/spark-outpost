import '../history/history.css';
import '../learned.css';
import { useEffect, useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createMemoryLearningApi, memoryLearningKey } from '../../api/memory-learning.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { LearnedLine } from '../LearnedLine.tsx';
import {
  LEARNED_FULL,
  LEARNING_HINT,
  LEARNING_LABEL,
  LEARNING_TITLE,
  NEEDS_SUGGESTIONS,
  NOTHING_LEARNED,
  NOTICE_TITLE,
  REMOVE_ALL,
  noticeLines,
  removeAllQuestion,
  usageLine,
} from '../learned-words.ts';
import { useLearningChange, useMemoryLearning } from '../use-memory-learning.ts';
import { WarnIcon } from '../../ui/icons.tsx';
import { QueryWait } from '../../ui/loading/QueryWait.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { SwitchSettingRow } from '../../settings/SwitchSettingRow.tsx';
import { useMemorySuggestions } from '../suggestions/use-memory-suggestions.ts';

function useRefreshAfterReview(): void {
  const queryClient = useQueryClient();
  const review = useMemorySuggestions().data;
  const stamp = `${review?.reviewing}|${review?.lastReviewedAt}`;
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: memoryLearningKey });
  }, [queryClient, stamp]);
}

export function MemoryLearning({ onOpenChat }: { onOpenChat: (conversationId: string) => void }) {
  const headingId = useId();
  const noticeId = useId();
  const listId = useId();
  const listHeading = useRef<HTMLHeadingElement>(null);
  const [noticing, setNoticing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [said, setSaid] = useState('');
  const state = useMemoryLearning();
  useRefreshAfterReview();
  const memoryLearningApi = usePlaceApi(createMemoryLearningApi);
  const set = useLearningChange(memoryLearningApi.set);
  const removeAll = useLearningChange(memoryLearningApi.removeAll);
  const data = state.data;
  const failure = set.error ?? removeAll.error;
  const toList = (told: string) => {
    setSaid(told);
    listHeading.current?.focus();
  };
  const choose = (enabled: boolean) => {
    if (enabled) setNoticing(true);
    else set.mutate({ enabled: false });
  };
  const turnOn = () =>
    set.mutate({ enabled: true, noticed: true }, { onSuccess: () => setNoticing(false) });
  const clear = () =>
    removeAll.mutate(undefined, {
      onSuccess: () => {
        setConfirming(false);
        toList('Removed');
      },
    });
  const shown = data && (data.enabled || data.entries.length > 0);
  return (
    <section className="mh" aria-labelledby={headingId}>
      <h2 id={headingId} className="mem-title">
        {LEARNING_TITLE}
      </h2>
      <QueryWait query={state} what="automatic learning">
        <Skeleton label="Loading automatic learning" rows={2} />
      </QueryWait>
      {data && (
        <>
          <SwitchSettingRow
            label={LEARNING_LABEL}
            hint={data.suggestionsEnabled ? LEARNING_HINT : `${LEARNING_HINT} ${NEEDS_SUGGESTIONS}`}
            checked={data.enabled}
            disabled={set.isPending || noticing || (!data.suggestionsEnabled && !data.enabled)}
            onChange={choose}
          />
          {noticing && (
            <div className="ml-notice" role="group" aria-labelledby={noticeId}>
              <h3 id={noticeId} className="mh-sub">
                {NOTICE_TITLE}
              </h3>
              <ul>
                {noticeLines(data).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <div className="mh-acts">
                <button
                  type="button"
                  className="btn primary sm"
                  autoFocus
                  disabled={set.isPending}
                  onClick={turnOn}
                >
                  Turn on
                </button>
                <button
                  type="button"
                  className="btn sm"
                  disabled={set.isPending}
                  onClick={() => setNoticing(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
          {failure && (
            <p className="mh-error" role="alert">
              {failure.message}
            </p>
          )}
          {shown && (
            <section className="mh-examples" aria-labelledby={listId}>
              <div className="ml-status">
                <h3 id={listId} ref={listHeading} className="mh-sub ml-sub" tabIndex={-1}>
                  Learned lines ({data.entries.length})
                </h3>
                <p className="mh-line mh-muted">{usageLine(data)}</p>
              </div>
              {data.full && (
                <p className="mh-warn">
                  <WarnIcon />
                  <span>{LEARNED_FULL}</span>
                </p>
              )}
              {data.entries.length === 0 && <p className="mh-line">{NOTHING_LEARNED}</p>}
              <ul className="mh-candidates">
                {data.entries.map((entry) => (
                  <LearnedLine
                    key={entry.id}
                    entry={entry}
                    sending={data.enabled}
                    onOpenChat={onOpenChat}
                    onGone={toList}
                  />
                ))}
              </ul>
              {data.entries.length > 0 && !confirming && (
                <div className="mh-acts">
                  <button type="button" className="btn sm" onClick={() => setConfirming(true)}>
                    {REMOVE_ALL}
                  </button>
                </div>
              )}
              {confirming && (
                <div className="ml-confirm" role="group" aria-label={REMOVE_ALL}>
                  <p className="mh-line">{removeAllQuestion(data.entries.length)}</p>
                  <div className="mh-acts">
                    <button
                      type="button"
                      className="btn danger sm"
                      autoFocus
                      disabled={removeAll.isPending}
                      onClick={clear}
                    >
                      Remove all
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      disabled={removeAll.isPending}
                      onClick={() => setConfirming(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
          {said && (
            <p className="sr-only" role="status">
              {said}
            </p>
          )}
        </>
      )}
    </section>
  );
}
