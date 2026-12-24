import { Suspense, type ComponentType } from 'react';
import type { AppView } from './Destinations.tsx';
import { BrowserView, MemoryPage, PageWait, SparkRunPage } from './lazy-views.tsx';

interface ChatLinkPage {
  label: string;
  Page: ComponentType<{ onOpenChat: (conversationId: string) => void }>;
}

const PAGES: Partial<Record<AppView, ChatLinkPage>> = {
  browser: { label: 'Browser', Page: BrowserView },
  'spark-run': { label: 'Spark Run', Page: SparkRunPage },
  memory: { label: 'Memory', Page: MemoryPage },
};

interface ChatLinkPagesProps {
  view: AppView;
  onOpenChat: (conversationId: string) => void;
}

export function ChatLinkPages({ view, onOpenChat }: ChatLinkPagesProps) {
  const shown = PAGES[view];
  if (!shown) return null;
  return (
    <Suspense key={view} fallback={<PageWait label={shown.label} />}>
      <shown.Page onOpenChat={onOpenChat} />
    </Suspense>
  );
}
