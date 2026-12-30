import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { createSetupApi, setupKey } from '../api/setup.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { PullRequestSettings } from '../settings/PullRequestSettings.tsx';
import { PullRequestMode } from '../settings/PullRequestMode.tsx';
import { openSparksPage } from '../sparks-page/sparks-route.ts';
import { GearIcon, XIcon } from '../ui/icons.tsx';
import { QueryWait } from '../ui/loading/QueryWait.tsx';
import { Skeleton } from '../ui/loading/Skeleton.tsx';
import { PageTabs } from '../ui/PageTabs.tsx';
import type { GithubSettingsTab } from './github-settings-request.ts';
import { ReviewSettings } from './ReviewSettings.tsx';

export const SETTINGS_PANEL_ID = 'rv-settings-panel';

const tabs: readonly { id: GithubSettingsTab; label: string }[] = [
  { id: 'incoming', label: 'Incoming reviews' },
  { id: 'own', label: 'Your pull requests' },
];

interface ReviewSettingsPanelProps {
  tab: GithubSettingsTab;
  onTab: (tab: GithubSettingsTab) => void;
  onClose: () => void;
}

function OwnPullSettings() {
  const setupApi = usePlaceApi(createSetupApi);
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get, staleTime: 60_000 });
  if (!setup.data) {
    return (
      <QueryWait query={setup} what="your pull request settings">
        <Skeleton label="Loading pull request settings" shape="lines" rows={5} />
      </QueryWait>
    );
  }
  return (
    <>
      <PullRequestMode profile={setup.data.profile} />
      <PullRequestSettings profile={setup.data.profile} />
    </>
  );
}

export function ReviewSettingsPanel({ tab, onTab, onClose }: ReviewSettingsPanelProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titleRef.current?.focus();
  }, []);
  return (
    <aside id={SETTINGS_PANEL_ID} className="rv-insp" aria-labelledby="rv-settings-title">
      <header className="rv-insp-head">
        <GearIcon />
        <h2 id="rv-settings-title" ref={titleRef} tabIndex={-1}>
          GitHub settings
        </h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close GitHub settings"
          title="Close GitHub settings · Esc"
          onClick={onClose}
        >
          <XIcon />
        </button>
      </header>
      <PageTabs
        ariaLabel="GitHub settings sections"
        idBase={SETTINGS_PANEL_ID}
        options={tabs}
        value={tab}
        onChange={(id) => onTab(id === 'own' ? 'own' : 'incoming')}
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
        <button type="button" className="btn line sm" onClick={onClose}>
          Done
        </button>
      </footer>
    </aside>
  );
}
