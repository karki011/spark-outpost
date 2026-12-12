import { useQueryClient } from '@tanstack/react-query';
import type { GithubInboxItem } from '@spark-outpost/contracts';
import { useLocateFolder } from '../projects/use-locate-folder.tsx';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { githubKeys } from './github-api.ts';

export function MissingFolder({ item }: { item: GithubInboxItem }) {
  const queryClient = useQueryClient();
  const locator = useLocateFolder(() => {
    void queryClient.invalidateQueries({ queryKey: githubKeys.inbox });
  });
  const projectId = item.projectId;
  if (!projectId || !item.folder?.missing) return null;
  return (
    <div className="rv-acts rv-folder">
      <p className="rv-error">
        <Glyph name="warn" size={13} />
        <span>
          Linked at <code>{item.folder.path}</code> · folder missing
        </span>
      </p>
      {locator.allowed && (
        <button
          type="button"
          className="btn line xs"
          onClick={() => locator.locate(projectId, item.id)}
        >
          Locate…
        </button>
      )}
      {locator.flow}
    </div>
  );
}
