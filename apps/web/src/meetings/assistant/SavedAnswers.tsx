import { useQuery } from '@tanstack/react-query';
import { assistantStateSchema, type Meeting } from '@spark-outpost/contracts';
import { usePlaceConnection } from '../../places/PlaceScope.tsx';
import { Disclosure } from '../../ui/Disclosure.tsx';
import { formatOffset } from '../meeting-format.ts';
import './saved-answers.css';

export function SavedAnswers({ meeting }: { meeting: Meeting }) {
  const { request } = usePlaceConnection();
  const { data, isError, refetch } = useQuery({
    queryKey: ['meeting-answers', meeting.id],
    queryFn: ({ signal }) =>
      request(assistantStateSchema.shape.entries, `/meetings/${meeting.id}/answers`, {
        signal,
        cache: 'no-store',
      }),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  if (isError)
    return (
      <div role="alert">
        Couldn’t load meeting Q&amp;A.{' '}
        <button type="button" className="btn ghost sm" onClick={() => void refetch()}>
          Retry
        </button>
      </div>
    );
  if (!data?.length) return null;
  return (
    <Disclosure title="Live Q&A" summary={data.length === 25 ? 'Latest 25' : data.length}>
      <ol className="mt-saved-answers" aria-label="Answers from the recording">
        {data.toReversed().map(({ id, question, answer, createdAt }) => (
          <li key={id}>
            <time dateTime={createdAt}>
              {formatOffset(Math.max(0, Date.parse(createdAt) - Date.parse(meeting.startedAt)))}
            </time>
            <strong>{question}</strong>
            <p>{answer}</p>
          </li>
        ))}
      </ol>
    </Disclosure>
  );
}
