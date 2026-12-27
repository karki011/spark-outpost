import { useRailTooltip } from './navigation/use-rail-tooltip.ts';
import { sparkDesktop } from '../desktop/desktop-bridge.ts';
import { useConcealed } from '../app-lock/use-app-lock.ts';
import { useEffect, useState } from 'react';
import { BlobScout } from '../brand/BlobScout.tsx';
import { ToastHost } from '../conversations/Toast.tsx';
import { useToast } from '../conversations/use-toast.ts';
import { installMessage, useInstallUpdate } from '../desktop/use-install-update.ts';
import { useUpdateStatus } from '../desktop/use-update-status.ts';
import { requestSettings } from '../settings/settings-request.ts';
import { useReducedMotion } from '../ui/motion.ts';
import { previewUpdatedText, shownFill, updateBlobView } from './update-blob-state.ts';
import '../desktop/updates.css';

const ANNOUNCED_KEY = 'spark.update-announced';
const CELEBRATED_KEY = 'spark.update-celebrated';
const HOP_EVERY_MS = 14_000;
const HOP_FOR_MS = 1_200;
const CELEBRATE_FOR_MS = 8_000;

function announcedVersion(): string | null {
  try {
    return localStorage.getItem(ANNOUNCED_KEY);
  } catch {
    return null;
  }
}

function rememberAnnounced(version: string): void {
  try {
    localStorage.setItem(ANNOUNCED_KEY, version);
  } catch {
    return;
  }
}

function celebratedVersion(): string | null {
  try {
    return sessionStorage.getItem(CELEBRATED_KEY);
  } catch {
    return null;
  }
}

function rememberCelebrated(version: string): void {
  try {
    sessionStorage.setItem(CELEBRATED_KEY, version);
  } catch {
    return;
  }
}

function useCelebration(version: string | null, show: (toast: { text: string }) => void) {
  const [celebratingFor, setCelebratingFor] = useState<string | null>(null);
  useEffect(() => {
    if (!version || celebratedVersion() === version) return;
    const start = setTimeout(() => {
      rememberCelebrated(version);
      show({ text: previewUpdatedText(version) });
      setCelebratingFor(version);
    }, 0);
    const stop = setTimeout(() => setCelebratingFor(null), CELEBRATE_FOR_MS);
    return () => {
      clearTimeout(start);
      clearTimeout(stop);
    };
  }, [version, show]);
  return {
    celebrating: celebratingFor !== null && celebratingFor === version,
    stopCelebrating: () => setCelebratingFor(null),
  };
}

function useOccasionalHop(enabled: boolean): boolean {
  const [hopping, setHopping] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let stop: ReturnType<typeof setTimeout> | undefined;
    const every = setInterval(() => {
      setHopping(true);
      stop = setTimeout(() => setHopping(false), HOP_FOR_MS);
    }, HOP_EVERY_MS);
    return () => {
      clearInterval(every);
      clearTimeout(stop);
      setHopping(false);
    };
  }, [enabled]);
  return hopping;
}

function openDialog(el: HTMLDialogElement | null) {
  if (!el) return;
  el.showModal();
  return () => el.close();
}
export function UpdateBlob() {
  const status = useUpdateStatus() ?? null;
  const [opened, setOpened] = useState<string | null>(null);
  const concealed = useConcealed();
  const reduced = useReducedMotion();
  const toaster = useToast();
  const install = useInstallUpdate();
  const { show } = toaster;
  const { celebrating, stopCelebrating } = useCelebration(status?.previewUpdatedTo ?? null, show);
  const view = updateBlobView(status, celebrating);
  const offering = view?.step === 'available' || view?.step === 'ready';
  const hopping = useOccasionalHop(offering && !reduced);
  const { triggerProps, tooltip } = useRailTooltip(
    view?.step === 'ready' && !status?.error
      ? 'Restart to update Spark Outpost'
      : view?.description,
  );
  const readyVersion = status?.phase === 'ready' ? status.availableVersion : null;
  const fill = shownFill(view?.fill ?? null, reduced);

  useEffect(() => {
    if (!readyVersion || announcedVersion() === readyVersion) return;
    rememberAnnounced(readyVersion);
    show({
      text: `Spark Outpost ${readyVersion} is ready. Select Restart above More to review the update.`,
    });
  }, [readyVersion, show]);

  const key = concealed || !view ? null : view.step + ':' + status?.availableVersion;
  if (opened && opened !== key) setOpened(null);

  const getLatest = async () => {
    setOpened(null);
    if (view?.step === 'waiting') {
      const cancelled = await sparkDesktop()?.updates.cancelRestart();
      show({ text: cancelled ? 'Restart cancelled.' : 'The restart can no longer be cancelled.' });
      return;
    }
    if (view?.step === 'updated') {
      stopCelebrating();
      requestSettings('updates');
      return;
    }
    const message = installMessage(await install());
    if (message) show({ text: message });
  };

  return (
    <>
      {view && (
        <button
          type="button"
          className={`nav-control upd-blob ${view.step}${hopping ? ' nudge' : ''}`}
          aria-label={view.description}
          aria-busy={view.step === 'downloading' || view.step === 'installing'}
          data-fill={fill ?? undefined}
          disabled={view.step === 'installing'}
          aria-haspopup={view.step === 'updated' ? undefined : 'dialog'}
          onClick={() => (view.step === 'updated' ? void getLatest() : setOpened(key))}
          {...triggerProps}
        >
          <span className="upd-blob-art">
            <BlobScout size={33} mood={view.mood} fill={fill} />
            {view.step === 'ready' && <i className="upd-blob-dot" aria-hidden="true" />}
          </span>
          {view.label}
        </button>
      )}
      {view && opened && opened === key && (
        <dialog
          ref={openDialog}
          aria-modal="true"
          onClose={(event) => {
            if (!event.currentTarget.open) setOpened(null);
          }}
          className="scout-update"
          aria-label="Spark Outpost update"
        >
          <header>
            <BlobScout size={40} mood={view.mood} fill={fill} />
            <strong>Spark Outpost · {status?.channel === 'beta' ? 'Beta' : 'Stable'}</strong>
          </header>
          <h2>
            {view.step === 'waiting'
              ? 'Waiting for active sessions to finish'
              : view.step === 'ready'
                ? 'Restart to update Spark Outpost'
                : view.step === 'available'
                  ? 'Download the latest update'
                  : view.description}
          </h2>
          <p>
            {view.step === 'waiting'
              ? 'Spark will restart when work finishes. You can cancel the scheduled restart.'
              : view.step === 'downloading'
                ? 'Spark will restart when the download and any running work finish.'
                : `Version ${status?.availableVersion} will install and restart Spark as soon as there’s no running work.`}
          </p>
          {view.step === 'ready' && status?.error && <p role="alert">{status.error}</p>}
          <footer>
            <button type="button" className="btn" onClick={() => setOpened(null)}>
              Close
            </button>
            {view.step !== 'downloading' && (
              <button type="button" className="btn primary" onClick={() => void getLatest()}>
                {view.step === 'waiting'
                  ? 'Cancel restart'
                  : view.step === 'available'
                    ? 'Download'
                    : 'Restart when idle'}
              </button>
            )}
          </footer>
        </dialog>
      )}
      {tooltip}
      <ToastHost toaster={toaster} />
    </>
  );
}
