import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { lazy } from 'react';
import type { AppView } from './Destinations.tsx';

const loadAnalytics = () =>
  import('../analytics/Analytics.tsx').then((module) => ({ default: module.Analytics }));
const loadTickets = () =>
  import('../tickets/Tickets.tsx').then((module) => ({ default: module.Tickets }));
const loadReviews = () =>
  import('../reviews/ReviewsPage.tsx').then((module) => ({ default: module.ReviewsPage }));
const loadToday = () =>
  import('../calendar/Today.tsx').then((module) => ({ default: module.Today }));
const loadPhone = () =>
  import('../phone/PhonePage.tsx').then((module) => ({ default: module.PhonePage }));

const loadBrowser = () =>
  import('../browser-view/BrowserView.tsx').then((module) => ({ default: module.BrowserView }));

const loadSparks = () =>
  import('../sparks-page/SparksPage.tsx').then((module) => ({ default: module.SparksPage }));

const loadAllThreads = () =>
  import('../threads/AllThreadsView.tsx').then((module) => ({
    default: module.AllThreadsView,
  }));

const loadSparkRun = () =>
  import('../spark-run/SparkRunPage.tsx').then((module) => ({ default: module.SparkRunPage }));

const loadMemory = () =>
  import('../memory/MemoryPage.tsx').then((module) => ({ default: module.MemoryPage }));

export const Analytics = lazy(loadAnalytics);
export const Tickets = lazy(loadTickets);
export const Phone = lazy(loadPhone);
export const Today = lazy(loadToday);
export const ReviewsPage = lazy(loadReviews);
export const BrowserView = lazy(loadBrowser);
export const SparksPage = lazy(loadSparks);
export const SparkRunPage = lazy(loadSparkRun);
export const MemoryPage = lazy(loadMemory);
export const AllThreadsView = lazy(loadAllThreads);
export const MapPage = lazy(() =>
  import('../map/MapPage.tsx').then((module) => ({ default: module.MapPage })),
);
export const DocsPage = lazy(() =>
  import('../docs/DocsPage.tsx').then((module) => ({ default: module.DocsPage })),
);

export function PageWait({ label }: { label: string }) {
  return (
    <main className="page" aria-label={label} aria-busy="true">
      <Skeleton className="page-preview" label={'Opening ' + label} shape="list" rows={6} />
    </main>
  );
}

const VIEW_LOADERS: Partial<Record<AppView, () => Promise<unknown>>> = {
  analytics: loadAnalytics,
  tickets: loadTickets,
  phone: loadPhone,
  today: loadToday,
  github: loadReviews,
  browser: loadBrowser,
  sparks: loadSparks,
  'spark-run': loadSparkRun,
  memory: loadMemory,
  threads: loadAllThreads,
};

export function preloadView(view: AppView): void {
  void VIEW_LOADERS[view]?.().catch(() => undefined);
}

const loadSettings = () =>
  import('../settings/SettingsDialog.tsx').then((module) => ({
    default: module.SettingsDialog,
  }));

export const SettingsDialog = lazy(loadSettings);

export function preloadSettings(): void {
  void loadSettings().catch(() => undefined);
}

export const Onboarding = lazy(() =>
  import('../onboarding/Onboarding.tsx').then((module) => ({ default: module.Onboarding })),
);
