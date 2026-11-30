import '../../chat/composer/composer-popovers.css';
import './repo-picker.css';
import { useEffect, useId, type KeyboardEvent } from 'react';
import type { ChangeRepo } from '@spark-outpost/contracts';
import { Counts } from '../../chat/changes/FileChangeList.tsx';
import { filesLabel } from '../../chat/changes/change-rules.ts';
import { BranchIcon, CheckIcon, ChevronIcon, FolderIcon } from '../../ui/icons.tsx';
import { usePopover } from '../../ui/use-popover.ts';

interface RepoPickerProps {
  repos: readonly ChangeRepo[];
  quiet: readonly string[];
  total: { files: number; added: number; removed: number };
  value: string | null;
  onChange(repo: string | null): void;
}

function Tick() {
  return (
    <span className="tick" aria-hidden="true">
      <CheckIcon />
    </span>
  );
}

export function RepoPicker({ repos, quiet, total, value, onChange }: RepoPickerProps) {
  const menuId = useId();
  const { open, setOpen, toggle, anchorRef, panelRef } = usePopover<
    HTMLButtonElement,
    HTMLDivElement
  >();
  const picked = repos.find((repo) => repo.id === value) ?? null;

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  }, [open, panelRef]);

  const choose = (repo: string | null) => {
    setOpen(false);
    anchorRef.current?.focus();
    if (repo !== value) onChange(repo);
  };

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const items = Array.from(
      panelRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [],
    );
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      Home: 0,
      End: items.length - 1,
    }[event.key]!;
    items[(next + items.length) % items.length]?.focus();
  };

  return (
    <div className="dd-repo-pick">
      <button
        ref={anchorRef}
        type="button"
        className="dd-tool dd-repo-btn"
        aria-label={picked ? `Showing changes in ${picked.name}` : 'Showing changes in all repos'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={toggle}
      >
        {picked ? (
          <span className="dd-repo-btn-name">{picked.name}</span>
        ) : (
          <span className="dd-repo-btn-name">
            All repos <span className="dd-repo-btn-count">· {repos.length}</span>
          </span>
        )}
        <span className="dd-repo-chev" aria-hidden="true">
          <ChevronIcon />
        </span>
      </button>
      <div
        ref={panelRef}
        id={menuId}
        role="menu"
        aria-label="Show changes in"
        className={open ? 'mpop left dd-repo-pop open' : 'mpop left dd-repo-pop'}
        onKeyDown={moveFocus}
      >
        <div className="mgroup" role="presentation">
          Show changes in
        </div>
        <button
          type="button"
          role="menuitemradio"
          className="mopt"
          aria-checked={value === null}
          onClick={() => choose(null)}
        >
          <span className="mi" aria-hidden="true">
            <FolderIcon />
          </span>
          <span>
            <b>All repos</b>
            <small>
              {filesLabel(total.files)} · <Counts added={total.added} removed={total.removed} />
            </small>
          </span>
          <Tick />
        </button>
        <div className="dd-repo-sep" role="separator" />
        {repos.map((repo) => (
          <button
            key={repo.id}
            type="button"
            role="menuitemradio"
            className="mopt"
            aria-checked={repo.id === value}
            onClick={() => choose(repo.id)}
          >
            <span className="mi" aria-hidden="true">
              <BranchIcon />
            </span>
            <span>
              <b>{repo.name}</b>
              <small>{[repo.branch, filesLabel(repo.files)].filter(Boolean).join(' · ')}</small>
            </span>
            <span className="dd-repo-n">
              <Counts added={repo.added} removed={repo.removed} />
            </span>
            <Tick />
          </button>
        ))}
        {quiet.length > 0 && (
          <>
            <div className="dd-repo-sep" role="separator" />
            <p className="eff-note dd-repo-quiet" role="presentation">
              Linked with no changes: {quiet.join(', ')}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
