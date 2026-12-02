import type { TicketSearch, TicketSearchQuery } from '@spark-outpost/contracts';
import { accountIdOf, connectedSources, type TicketDeps } from './connections.ts';
import { problemOf } from './inbox.ts';
import { SEARCH_PAGE_SIZE } from './source.ts';

export function pageOf<T>(found: readonly T[]) {
  return { tickets: found.slice(0, SEARCH_PAGE_SIZE), truncated: found.length > SEARCH_PAGE_SIZE };
}

export async function searchTickets(
  deps: TicketDeps,
  query: TicketSearchQuery,
): Promise<TicketSearch> {
  const sources = (await connectedSources(deps)).filter(
    (open) => !query.source || open.connection.source === query.source,
  );
  const results = await Promise.all(
    sources.map(async (open) => {
      try {
        const [me, found] = await Promise.all([
          accountIdOf(deps, open),
          open.source.search({
            q: query.q,
            status: query.status,
            project: query.project,
            assignee: query.assignee,
            createdBy: query.createdBy,
          }),
        ]);
        const page = pageOf(found);
        return {
          tickets: page.tickets.map((ticket) => ({
            ...ticket,
            mine: ticket.assignedTo?.id === me,
          })),
          truncated: page.truncated ? open.connection.source : null,
          problem: null,
        };
      } catch (error) {
        return { tickets: [], truncated: null, problem: problemOf(open, error) };
      }
    }),
  );
  return {
    tickets: results
      .flatMap((result) => result.tickets)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    errors: results.flatMap((result) => (result.problem ? [result.problem] : [])),
    truncated: results.flatMap((result) => (result.truncated ? [result.truncated] : [])),
  };
}
