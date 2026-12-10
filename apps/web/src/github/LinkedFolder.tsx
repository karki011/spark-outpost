import { useQueryClient } from '@tanstack/react-query';
import type { GithubInboxItem } from '@spark-outpost/contracts';
import { useAddFolder } from '../projects/use-add-folder.tsx';
import { useLocateFolder } from '../projects/use-locate-folder.tsx';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { githubKeys } from './github-api.ts';
import { folderState } from './linked-folder.ts';

export function LinkedFolder({ item }: { item: GithubInboxItem }) {
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: githubKeys.inbox });
  const locate = useLocateFolder(refresh);
  const adder = useAddFolder({ onAdded: refresh });
  const state = folderState(item);

  if (state.kind === 'missing') {
    return (
      <div className="gh-folder bad">
        <p>
          <Glyph name="warn" size={13} />
          <span>
            Linked at <code>{state.path}</code> · folder missing
          </span>
        </p>
        {locate.allowed && (
          <button
            type="button"
            className="btn line sm"
            onClick={() => locate.locate(state.projectId)}
          >
            Locate…
          </button>
        )}
        {locate.flow}
      </div>
    );
  }
  if (state.kind === 'unlinked') {
    return (
      <div className="gh-folder">
        <p>
          <Glyph name="repo" size={13} />
          <span>Not linked to a folder, so reviews and chats can’t open its code.</span>
        </p>
        {adder.allowed && state.cloneUrl && (
          <button
            type="button"
            className="btn line sm"
            onClick={() => adder.cloneRepo(state.cloneUrl ?? undefined)}
          >
            Clone and link
          </button>
        )}
        {adder.flow}
      </div>
    );
  }
  if (state.kind === 'clone') {
    return (
      <div className="gh-folder">
        <p>
          <Glyph name="repo" size={13} />
          <span>
            Uses <code>{state.path}</code>, one of {state.clones} linked folders of this repository.
          </span>
        </p>
      </div>
    );
  }
  return null;
}
