import type { ReactNode } from 'react';
import { CloudIcon, KeyIcon, LockIcon } from '../ui/icons.tsx';

export type ManageSection = 'runs' | 'providers' | 'agents';
export type ManageRole = 'admin' | 'member';

interface Section {
  id: ManageSection;
  label: string;
  icon: ReactNode;
  adminOnly: boolean;
}

const SECTIONS: readonly Section[] = [
  { id: 'runs', label: 'Runs', icon: <CloudIcon />, adminOnly: false },
  { id: 'providers', label: 'AI providers', icon: <KeyIcon />, adminOnly: true },
  { id: 'agents', label: 'Agent access', icon: <LockIcon />, adminOnly: false },
];

interface ManageNavProps {
  sparkName: string;
  role: ManageRole;
  value: ManageSection;
  onChange: (section: ManageSection) => void;
}

export function ManageNav({ sparkName, role, value, onChange }: ManageNavProps) {
  const shown = SECTIONS.filter((section) => role === 'admin' || !section.adminOnly);
  return (
    <nav className="hm-nav" aria-label={`Manage ${sparkName}`}>
      <div className="hm-who">
        <span className="hm-spark">{sparkName}</span>
        <span className="hm-role">{role}</span>
      </div>
      <ul className="hm-items">
        {shown.map((section) => (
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
