import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { WORK_ITEM_TITLE_MAX, type WorkItem } from '@spark-outpost/contracts';
import type { Target } from './targets.ts';
import { useSparkRunMutations } from './use-spark-run.ts';

interface TrackProps {
  target: Target;
  onChange: (target: Target) => void;
}

export function TrackButton({ target, onChange }: TrackProps) {
  const { track } = useSparkRunMutations(target.conversationId);
  const start = () =>
    track.mutate(undefined, {
      onSuccess: (item) => onChange({ ...target, workItemId: item.id, title: item.title }),
    });
  return (
    <>
      <button type="button" className="btn line sm" disabled={track.isPending} onClick={start}>
        Track as work item
      </button>
      {track.isError && (
        <p className="sr-error" role="alert">
          {track.error.message}
        </p>
      )}
    </>
  );
}

interface RenameProps {
  title: string;
  saving: boolean;
  onSave: (title: string) => void;
  onCancel: () => void;
}

function RenameForm({ title, saving, onSave, onCancel }: RenameProps) {
  const [text, setText] = useState(title);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = text.trim();
    if (next !== '' && next !== title) onSave(next);
    else onCancel();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onCancel();
  };
  return (
    <form className="sr-rename" onSubmit={submit} onKeyDown={onKeyDown}>
      <input
        className="inp"
        type="text"
        value={text}
        maxLength={WORK_ITEM_TITLE_MAX}
        aria-label="Work item title"
        autoFocus
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" className="btn primary sm" disabled={saving}>
        Save
      </button>
      <button type="button" className="btn line sm" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}

interface WorkItemActionsProps {
  target: Target;
  workItem: WorkItem | null;
  onChange: (target: Target) => void;
}

export function WorkItemActions({ target, workItem, onChange }: WorkItemActionsProps) {
  const id = target.workItemId ?? '';
  const { update, stopTracking } = useSparkRunMutations(target.conversationId);
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const renameRef = useRef<HTMLButtonElement>(null);
  const closed = workItem?.status === 'closed';
  const failure = update.error ?? stopTracking.error;

  if (renaming && workItem) {
    return (
      <RenameForm
        title={workItem.title}
        saving={update.isPending}
        onCancel={() => {
          setRenaming(false);
          requestAnimationFrame(() => renameRef.current?.focus());
        }}
        onSave={(title) =>
          update.mutate(
            { id, body: { title } },
            {
              onSuccess: (item) => {
                setRenaming(false);
                onChange({ ...target, title: item.title });
                requestAnimationFrame(() => renameRef.current?.focus());
              },
            },
          )
        }
      />
    );
  }

  if (confirming) {
    return (
      <div className="sr-confirm" role="group" aria-label="Stop tracking">
        <p>Stop tracking removes this work item and its history. The chat is kept.</p>
        <div className="sr-actions">
          <button
            type="button"
            className="btn primary sm"
            disabled={stopTracking.isPending}
            onClick={() =>
              stopTracking.mutate(id, {
                onSuccess: () => onChange({ ...target, workItemId: null, title: target.chatTitle }),
              })
            }
          >
            Stop tracking
          </button>
          <button type="button" className="btn line sm" onClick={() => setConfirming(false)}>
            Keep tracking
          </button>
        </div>
        {failure && (
          <p className="sr-error" role="alert">
            {failure.message}
          </p>
        )}
      </div>
    );
  }

  return (
    <>
      <button
        ref={renameRef}
        type="button"
        className="btn line sm"
        disabled={!workItem}
        onClick={() => setRenaming(true)}
      >
        Rename
      </button>
      <button
        type="button"
        className="btn line sm"
        disabled={!workItem || update.isPending}
        onClick={() => update.mutate({ id, body: { status: closed ? 'open' : 'closed' } })}
      >
        {closed ? 'Reopen' : 'Close'}
      </button>
      <button type="button" className="btn line sm" onClick={() => setConfirming(true)}>
        Stop tracking
      </button>
      {failure && (
        <p className="sr-error" role="alert">
          {failure.message}
        </p>
      )}
    </>
  );
}
