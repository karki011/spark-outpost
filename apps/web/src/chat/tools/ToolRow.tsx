import type { ReactNode } from 'react';
import { InfoTip } from '../../ui/InfoTip.tsx';
import { WarnIcon } from '../../ui/icons.tsx';
import { useRailGroups } from './ToolsGroupFrame.tsx';

export interface ToolFlag {
  tone: 'warn' | 'bad' | 'quiet';
  word: string;
}

interface ToolRowProps {
  name: string;
  note: string;
  noteId?: string;
  full?: string;
  flag?: ToolFlag | null;
  status?: boolean;
  thisChat?: boolean;
  state?: string;
  children?: ReactNode;
}

export function ToolRow({
  name,
  note,
  noteId,
  full,
  flag = null,
  status = flag !== null,
  thisChat = false,
  state,
  children,
}: ToolRowProps) {
  const rail = useRailGroups();
  if (!rail) {
    return (
      <li data-state={state}>
        <span className="mcppop-text">
          <code>{name}</code>
          <small id={noteId} title={full ?? note} className={status ? 'tools-status' : undefined}>
            {note}
          </small>
        </span>
        {children}
      </li>
    );
  }
  return (
    <li className="crail-tool" data-state={state} data-this-chat={thisChat || undefined}>
      <span className="crail-tool-name">{name}</span>
      {thisChat && <span className="crail-tool-mark" aria-hidden="true" />}
      {flag && (
        <span className={`crail-tool-flag ${flag.tone}`}>
          {flag.tone !== 'quiet' && <WarnIcon />}
          {flag.word}
        </span>
      )}
      <InfoTip topic={name} text={full ?? note} textId={noteId} />
      {children}
    </li>
  );
}
