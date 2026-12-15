import { Firefly } from '../brand/ActivityMark.tsx';
import type { CSSProperties, ReactNode } from 'react';
import { CheckIcon, ClockIcon, WarnIcon } from '../ui/icons.tsx';

export const stagger = (index: number) => ({ '--i': index }) as CSSProperties;

interface HomeCardProps {
  id: string;
  title: string;
  count?: number | undefined;
  action?: ReactNode;
  className?: string;
  busy?: boolean;
  children: ReactNode;
}

export function HomeCard({
  id,
  title,
  count,
  action,
  className = '',
  busy,
  children,
}: HomeCardProps) {
  return (
    <section className={`hcard2 ${className}`.trim()} aria-labelledby={id} aria-busy={busy}>
      <div className="hcard2-h">
        <h2 id={id}>
          {title}
          {count !== undefined && (
            <>
              {' '}
              <span className="n">{count}</span>
            </>
          )}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export type StatusTone = 'bad' | 'warn' | 'ok' | 'run' | 'info';

const ICONS: Record<StatusTone, ReactNode> = {
  bad: <WarnIcon />,
  warn: <ClockIcon />,
  ok: <CheckIcon className="" />,
  run: <Firefly />,
  info: <ClockIcon />,
};

export function StatusLabel({ word, tone }: { word: string; tone: StatusTone }) {
  return (
    <span className={`hstat ${tone}`}>
      <span className="hstat-i" aria-hidden="true">
        {ICONS[tone]}
      </span>
      {word}
    </span>
  );
}

interface HomeRowProps {
  label: ReactNode;
  title: string;
  line?: ReactNode;
  trailing?: ReactNode;
  index?: number;
  dim?: boolean;
  onTitle?: { name: string; open: () => void };
  children?: ReactNode;
}

export function HomeRow({
  label,
  title,
  line,
  trailing,
  index = 0,
  dim,
  onTitle,
  children,
}: HomeRowProps) {
  return (
    <li className={dim ? 'hrow dim' : 'hrow'} style={stagger(index)}>
      <span className="hrow-l">{label}</span>
      <span className="hrow-m">
        <b title={title}>
          {onTitle ? (
            <button
              type="button"
              className="hrow-t"
              aria-label={onTitle.name}
              onClick={onTitle.open}
            >
              {title}
            </button>
          ) : (
            title
          )}
        </b>
        {line && <small>{line}</small>}
        {children}
      </span>
      {trailing && <span className="hrow-a">{trailing}</span>}
    </li>
  );
}

interface RowActionProps {
  label: string;
  name?: string;
  quiet?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export function RowAction({ label, name, quiet, disabled, onClick }: RowActionProps) {
  return (
    <button
      type="button"
      className={quiet ? 'btn sm ghost' : 'btn sm line'}
      aria-label={name}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

export function HomeRows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className="hrows" aria-label={label}>
      {children}
    </ul>
  );
}
