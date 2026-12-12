import { useEffect, useRef } from 'react';
import { requestSettings } from '../settings/settings-request.ts';
import { openSparksPage } from '../sparks-page/sparks-route.ts';
import { XIcon } from '../ui/icons.tsx';
import { ReviewSettings } from './ReviewSettings.tsx';

export const SETTINGS_PANEL_ID = 'rv-settings-panel';

export function ReviewSettingsPanel({ onClose }: { onClose: () => void }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titleRef.current?.focus();
  }, []);
  return (
    <aside id={SETTINGS_PANEL_ID} className="rv-insp" aria-labelledby="rv-settings-title">
      <header className="rv-insp-head">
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
      <ReviewSettings
        onOpenSparks={() => {
          onClose();
          openSparksPage();
        }}
      />
      <button
        type="button"
        className="btn line sm rv-insp-more"
        onClick={() => {
          onClose();
          requestSettings('pulls');
        }}
      >
        All GitHub settings…
      </button>
    </aside>
  );
}
