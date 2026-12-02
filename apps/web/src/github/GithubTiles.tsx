import { useRef, type KeyboardEvent } from 'react';
import type { GithubInboxGroup, GithubInboxItem } from '@spark-outpost/contracts';
import { GROUP_LABEL, GROUPS, tileLine } from './github-model.ts';

interface GithubTilesProps {
  grouped: Record<GithubInboxGroup, GithubInboxItem[]>;
  value: GithubInboxGroup | null;
  matches?: Record<GithubInboxGroup, number> | null;
  now: number;
  onChange: (group: GithubInboxGroup) => void;
}

function matchLine(count: number): string {
  if (count === 0) return 'No match';
  return count === 1 ? '1 match' : `${count} matches`;
}

const STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export function GithubTiles({ grouped, value, matches = null, now, onChange }: GithubTilesProps) {
  const ref = useRef<HTMLDivElement>(null);
  const index = value ? GROUPS.indexOf(value) : -1;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (event.key in STEPS) {
      const from = index === -1 ? (STEPS[event.key]! > 0 ? -1 : 0) : index;
      next = (from + STEPS[event.key]! + GROUPS.length) % GROUPS.length;
    } else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = GROUPS.length - 1;
    if (next === null) return;
    event.preventDefault();
    onChange(GROUPS[next]!);
    ref.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };
  return (
    <div
      ref={ref}
      className="gh-tiles"
      role="radiogroup"
      aria-label="Pull request groups"
      onKeyDown={onKeyDown}
    >
      {GROUPS.map((group) => {
        const items = grouped[group];
        const found = matches?.[group] ?? null;
        const line = found === null ? tileLine(group, items, now) : matchLine(found);
        const checked = group === value;
        const focusable = checked || (value === null && group === GROUPS[0]);
        const freshCount =
          found === null && group === 'review_requested'
            ? items.filter((item) => item.unseen).length
            : 0;
        const empty = (found ?? items.length) === 0;
        return (
          <button
            key={group}
            type="button"
            role="radio"
            className="gh-tile"
            data-group={group}
            aria-checked={checked}
            aria-label={`${GROUP_LABEL[group]}, ${items.length}, ${line}`}
            data-empty={empty || undefined}
            tabIndex={focusable ? 0 : -1}
            onClick={() => onChange(group)}
          >
            <span className="gh-tile-label">{GROUP_LABEL[group]}</span>
            <span className="gh-count">{items.length}</span>
            {found !== null && <span className="gh-tile-line">{line}</span>}
            {freshCount > 0 && (
              <span className="gh-tile-line fresh">
                <i className="gh-dot" aria-hidden="true" />
                {freshCount} new
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
