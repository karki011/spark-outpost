import type { ReactNode } from 'react';

export function SettingsHero({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  children?: ReactNode;
}) {
  return (
    <span className="eight-hero">
      <svg className="landscape" viewBox="0 0 250 90" fill="currentColor" aria-hidden="true">
        <circle cx="172" cy="32" r="18" opacity=".14" />
        <path d="M0 85 62 52 78 60 128 19 195 71 222 44 250 61V90H0Z" opacity=".12" />
        <path d="m108 35 20-16 21 16-13-5-7 5-6-6z" opacity=".36" />
        <path d="M43 90 117 60 164 70 209 49 250 71V90Z" opacity=".18" />
        <path
          d="M155 85l8-24 8 24h-6v5h-4v-5Zm16-3 6-18 6 18zm52-12 9-32 9 32zM203 77l7-23 7 23z"
          opacity=".4"
        />
      </svg>
      {icon}
      <span>
        <strong>{title}</strong>
        <small>{subtitle}</small>
      </span>
      {children}
    </span>
  );
}
