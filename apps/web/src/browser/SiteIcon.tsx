import './site-icon.css';
import { useState, type ReactNode } from 'react';
import type { BrowserProfile } from '@spark-outpost/contracts';
import { SpinnerIcon } from '../ui/icons.tsx';
import { useSiteIcon } from './site-icons.ts';

interface SiteIconProps {
  profile: BrowserProfile | null;
  url: string;
  label: string;
  loading?: boolean;
  fallback?: ReactNode;
}

export function initialOf(label: string): string {
  return (label.trim()[0] ?? '?').toUpperCase();
}

export function SiteIcon({ profile, url, label, loading = false, fallback }: SiteIconProps) {
  const icon = useSiteIcon(profile, url);
  const [broken, setBroken] = useState<string | null>(null);
  if (loading) {
    return (
      <span className="site-icon" aria-hidden="true">
        <SpinnerIcon />
      </span>
    );
  }
  if (icon && icon !== broken) {
    return (
      <span className="site-icon" aria-hidden="true">
        <img src={icon} alt="" draggable={false} onError={() => setBroken(icon)} />
      </span>
    );
  }
  if (fallback === null) return null;
  return (
    <span className={fallback === undefined ? 'site-icon tile' : 'site-icon'} aria-hidden="true">
      {fallback ?? initialOf(label)}
    </span>
  );
}
