import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import 'blobatar/motion.css';
import '../../app/base.css';
import '../../ui/controls.css';
import '../../ui/mac-targets.css';
import '../../ui/touch.css';
import { LOCAL_CONNECTION } from '../../places/place-connection.ts';
import { createPlaceQueries } from '../../places/place-queries.ts';
import { followAppearance } from '../../theme/appearance.ts';
import { WorkflowsPanel } from '../WorkflowsPanel.tsx';

const client = createPlaceQueries(LOCAL_CONNECTION, {
  defaultOptions: { queries: { staleTime: 5_000, retry: false, networkMode: 'always' } },
});
followAppearance();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <div className="app">
        <main className="main" aria-label="Workflows">
          <WorkflowsPanel />
        </main>
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
