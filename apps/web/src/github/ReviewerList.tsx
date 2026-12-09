import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { TeammateFace as Face } from '@spark-outpost/contracts';
import { TeammateFace } from '../teammates/TeammateFace.tsx';
import { TickIcon } from '../ui/icons.tsx';
import {
  NO_REVIEWER_KEY,
  reviewerKey,
  type ReviewerGroups,
  type ReviewerOption,
} from './auto-review-model.ts';

interface ReviewerListProps {
  groups: ReviewerGroups;
  value: string;
  describedBy: string;
  focusOnMount?: boolean;
  onPick: (reviewer: ReviewerOption | null) => void;
}

const STEPS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const options = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')];
  if (options.length === 0) return;
  const index = options.indexOf(document.activeElement as HTMLElement);
  let next: number | null = null;
  if (event.key in STEPS) next = (index + STEPS[event.key]! + options.length) % options.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = options.length - 1;
  if (next === null) return;
  event.preventDefault();
  options[next]?.focus();
}

interface OptionProps {
  optionKey: string;
  active: boolean;
  onActive: (key: string) => void;
  label: string;
  detail?: string | undefined;
  faces?: readonly Face[] | undefined;
  selected: boolean;
  onPick: () => void;
}

function Faces({ faces }: { faces: readonly Face[] }) {
  return (
    <span className="ar-faces" aria-hidden="true">
      {faces.map((face, index) => (
        <TeammateFace key={index} face={face} size={18} />
      ))}
    </span>
  );
}

function Option({
  optionKey,
  active,
  onActive,
  label,
  detail,
  faces,
  selected,
  onPick,
}: OptionProps) {
  return (
    <div
      role="option"
      className="ar-option"
      aria-selected={selected}
      tabIndex={active ? 0 : -1}
      onFocus={() => onActive(optionKey)}
      onClick={onPick}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        onPick();
      }}
    >
      {faces && faces.length > 0 && <Faces faces={faces} />}
      <span className="ar-option-name">
        {label}
        {detail && <small>{detail}</small>}
      </span>
      {selected && <TickIcon />}
    </div>
  );
}

function Group({
  title,
  options,
  value,
  active,
  onActive,
  onPick,
}: {
  title: string;
  options: readonly ReviewerOption[];
  value: string;
  active: string;
  onActive: (key: string) => void;
  onPick: (reviewer: ReviewerOption) => void;
}) {
  const titleId = useId();
  if (options.length === 0) return null;
  return (
    <div role="group" aria-labelledby={titleId}>
      <div id={titleId} className="ar-group">
        {title}
      </div>
      {options.map((option) => (
        <Option
          key={reviewerKey(option)}
          optionKey={reviewerKey(option)}
          active={reviewerKey(option) === active}
          onActive={onActive}
          label={option.name}
          detail={option.detail}
          faces={option.faces}
          selected={reviewerKey(option) === value}
          onPick={() => onPick(option)}
        />
      ))}
    </div>
  );
}

export function ReviewerList({
  groups,
  value,
  describedBy,
  focusOnMount = false,
  onPick,
}: ReviewerListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(value);
  const [shownValue, setShownValue] = useState(value);
  if (value !== shownValue) {
    setShownValue(value);
    setActive(value);
  }
  useEffect(() => {
    if (focusOnMount) {
      listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    }
  }, [focusOnMount]);
  return (
    <div
      ref={listRef}
      role="listbox"
      className="ar-list"
      aria-label="Review with"
      aria-describedby={describedBy}
      onKeyDown={moveFocus}
    >
      <Option
        optionKey={NO_REVIEWER_KEY}
        active={active === NO_REVIEWER_KEY}
        onActive={setActive}
        label="None"
        selected={value === NO_REVIEWER_KEY}
        onPick={() => onPick(null)}
      />
      <Group
        title="Sparks"
        options={groups.sparks}
        value={value}
        active={active}
        onActive={setActive}
        onPick={onPick}
      />
      <Group
        title="Workflows"
        options={groups.workflows}
        value={value}
        active={active}
        onActive={setActive}
        onPick={onPick}
      />
    </div>
  );
}
