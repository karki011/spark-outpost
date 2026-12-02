import {
  ticketSourceNames,
  type TicketSearch,
  type TicketSearchResult,
} from '@spark-outpost/contracts';
import { EmptyScene } from '../brand/EmptyScene.tsx';
import { LoadingResults, ResultList } from './SearchResults.tsx';
import { Glyph } from './ticket-icons.tsx';
import type { Assigner } from './use-assign.ts';

interface CreatedTicketsProps {
  results: TicketSearch | undefined;
  failed: boolean;
  onRetry: () => void;
  sourcesLabel: string;
  selectedId: string | null;
  assigner: Assigner;
  onSelect: (ticket: TicketSearchResult) => void;
}

export function CreatedTickets(props: CreatedTicketsProps) {
  const { results } = props;
  if (props.failed && !results) {
    return (
      <EmptyScene>
        <p>Spark couldn&rsquo;t load the tickets you created.</p>
        <button type="button" className="btn line sm" onClick={props.onRetry}>
          Try again
        </button>
      </EmptyScene>
    );
  }
  if (!results) {
    return <LoadingResults label={`Finding tickets you created in ${props.sourcesLabel}`} />;
  }
  const count = results.tickets.length;
  const truncated = results.truncated ?? [];
  return (
    <>
      {truncated.map((id) => (
        <div key={id} className="tk-alert" role="status">
          <Glyph name="warn" size={16} />
          <span>
            <b>{ticketSourceNames[id]} has more tickets you created than Spark lists.</b> Pick a
            project to narrow the list.
          </span>
        </div>
      ))}
      <ResultList
        results={results}
        selectedId={props.selectedId}
        assigner={props.assigner}
        onSelect={props.onSelect}
        heading={
          <>
            <b>
              {count}
              {truncated.length > 0 ? '+' : ''} open {count === 1 ? 'ticket' : 'tickets'}
            </b>
            you created or reported in {props.sourcesLabel}
          </>
        }
        empty={
          <EmptyScene>
            <p>You have no open tickets you created or reported in {props.sourcesLabel}.</p>
          </EmptyScene>
        }
      />
    </>
  );
}
