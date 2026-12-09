import { useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { setupApi, setupKey } from '../api/setup.ts';
import { GithubSettingsBody } from '../settings/GithubSection.tsx';
import { requestSettings } from '../settings/settings-request.ts';
import { openSparksPage } from '../sparks-page/sparks-route.ts';
import { GearIcon, PauseIcon, SparkleIcon } from '../ui/icons.tsx';
import { ModalFrame } from '../ui/ModalFrame.tsx';
import { statusLabel } from './auto-review-model.ts';
import { useRepoLevelRows } from './use-repo-level-rows.ts';
import { useReviewSettings } from './use-review-settings.ts';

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

function GithubSettingsSheet({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const profile = useQuery({ queryKey: setupKey, queryFn: setupApi.get }).data?.profile;
  const leave = (next: () => void) => {
    onClose();
    next();
  };
  return (
    <ModalFrame
      className="gh-settings"
      labelledBy={titleId}
      onClose={onClose}
      footClassName="gh-settings-foot"
      foot={
        <>
          <button
            type="button"
            className="btn line sm"
            onClick={() => leave(() => requestSettings('tools'))}
          >
            GitHub account…
          </button>
          <span className="gh-sp" />
          <button type="button" className="btn sm" data-autofocus onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <h3 id={titleId} className="gh-settings-title">
        GitHub settings
      </h3>
      <div className="gh-settings-body">
        {profile && (
          <GithubSettingsBody profile={profile} onOpenSparks={() => leave(openSparksPage)} />
        )}
      </div>
    </ModalFrame>
  );
}

export function GithubSettingsButton() {
  const [open, setOpen] = useState(false);
  const gearRef = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    gearRef.current?.focus();
  };
  return (
    <>
      <AutoReviewStatus />
      <button
        ref={gearRef}
        type="button"
        className="icon-btn"
        aria-label="GitHub settings"
        title="GitHub settings"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <GearIcon />
      </button>
      {open && <GithubSettingsSheet onClose={close} />}
    </>
  );
}
