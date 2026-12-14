import '../conversations/chat-menu.css';
import { useState, type RefObject } from 'react';
import { MenuItem, MenuShell, type MenuAnchor } from '../conversations/MenuShell.tsx';
import {
  BookIcon,
  DotsIcon,
  FolderIcon,
  PinIcon,
  ResumeIcon,
  SlidersIcon,
  SparkleIcon,
} from '../ui/icons.tsx';
import { skillCountLabel } from './folder-model.ts';

export type SparkView = 'home' | 'setup' | 'skills' | 'files' | 'memory';
export type SparkEditor = Exclude<SparkView, 'home'>;

export const EDITOR_LABELS: Record<SparkEditor, string> = {
  setup: 'Setup',
  skills: 'Instructions and skills',
  files: 'Files',
  memory: 'Memory',
};

const MENU_GAP = 4;

function fileCountLabel(count: number): string {
  return count === 1 ? '1 file' : `${count} files`;
}

function lineCountLabel(count: number): string {
  return count === 1 ? '1 line' : `${count} lines`;
}

interface SparkMenuProps {
  name: string;
  buttonRef: RefObject<HTMLButtonElement | null>;
  skills: number | undefined;
  files: number | undefined;
  memory: { lines: number | undefined } | null;
  canTry: boolean;
  trying: boolean;
  chatOpen: boolean;
  onEditor: (editor: SparkEditor) => void;
  onTry: () => void;
  onChat: () => void;
}

export function SparkMenu({
  name,
  buttonRef,
  skills,
  files,
  memory,
  canTry,
  trying,
  chatOpen,
  onEditor,
  onTry,
  onChat,
}: SparkMenuProps) {
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const label = `More for ${name}`;
  const dismiss = () => setAnchor(null);
  const close = () => {
    dismiss();
    buttonRef.current?.focus();
  };
  const open = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setAnchor({
      x: rect.left,
      y: rect.bottom + MENU_GAP,
      above: rect.top - MENU_GAP,
      focusBack: buttonRef.current,
    });
  };
  const pick = (act: () => void) => () => {
    dismiss();
    act();
  };
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="btn line sm spk-more"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={() => (anchor ? close() : open())}
      >
        <DotsIcon />
      </button>
      {anchor && (
        <MenuShell anchor={anchor} label={label} page="main" trigger={buttonRef} onClose={close}>
          <MenuItem
            icon={<SlidersIcon />}
            label={EDITOR_LABELS.setup}
            onSelect={pick(() => onEditor('setup'))}
          />
          <MenuItem
            icon={<BookIcon />}
            label={EDITOR_LABELS.skills}
            {...(skills === undefined ? {} : { detail: skillCountLabel(skills) })}
            onSelect={pick(() => onEditor('skills'))}
          />
          <MenuItem
            icon={<FolderIcon />}
            label={EDITOR_LABELS.files}
            {...(files === undefined ? {} : { detail: fileCountLabel(files) })}
            onSelect={pick(() => onEditor('files'))}
          />
          {memory && (
            <MenuItem
              icon={<PinIcon />}
              label={EDITOR_LABELS.memory}
              {...(memory.lines === undefined ? {} : { detail: lineCountLabel(memory.lines) })}
              onSelect={pick(() => onEditor('memory'))}
            />
          )}
          <hr />
          {canTry && (
            <MenuItem
              icon={<ResumeIcon />}
              label={trying ? 'Close Try it' : 'Try it'}
              onSelect={() => {
                close();
                onTry();
              }}
            />
          )}
          <MenuItem
            icon={<SparkleIcon />}
            label={chatOpen ? 'Close Ask an agent' : 'Ask an agent'}
            onSelect={() => {
              close();
              onChat();
            }}
          />
        </MenuShell>
      )}
    </>
  );
}
