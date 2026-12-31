import { useId, useState } from 'react';
import type { MemoryInventory, MemoryPreviewChoice } from '@spark-outpost/contracts';
import { createMemoryHistoryApi } from '../../api/memory-history.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { countLabel } from '../../ui/count-label.ts';
import { QueryWait } from '../../ui/loading/QueryWait.tsx';
import { Skeleton } from '../../ui/loading/Skeleton.tsx';
import { Segmented } from '../../ui/Segmented.tsx';
import {
  DELETED_NOTE,
  RANGE_OPTIONS,
  estimateLine,
  exclusionWords,
  inventoryLine,
  leavesLine,
  readSplitLine,
  targetName,
} from './history-words.ts';
import { useHistoryChange, useMemoryInventory } from './use-memory-history.ts';

function Counts({ title, rows }: { title: string; rows: { name: string; chats: number }[] }) {
  const id = useId();
  if (rows.length === 0) return null;
  return (
    <div className="mh-counts">
      <h3 id={id} className="mh-sub">
        {title}
      </h3>
      <ul aria-labelledby={id}>
        {rows.map((row) => (
          <li key={row.name}>
            <span>{row.name}</span>
            <span className="mh-num">{countLabel(row.chats, 'chat')}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Inventory({ inventory }: { inventory: MemoryInventory }) {
  const split = readSplitLine(inventory);
  return (
    <div className="mh-inventory" role="status">
      <p className="mh-line">{inventoryLine(inventory)}</p>
      {split && <p className="mh-line mh-muted">{split}</p>}
      <Counts
        title="Where a preference would go"
        rows={inventory.destinations.map((row) => ({
          name: targetName(row.target),
          chats: row.chats,
        }))}
      />
      <Counts
        title="Left out"
        rows={inventory.coverage.exclusions.map((row) => ({
          name: exclusionWords(row.reason),
          chats: row.chats,
        }))}
      />
      <p className="mh-line mh-muted">{DELETED_NOTE}</p>
      {inventory.coverage.chats > 0 && (
        <>
          <h3 className="mh-sub">Estimated cost</h3>
          <p className="mh-line">{estimateLine(inventory.estimate)}</p>
          {inventory.estimate.chats > 0 && (
            <p className="mh-line mh-muted">{leavesLine(inventory.estimate)}</p>
          )}
        </>
      )}
    </div>
  );
}

export function PreviewChooser({ initial }: { initial?: MemoryPreviewChoice | undefined }) {
  const archivedId = useId();
  const [choice, setChoice] = useState<MemoryPreviewChoice>(
    initial ?? { range: '30d', includeArchived: false },
  );
  const inventory = useMemoryInventory(choice, true);
  const memoryHistoryApi = usePlaceApi(createMemoryHistoryApi);
  const start = useHistoryChange(memoryHistoryApi.start);
  const nothing = inventory.data?.coverage.chats === 0;
  return (
    <div className="mh-chooser">
      <div className="mh-pick">
        <Segmented
          ariaLabel="Chats to read"
          options={RANGE_OPTIONS}
          value={choice.range}
          onChange={(range) =>
            setChoice((now) => ({ ...now, range: range === 'all' ? 'all' : '30d' }))
          }
        />
        <label className="mh-check" htmlFor={archivedId}>
          <input
            id={archivedId}
            type="checkbox"
            checked={choice.includeArchived}
            onChange={(event) =>
              setChoice((now) => ({ ...now, includeArchived: event.target.checked }))
            }
          />
          <span>Include archived chats</span>
        </label>
      </div>
      <QueryWait query={inventory} what="your past chats">
        <Skeleton label="Counting your past chats" rows={3} />
      </QueryWait>
      {inventory.data && <Inventory inventory={inventory.data} />}
      <div className="mh-acts">
        <button
          type="button"
          className="btn primary sm"
          disabled={!inventory.data || nothing || start.isPending}
          onClick={() => start.mutate(choice)}
        >
          Start preview
        </button>
      </div>
      {start.error && (
        <p className="mh-error" role="alert">
          {start.error.message}
        </p>
      )}
    </div>
  );
}
