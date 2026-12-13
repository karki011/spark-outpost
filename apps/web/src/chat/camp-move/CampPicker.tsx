import { useRef, useState } from 'react';
import type { Project } from '@spark-outpost/contracts';
import { CampMoveItems } from '../../conversations/CampMoveItems.tsx';
import { anchorFor } from '../../conversations/menu-anchor.ts';
import { MenuShell, type MenuAnchor } from '../../conversations/MenuShell.tsx';
import type { PickerAction } from '../../ui/ChoicePicker.tsx';
import { CampIcon, ChevronIcon } from '../../ui/icons.tsx';

export const CAMP_PICKER_LABEL = 'Camp';
const PLACEHOLDER = 'Choose a camp';

interface CampPickerProps {
  projects: readonly Project[];
  value: string | null;
  suggested: string | null;
  newCamp: readonly PickerAction[];
  disabled: boolean;
  onChange: (projectId: string) => void;
}

export function CampPicker({
  projects,
  value,
  suggested,
  newCamp,
  disabled,
  onChange,
}: CampPickerProps) {
  const button = useRef<HTMLButtonElement>(null);
  const pressedOpen = useRef(false);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const current = projects.find((project) => project.id === value) ?? null;
  const close = () => {
    setAnchor(null);
    button.current?.focus();
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="field-button camp-picker"
        aria-label={CAMP_PICKER_LABEL}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-disabled={disabled || undefined}
        title={current?.name}
        onPointerDown={(event) => {
          pressedOpen.current = event.currentTarget.getAttribute('aria-expanded') === 'true';
        }}
        onPointerCancel={() => {
          pressedOpen.current = false;
        }}
        onPointerLeave={() => {
          pressedOpen.current = false;
        }}
        onClick={(event) => {
          const closedByPress = pressedOpen.current && event.detail > 0;
          pressedOpen.current = false;
          if (disabled || closedByPress) return;
          setAnchor(anchor ? null : anchorFor(event.currentTarget, null));
        }}
      >
        <span className="field-value">
          {current && <CampIcon />}
          <span className="camp-picker-name">{current?.name ?? PLACEHOLDER}</span>
        </span>
        <ChevronIcon />
      </button>
      {anchor && (
        <MenuShell anchor={anchor} label={CAMP_PICKER_LABEL} page="camp" onClose={close}>
          <CampMoveItems
            projects={projects}
            current={value}
            suggested={suggested}
            offerNoCamp={false}
            newCamp={newCamp.map((action) => ({
              ...action,
              onSelect: () => {
                close();
                action.onSelect();
              },
            }))}
            onMove={(projectId) => {
              close();
              if (projectId) onChange(projectId);
            }}
          />
        </MenuShell>
      )}
    </>
  );
}
