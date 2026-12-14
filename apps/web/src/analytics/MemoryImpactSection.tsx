import { useId, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  MEMORY_REVIEW_DETAIL_DAYS,
  providerName,
  type MemoryImpact,
} from '@spark-outpost/contracts';
import { requestChat } from '../app/chat-request.ts';
import { useRemoteClient } from '../phone/use-remote-client.ts';
import { ChoicePicker } from '../ui/ChoicePicker.tsx';
import {
  analyticsApi,
  analyticsKeys,
  type RangeChoice,
  type ImpactFilters,
} from './analytics-api.ts';
import { plural } from './analytics-model.ts';
import { MemoryComparison } from './MemoryComparison.tsx';

function Examples({ examples, library }: MemoryImpact) {
  return (
    <details className="an-how">
      <summary>Recent memory use and workspace totals</summary>
      {examples.map(
        (
          { conversationId, title, at, provider, aboutMe, learned, spark, camp, campKinds, chars },
          index,
        ) => {
          const lines = [
            aboutMe && plural(aboutMe, 'About me line'),
            spark && plural(spark, 'Spark line'),
            learned && plural(learned, 'learned preference'),
            camp &&
              `${plural(camp, 'Camp lesson')} (${campKinds.map((kind) => (kind === 'manager' ? 'package manager' : kind)).join(', ')})`,
          ].filter(Boolean);
          return (
            <div className="an-insight-chats" key={`${conversationId}-${at}-${index}`}>
              <button
                type="button"
                className="btn xs line"
                onClick={() => requestChat(conversationId)}
              >
                {title || 'Untitled chat'}
              </button>
              <span>
                {providerName(provider)} · {new Date(at).toLocaleString()} · {lines.join(', ')} ·{' '}
                {plural(chars, 'character')}
              </span>
            </div>
          );
        },
      )}
      <p>
        This workspace has {plural(library.learned, 'saved learned preference')} and{' '}
        {plural(library.kept, 'saved Camp approval')}. Some may be paused or switched off.
      </p>
      <p>
        Of the workspace suggestions still on record for this range, you accepted {library.accepted}{' '}
        and dismissed {library.dismissed}. Spark keeps review details for{' '}
        {MEMORY_REVIEW_DETAIL_DAYS} days.
      </p>
    </details>
  );
}

function Filters({
  data,
  filters,
  onChange,
}: {
  data: MemoryImpact;
  filters: ImpactFilters;
  onChange: (filters: ImpactFilters) => void;
}) {
  const groups = [
    ['sparkId', 'Sparks', data.sparks],
    ['campId', 'Camps', data.camps],
    ['provider', 'providers', data.providers.map((id) => ({ id, name: providerName(id) }))],
  ] as const;
  return (
    <div className="an-impact-filters">
      {groups.map(([key, label, items]) => {
        if (items.length === 0 && !filters[key]) return null;
        const choices = [
          { id: '', label: `All ${label}` },
          ...items.map(({ id, name }) => ({ id, label: name })),
        ];
        return (
          <ChoicePicker
            key={key}
            label={`Filter memory by ${label} · ${choices.find((c) => c.id === filters[key])?.label ?? 'Unavailable'}`}
            choices={choices}
            value={filters[key]}
            placeholder="Unavailable"
            onChange={(value) => onChange({ ...filters, [key]: value })}
          />
        );
      })}
    </div>
  );
}

export function MemoryImpactSection({ choice }: { choice: RangeChoice }) {
  const { session } = useRemoteClient();
  const id = useId();
  const [filters, setFilters] = useState<ImpactFilters>({ sparkId: '', campId: '', provider: '' });
  const query = useQuery({
    queryKey: [...analyticsKeys.tab('insights', choice), 'memory-impact', filters],
    queryFn: ({ signal }) => analyticsApi.memoryImpact(choice, filters, signal),
    enabled: session?.remote === false,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
  if (session?.remote !== false) return null;
  const { data } = query;
  return (
    <section
      className="an-card an-wide an-insight"
      aria-labelledby={id}
      aria-busy={query.isFetching}
    >
      <header className="an-card-h">
        <h3 id={id}>Memory impact</h3>
        {data && <Filters data={data} filters={filters} onChange={setFilters} />}
      </header>
      {query.isError ? (
        <p role="alert" className="an-sum">
          Couldn’t load memory impact.{' '}
          <button type="button" className="btn xs line" onClick={() => void query.refetch()}>
            Try again
          </button>
        </p>
      ) : !data || query.isPlaceholderData ? (
        <p role="status" className="an-sum">
          Comparing periods…
        </p>
      ) : (
        <>
          <MemoryComparison {...data} />
          <Examples {...data} />
        </>
      )}
    </section>
  );
}
