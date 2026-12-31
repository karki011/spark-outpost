import { useQuery } from '@tanstack/react-query';
import type { ConversationDetail, RailFlag, TaskRun } from '@spark-outpost/contracts';
import { queryKeys, useApi } from '../api/client.ts';

const OUTSIDE_RAILS: ReadonlySet<RailFlag['rail']> = new Set(['outside_write', 'outside_delete']);

export function outsidePaths(
  detail: ConversationDetail | undefined,
  runs: readonly TaskRun[],
): string[] {
  const mine = new Set(runs.map((run) => run.id));
  const paths = new Set<string>();
  for (const flag of detail?.railFlags ?? []) {
    if (!OUTSIDE_RAILS.has(flag.rail) || flag.status === 'reverted') continue;
    if (!mine.has(flag.runId) && !mine.has(flag.turnRunId)) continue;
    for (const path of flag.paths) paths.add(path);
  }
  return [...paths];
}

export function useOutsidePaths(conversationId: string, runs: readonly TaskRun[]): string[] {
  const api = useApi();
  const detail = useQuery({
    queryKey: queryKeys.conversation(conversationId),
    queryFn: () => api.getConversation(conversationId),
    enabled: false,
  });
  return outsidePaths(detail.data, runs);
}

const SHOWN = 10;

export function OutsideChanges({ paths }: { paths: readonly string[] }) {
  if (paths.length === 0) return null;
  const more = paths.length - SHOWN;
  return (
    <section className="chg chg-outside" aria-label="Changed outside this chat’s folders">
      <h4>Changed outside this chat’s folders</h4>
      <ul className="chg-outside-list">
        {paths.slice(0, SHOWN).map((path) => (
          <li key={path}>{path}</li>
        ))}
        {more > 0 && <li>and {more} more</li>}
      </ul>
      <p className="wnote">
        Spark saw these written while this task ran, outside the folders it counts here. Work done
        in another worktree shows up as its pull request in Links.
      </p>
    </section>
  );
}
