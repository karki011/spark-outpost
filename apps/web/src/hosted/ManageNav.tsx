import type { ReactNode } from 'react';
import { CloudIcon, KeyIcon } from '../ui/icons.tsx';

export type ManageSection = 'runs' | 'providers';

const SECTIONS: readonly { id: ManageSection; label: string; icon: ReactNode }[] = [
  { id: 'runs', label: 'Runs', icon: <CloudIcon /> },
  { id: 'providers', label: 'AI providers', icon: <KeyIcon /> },
];

interface ManageNavProps {
  sparkName: string;
  role: string;
  value: ManageSection;
  onChange: (section: ManageSection) => void;
}

export function ManageNav({ sparkName, role, value, onChange }: ManageNavProps) {
  return (
    <nav className="hm-nav" aria-label={`Manage ${sparkName}`}>
      <div className="hm-who">
        <span className="hm-spark">{sparkName}</span>
        <span className="hm-role">{role}</span>
      </div>
      <ul className="hm-items">
        {SECTIONS.map((section) => (
          <li key={section.id}>
            <button
              type="button"
              className="hm-item"
              aria-current={section.id === value ? 'page' : undefined}
              onClick={() => onChange(section.id)}
            >
              {section.icon}
              <span>{section.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
