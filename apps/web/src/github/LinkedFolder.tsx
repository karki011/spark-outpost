import type { ReactNode } from 'react';
import type { GithubInboxItem } from '@spark-outpost/contracts';
import { Glyph } from '../tickets/ticket-icons.tsx';
import { useFolderActions } from './FolderActions.tsx';
import { folderState } from './linked-folder.ts';
import { Signal } from './RowMeta.tsx';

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
        {!compact && <Glyph name={bad ? 'warn' : 'repo'} size={13} />}
        <span>{text}</span>
      </p>
      {action}
    </div>
  );
}

export function LinkedFolder({ item, compact = false }: LinkedFolderProps) {
  const actions = useFolderActions();
  const state = folderState(item);
  const size = compact ? 'btn line xs' : 'btn line sm';

  if (state.kind === 'missing') {
    return (
      <Line
        compact={compact}
        bad
        text={
          <>
            Linked at <code>{state.path}</code> ·{' '}
            {compact ? <Signal tone="warn" text="folder missing" /> : 'folder missing'}
          </>
        }
        action={
          actions.canLocate && (
            <button
              type="button"
              className={size}
              onClick={() => actions.locate(item, state.projectId)}
            >
              Locate…
            </button>
          )
        }
      />
    );
  }
  if (state.kind === 'unlinked' && !compact) {
    const cloneUrl = state.cloneUrl;
    return (
      <Line
        compact={compact}
        text="Not linked to a folder, so reviews and chats can’t open its code."
        action={
          actions.canClone &&
          cloneUrl && (
            <button type="button" className={size} onClick={() => actions.cloneAndLink(cloneUrl)}>
              Clone and link
            </button>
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
  if (folderState(item).kind !== 'missing') return null;
  return <LinkedFolder item={item} compact />;
}
