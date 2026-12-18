import { useId, type ReactNode } from 'react';
import { ChevronIcon } from '../ui/icons.tsx';

interface SettingsGroupProps {
  title: string;
  children: ReactNode;
  expanded?: boolean;
}

export function SettingsGroup({ title, children, expanded = false }: SettingsGroupProps) {
  const id = useId();
  return (
    <details className="settings-group" open={expanded}>
      <summary>
        <ChevronIcon />
        <span id={id}>{title}</span>
      </summary>
      <section aria-labelledby={id}>{children}</section>
    </details>
  );
}
