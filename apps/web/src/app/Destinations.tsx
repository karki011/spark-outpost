import type { ReactNode } from 'react';
import { BOOK_PATH, CALENDAR_PATH } from '../ui/icons.tsx';
import { ICON, SPARKS_ICON, REMOTE_ICON, THREADS_ICON } from './navigation-icons.tsx';
import './navigation-controls.css';

export type AppView =
  | 'home'
  | 'chats'
  | 'threads'
  | 'browser'
  | 'today'
  | 'analytics'
  | 'tickets'
  | 'github'
  | 'sparks'
  | 'spark-run'
  | 'memory'
  | 'map'
  | 'docs'
  | 'phone';

export const VIEWS: { id: AppView; label: string; icon: ReactNode }[] = [
  {
    id: 'home',
    label: 'Home',
    icon: (
      <svg {...ICON}>
        <path d="M3 11 12 4l9 7v8a2 2 0 0 1-2 2h-4v-6H9v6H5a2 2 0 0 1-2-2z" />
      </svg>
    ),
  },
  {
    id: 'chats',
    label: 'Camps',
    icon: (
      <svg {...ICON}>
        <circle cx="4" cy="4" r="2" />
        <path d="m14 5 3-3 3 3m-6 5 3-3 3 3M17 14V2" />
        <path d="M17 14H7l-5 8h20ZM8 14v8m1-8 5 8" />
      </svg>
    ),
  },
  {
    id: 'browser',
    label: 'Browser',
    icon: (
      <svg {...ICON}>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18" />
      </svg>
    ),
  },
  {
    id: 'today',
    label: 'Today',
    icon: (
      <svg {...ICON}>
        <path d={CALENDAR_PATH} />
      </svg>
    ),
  },
  {
    id: 'analytics',
    label: 'Analytics',
    icon: (
      <svg {...ICON}>
        <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
      </svg>
    ),
  },
  {
    id: 'tickets',
    label: 'Tickets',
    icon: (
      <svg {...ICON}>
        <path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z" />
        <path d="M10 9v6" />
      </svg>
    ),
  },
  {
    id: 'github',
    label: 'GitHub',
    icon: (
      <svg {...ICON}>
        <circle cx="6" cy="5.5" r="2.2" />
        <circle cx="6" cy="18.5" r="2.2" />
        <circle cx="18" cy="18.5" r="2.2" />
        <path d="M6 7.7v8.6M18 16.3V10a3 3 0 0 0-3-3h-4" />
        <path d="m13 4.5-2.5 2.5L13 9.5" />
      </svg>
    ),
  },
  {
    id: 'sparks',
    label: 'Sparks',
    icon: SPARKS_ICON,
  },
  {
    id: 'spark-run',
    label: 'Spark Run',
    icon: (
      <svg {...ICON}>
        <circle cx="5" cy="6" r="1.4" fill="currentColor" />
        <circle cx="5" cy="12" r="1.4" fill="currentColor" />
        <circle cx="5" cy="18" r="1.4" fill="currentColor" />
        <path d="M10 6h10M10 12h10M10 18h7" />
      </svg>
    ),
  },
  {
    id: 'memory',
    label: 'Memory',
    icon: (
      <svg {...ICON}>
        <path d={BOOK_PATH} />
      </svg>
    ),
  },
  {
    id: 'map',
    label: 'Map',
    icon: (
      <svg {...ICON}>
        <path d="m5 18 5-9 7 3 2-7" />
        <circle cx="5" cy="18" r="1.8" fill="currentColor" />
        <circle cx="10" cy="9" r="1.8" fill="currentColor" />
        <circle cx="17" cy="12" r="2.2" fill="currentColor" />
        <circle cx="19" cy="5" r="1.4" fill="currentColor" />
      </svg>
    ),
  },
  {
    id: 'docs',
    label: 'Docs',
    icon: (
      <svg {...ICON}>
        <path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5v-15Z" />
        <path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19M9 7h6M9 10.5h4" />
      </svg>
    ),
  },
  { id: 'phone', label: 'Remote control', icon: REMOTE_ICON },
  { id: 'threads', label: 'Lookout', icon: THREADS_ICON },
];
