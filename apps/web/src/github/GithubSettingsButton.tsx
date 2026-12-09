import { useEffect, useRef, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { setupApi, setupKey } from '../api/setup.ts';
import { GithubSettingsBody } from '../settings/GithubSection.tsx';
import { requestSettings } from '../settings/settings-request.ts';
import { openSparksPage } from '../sparks-page/sparks-route.ts';
import { GearIcon, PauseIcon, SparkleIcon, XIcon } from '../ui/icons.tsx';
import { statusLabel } from './auto-review-model.ts';
import { useRepoLevelRows } from './use-repo-level-rows.ts';
import { useReviewSettings } from './use-review-settings.ts';

export const SETTINGS_PANEL_ID = 'gh-settings-panel';

function AutoReviewStatus() {
  const { settings } = useReviewSettings();
  const rows = useRepoLevelRows(settings);
  if (!settings) return null;
  const label = statusLabel(settings, rows);
  const on = label !== 'Auto-review off';
  return (
    <span className="ar-status" data-on={on || undefined}>
      {on ? <SparkleIcon /> : <PauseIcon />}
      {label}
    </span>
  );
}

interface GithubSettingsButtonProps {
  open: boolean;
  gearRef: RefObject<HTMLButtonElement | null>;
  onToggle: () => void;
}

export function GithubSettingsButton({ open, gearRef, onToggle }: GithubSettingsButtonProps) {
  return (
    <>
      <AutoReviewStatus />
      <button
        ref={gearRef}
        type="button"
        className="icon-btn"
        aria-label="GitHub settings"
        title="GitHub settings"
        aria-expanded={open}
        aria-controls={open ? SETTINGS_PANEL_ID : undefined}
        data-on={open || undefined}
        onClick={onToggle}
      >
        <GearIcon />
      </button>
    </>
  );
}

export function GithubSettingsPanel({ onClose }: { onClose: () => void }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const profile = useQuery({ queryKey: setupKey, queryFn: setupApi.get }).data?.profile;
  useEffect(() => {
    titleRef.current?.focus();
  }, []);
  return (
    <aside
      id={SETTINGS_PANEL_ID}
      className="gh-detail gh-settings"
      aria-labelledby="gh-settings-title"
    >
      <header className="gh-detail-head">
        <h3 id="gh-settings-title" ref={titleRef} tabIndex={-1}>
          GitHub settings
        </h3>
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
      <div className="gh-settings-body">
        {profile && (
          <GithubSettingsBody
            profile={profile}
            onOpenSparks={() => {
              onClose();
              openSparksPage();
            }}
          />
        )}
      </div>
      <button
        type="button"
        className="btn line sm gh-settings-account"
        onClick={() => {
          onClose();
          requestSettings('tools');
        }}
      >
        GitHub account…
      </button>
    </aside>
  );
}
