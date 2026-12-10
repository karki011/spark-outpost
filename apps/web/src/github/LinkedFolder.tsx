import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { GithubInboxItem } from '@spark-outpost/contracts';
import { useAddFolder } from '../projects/use-add-folder.tsx';
import { useLocateFolder } from '../projects/use-locate-folder.tsx';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { githubKeys } from './github-api.ts';
import { folderState } from './linked-folder.ts';

interface LinkedFolderProps {
  item: GithubInboxItem;
  compact?: boolean;
}

interface LineProps {
  compact: boolean;
  bad?: boolean;
  text: ReactNode;
  action?: ReactNode;
}

function Line({ compact, bad = false, text, action }: LineProps) {
  const classes = [compact ? 'gh-row-folder' : 'gh-folder', bad ? 'bad' : null];
  return (
    <div className={classes.filter(Boolean).join(' ')}>
      <p>
        <Glyph name={bad ? 'warn' : 'repo'} size={compact ? 12 : 13} />
        <span>{text}</span>
      </p>
      {action}
    </div>
  );
}

export function LinkedFolder({ item, compact = false }: LinkedFolderProps) {
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: githubKeys.inbox });
  const locate = useLocateFolder(refresh);
  const adder = useAddFolder({ onAdded: refresh });
  const state = folderState(item);
  const size = compact ? 'btn line xs' : 'btn line sm';

  if (state.kind === 'missing') {
    return (
      <Line
        compact={compact}
        bad
        text={
          <>
            Linked at <code>{state.path}</code> · folder missing
          </>
        }
        action={
          locate.allowed && (
            <>
              <button type="button" className={size} onClick={() => locate.locate(state.projectId)}>
                Locate…
              </button>
              {locate.flow}
            </>
          )
        }
      />
    );
  }
  if (state.kind === 'unlinked') {
    return (
      <Line
        compact={compact}
        text={
          compact
            ? 'Not linked to a folder'
            : 'Not linked to a folder, so reviews and chats can’t open its code.'
        }
        action={
          adder.allowed &&
          state.cloneUrl && (
            <>
              <button
                type="button"
                className={size}
                onClick={() => adder.cloneRepo(state.cloneUrl ?? undefined)}
              >
                Clone and link
              </button>
              {adder.flow}
            </>
          )
        }
      />
    );
  }
  if (state.kind === 'clone' && !compact) {
    return (
      <Line
        compact={compact}
        text={
          <>
            Uses <code>{state.path}</code>, one of {state.clones} linked folders of this repository.
          </>
        }
      />
    );
  }
  return null;
}

export function RowFolder({ item }: { item: GithubInboxItem }) {
  const kind = folderState(item).kind;
  if (kind !== 'missing' && kind !== 'unlinked') return null;
  return <LinkedFolder item={item} compact />;
}
