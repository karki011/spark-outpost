import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { setupApi, setupKey } from '../api/setup.ts';
import { PullRequestSettings } from '../settings/PullRequestSettings.tsx';
import { requestSettings } from '../settings/settings-request.ts';
import { openSparksPage } from '../sparks-page/sparks-route.ts';
import { GearIcon, XIcon } from '../ui/icons.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { PageTabs } from '../ui/PageTabs.tsx';
import { ReviewSettings } from './ReviewSettings.tsx';

export const SETTINGS_PANEL_ID = 'rv-settings-panel';

const tabs = [
  { id: 'incoming', label: 'Incoming reviews' },
  { id: 'own', label: 'Your pull requests' },
];

function OwnPullSettings() {
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get, staleTime: 60_000 });
  if (!setup.data) {
    return (
      <QueryWait query={setup} what="your pull request settings">
        <Skeleton label="Loading pull request settings" shape="lines" rows={5} />
      </QueryWait>
    );
  }
  return <PullRequestSettings profile={setup.data.profile} />;
}

export function ReviewSettingsPanel({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState('incoming');
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titleRef.current?.focus();
  }, []);
  return (
    <aside id={SETTINGS_PANEL_ID} className="rv-insp" aria-labelledby="rv-settings-title">
      <header className="rv-insp-head">
        <GearIcon />
        <h2 id="rv-settings-title" ref={titleRef} tabIndex={-1}>
          Review settings
        </h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close review settings"
          title="Close review settings · Esc"
          onClick={onClose}
        >
          <XIcon />
        </button>
      </header>
      <PageTabs
        ariaLabel="GitHub settings"
        idBase={SETTINGS_PANEL_ID}
        options={tabs}
        value={tab}
        onChange={setTab}
      />
      {tabs.map(({ id }) => (
        <div
          key={id}
          role="tabpanel"
          className="rv-insp-body"
          id={`${SETTINGS_PANEL_ID}-panel-${id}`}
          aria-labelledby={`${SETTINGS_PANEL_ID}-tab-${id}`}
          hidden={tab !== id}
        >
          {id === 'incoming' ? (
            <ReviewSettings
              onOpenSparks={() => {
                onClose();
                openSparksPage();
              }}
            />
          ) : (
            tab === id && <OwnPullSettings />
          )}
        </div>
      ))}
      <footer className="rv-insp-foot">
        <button
          type="button"
          className="btn ghost sm"
          onClick={() => {
            onClose();
            requestSettings('pulls');
          }}
        >
          All GitHub settings…
        </button>
        <button type="button" className="btn line sm" onClick={onClose}>
          Done
        </button>
      </footer>
    </aside>
  );
}
