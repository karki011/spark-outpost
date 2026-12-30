import '../history/history.css';
import './suggestions.css';
import { useId, useRef, useState } from 'react';
import { createMemorySuggestionsApi } from '../../api/memory-suggestions.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { MemoryReceipt, type ReceiptFacts } from '../MemoryReceipt.tsx';
import { QueryWait } from '../../ui/loading/QueryWait.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { SwitchSettingRow } from '../../settings/SwitchSettingRow.tsx';
import { SuggestionCard } from './SuggestionCard.tsx';
import {
  NEEDS_HISTORY,
  NO_SUGGESTIONS,
  SUGGEST_HINT,
  SUGGEST_LABEL,
  listTitle,
  setAsideLine,
  statusLine,
} from './suggestion-words.ts';
import { useMemorySuggestions, useSuggestionsChange } from './use-memory-suggestions.ts';

export function MemorySuggestions({
  onOpenChat,
}: {
  onOpenChat: (conversationId: string) => void;
}) {
  const headingId = useId();
  const listId = useId();
  const listHeading = useRef<HTMLHeadingElement>(null);
  const [receipts, setReceipts] = useState<ReceiptFacts[]>([]);
  const state = useMemorySuggestions();
  const memorySuggestionsApi = usePlaceApi(createMemorySuggestionsApi);
  const setEnabled = useSuggestionsChange(memorySuggestionsApi.setEnabled);
  const review = useSuggestionsChange(memorySuggestionsApi.review);
  const offer = useSuggestionsChange(memorySuggestionsApi.offerDismissed);
  const data = state.data;
  const failure = setEnabled.error ?? review.error ?? offer.error;
  const toList = () => listHeading.current?.focus();
  return (
    <section className="mh" aria-labelledby={headingId}>
      <h2 id={headingId} className="mem-title">
        Suggestions
      </h2>
      <QueryWait query={state} what="memory suggestions">
        <Skeleton label="Loading memory suggestions" rows={2} />
      </QueryWait>
      {data && (
        <>
          <SwitchSettingRow
            label={SUGGEST_LABEL}
            hint={data.historyEnabled ? SUGGEST_HINT : `${SUGGEST_HINT} ${NEEDS_HISTORY}`}
            checked={data.enabled}
            disabled={setEnabled.isPending || (!data.historyEnabled && !data.enabled)}
            onChange={(enabled) => setEnabled.mutate(enabled)}
          />
          {failure && (
            <p className="mh-error" role="alert">
              {failure.message}
            </p>
          )}
          {data.enabled && (
            <>
              <div className="ms-status">
                <p className="mh-line mh-muted" role="status">
                  {statusLine(data)}
                </p>
                <button
                  type="button"
                  className="btn sm"
                  disabled={data.reviewing || review.isPending}
                  onClick={() => review.mutate()}
                >
                  Review now
                </button>
              </div>
              <section className="mh-examples" aria-labelledby={listId}>
                <h3 id={listId} ref={listHeading} className="mh-sub" tabIndex={-1}>
                  {listTitle(data)}
                </h3>
                {data.suggestions.length === 0 && <p className="mh-line">{NO_SUGGESTIONS}</p>}
                <ul className="mh-candidates">
                  {data.suggestions.map((suggestion) => (
                    <SuggestionCard
                      key={suggestion.id}
                      suggestion={suggestion}
                      onOpenChat={onOpenChat}
                      onGone={toList}
                      onSaved={(receipt) => {
                        setReceipts((shown) => [receipt, ...shown]);
                        toList();
                      }}
                    />
                  ))}
                </ul>
              </section>
              {receipts.map((receipt) => (
                <MemoryReceipt key={receipt.operationId} receipt={receipt} conversationId={null} />
              ))}
              {data.dismissed > 0 && (
                <div className="ms-status">
                  <p className="mh-line mh-muted">{setAsideLine(data.dismissed)}</p>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={offer.isPending}
                    onClick={() => offer.mutate()}
                  >
                    Offer them again
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
