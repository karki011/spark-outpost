import './map-empty.css';
import type { ReactNode } from 'react';
import { BlobScout } from '../brand/BlobScout.tsx';
import { DocLink } from '../ui/DocLink.tsx';
import { PlusIcon } from '../ui/icons.tsx';

export type ProjectListView = 'map' | 'empty' | 'unreachable';

export function projectListView(list: {
  status: 'pending' | 'error' | 'success';
  data: readonly unknown[] | undefined;
}): ProjectListView {
  if (list.data && list.data.length > 0) return 'map';
  if (list.status === 'error') return 'unreachable';
  if (list.status === 'success') return 'empty';
  return 'map';
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="page map" aria-label="Project map">
      <div className="map-hello">
        <div className="mh">{children}</div>
      </div>
    </main>
  );
}

interface MapEmptyProps {
  canAdd: boolean;
  onAdd: () => void;
}

export function MapEmpty({ canAdd, onAdd }: MapEmptyProps) {
  return (
    <Shell>
      <h1 className="mh-title">No projects on the map yet</h1>
      <p className="mh-lede">
        Add a project to see its areas, what depends on what, and what a chat changed.
      </p>
      <button type="button" className="btn primary mh-add" disabled={!canAdd} onClick={onAdd}>
        <PlusIcon />
        Add a project
      </button>
      <p className="mh-note">
        To name areas, Jev may read a few files from each one. Secret files and anything in
        .sparkignore are never sent.
        <DocLink topic=".sparkignore" doc={{ page: 'sparkignore' }} />
      </p>
    </Shell>
  );
}

export function MapUnreachable({ retrying, onRetry }: { retrying: boolean; onRetry: () => void }) {
  return (
    <Shell>
      <span className="mh-lost" aria-hidden="true">
        <BlobScout size={56} mood="sad" />
      </span>
      <h1 className="mh-title">Spark can’t reach its server</h1>
      <p className="mh-lede" role="status">
        {retrying
          ? 'Trying again…'
          : 'It may be restarting. Your projects are safe, and Spark keeps trying every few seconds.'}
      </p>
      <button
        type="button"
        className="btn primary mh-add"
        aria-disabled={retrying || undefined}
        onClick={() => {
          if (!retrying) onRetry();
        }}
      >
        Try again
      </button>
    </Shell>
  );
}
