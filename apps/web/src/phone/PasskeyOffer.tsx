import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createSetupApi, setupKey } from '../api/setup.ts';
import { usePanelAnchor } from '../app/connection/use-panel-anchor.ts';
import { useSparkPaused } from '../app/pause/use-spark-pause.ts';
import { XIcon } from '../ui/icons.tsx';
import { dismissPasskeyOffer, passkeyOfferDismissed } from './passkey-offer-store.ts';
import { passkeysSupported } from './passkey-browser.ts';
import { createPhoneApi, phoneKeys } from './phone-api.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import { usePlaceApi } from '../places/PlaceScope.tsx';
import { passkeyPurpose, PASSKEY_SAVE, PASSKEY_SAVED } from './phone-copy.ts';
import { useRemoteClient } from './use-remote-client.ts';
import { useSavePasskey } from './use-save-passkey.ts';
import './passkey-offer.css';

const phoneApi = apiFor(LOCAL_CONNECTION, createPhoneApi);

function Offer({ onDismiss }: { onDismiss: () => void }) {
  const passkeys = useQuery({ queryKey: phoneKeys.passkeys, queryFn: phoneApi.passkeys });
  const save = useSavePasskey();
  const anchor = usePanelAnchor();
  if (!save.isSuccess && passkeys.data?.length !== 0) return null;
  return (
    <aside className="passkey-offer" aria-label="Passkey for this device" style={anchor}>
      {save.isSuccess ? (
        <p role="status">{PASSKEY_SAVED}</p>
      ) : (
        <p>
          <button
            type="button"
            className="passkey-offer-save"
            disabled={save.isPending}
            onClick={() => save.mutate(undefined, { onSuccess: dismissPasskeyOffer })}
          >
            {PASSKEY_SAVE}
          </button>
          . {passkeyPurpose()}
          {save.error && (
            <span className="passkey-offer-problem" role="alert">
              {' '}
              {save.error.message}
            </span>
          )}
        </p>
      )}
      <button
        type="button"
        className="passkey-offer-close"
        aria-label="Dismiss"
        onClick={onDismiss}
      >
        <XIcon />
      </button>
    </aside>
  );
}

export function PasskeyOffer() {
  const [dismissed, setDismissed] = useState(passkeyOfferDismissed);
  const phone = useRemoteClient();
  const setupApi = usePlaceApi(createSetupApi);
  const setup = useQuery({ queryKey: setupKey, queryFn: setupApi.get, retry: false });
  const sparkPaused = useSparkPaused();
  const otherNoticeShowing = setup.data?.profile.defaultLevelNotice === true || sparkPaused;
  if (dismissed || otherNoticeShowing || !phone.remote) return null;
  if (!phone.allows('passkeys') || !passkeysSupported()) return null;
  return (
    <Offer
      onDismiss={() => {
        dismissPasskeyOffer();
        setDismissed(true);
      }}
    />
  );
}
