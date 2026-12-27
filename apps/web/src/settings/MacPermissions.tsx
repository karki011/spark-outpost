import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BlobScout } from '../brand/BlobScout.tsx';
import { desktopMacControl, sparkDesktop } from '../desktop/desktop-bridge.ts';
import { CheckIcon, ExternalLinkIcon, EyeIcon, FolderIcon, ShieldIcon } from '../ui/icons.tsx';
import { desktopSpeech } from '../voice/speech-bridge.ts';
import { fullDiskAccessQuery } from './full-disk-access-status.ts';
import { useOpenFullDiskAccess } from './use-open-full-disk-access.ts';
import { macControlHelperMissing, useMacControlStatus } from './mac-control-status.ts';
import './mac-permissions.css';

type Pane = 'Accessibility' | 'Screen Recording' | 'Full Disk Access';

export function MacPermissions({
  screen,
  enabled,
}: {
  screen: boolean | undefined;
  enabled: boolean;
}) {
  const access = useMacControlStatus();
  const disk = useQuery(fullDiskAccessQuery);
  const openDisk = useOpenFullDiskAccess();
  const speech = desktopSpeech();
  const mac = desktopMacControl();
  const [pane, setPane] = useState<Pane | null>(null);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Pane | null>(null);
  const missing = macControlHelperMissing(access.data);
  const ready = access.data?.trusted && !missing;
  const granted = disk.data?.status === 'granted';
  async function open(target: Pane, prompt = false) {
    if (busy) return;
    setError(null);
    setBusy(true);
    setPane(target);
    try {
      if (target === 'Accessibility' && mac) {
        const current = await mac.status();
        if (!current?.trusted) {
          if (prompt) {
            await mac.prompt();
            setAsked(true);
          } else await mac.openSettings();
        }
        await access.refetch();
      } else if (target === 'Screen Recording') await speech?.openSettings('screen');
      else if (target === 'Full Disk Access') await openDisk();
    } catch {
      setError(target);
    } finally {
      setBusy(false);
    }
  }
  function row(name: Pane, allowed: boolean | undefined, description: string) {
    const ax = name === 'Accessibility';
    const Icon = ax ? ShieldIcon : name === 'Screen Recording' ? EyeIcon : FolderIcon;
    const checking = ax && access.isPending;
    const unavailable = ax && missing;
    const failed = error === name || (ax && access.isError);
    const guiding = pane === name && !allowed && !failed && !unavailable;
    return (
      <section className="mac-perm-row" aria-label={name}>
        <div className="mac-perm-icon">
          <Icon />
        </div>
        <div className="mac-perm-copy">
          <strong>{name}</strong>
          {ax && !allowed && !checking && !unavailable && <small>Not yet</small>}
          <p>{unavailable ? 'Mac control is unavailable in this build.' : description}</p>
        </div>
        <div className="mac-perm-actions">
          {allowed ? (
            <span className="mac-perm-ok">
              <CheckIcon />
              Allowed
            </span>
          ) : (
            !unavailable && (
              <>
                {ax && !asked && (
                  <button
                    type="button"
                    disabled={busy || checking}
                    className="btn primary sm"
                    onClick={() => void open(name, true)}
                  >
                    {checking ? 'Checking…' : 'Ask macOS'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn sm"
                  disabled={busy || checking}
                  aria-label={'Open ' + name + ' settings'}
                  title={'Open ' + name + ' settings'}
                  onClick={() => void open(name)}
                >
                  {(!ax || asked) && 'Open Settings'}
                  <ExternalLinkIcon />
                </button>
              </>
            )
          )}
        </div>
        {failed && !allowed && (
          <p role="alert">
            Couldn't check access. Open Privacy &amp; Security in System Settings and check {name}.
          </p>
        )}
        {guiding && (
          <div className="mac-perm-guide" role="status">
            <div>
              System Settings <span aria-hidden="true">›</span> Privacy &amp; Security{' '}
              <span aria-hidden="true">›</span> {name}
            </div>
            <div className="mac-perm-example" aria-hidden="true">
              <BlobScout size={23} />
              Spark Outpost <i />
            </div>
            Turn on Spark Outpost in System Settings. We’ll check when you return.
          </div>
        )}
      </section>
    );
  }
  return (
    <div className="mac-permissions">
      {row(
        'Accessibility',
        ready,
        enabled
          ? 'Open apps by voice and use buttons and menus you approve.'
          : 'Needed to control apps when Mac control is on.',
      )}
      {speech &&
        screen !== undefined &&
        row(
          'Screen Recording',
          screen,
          'Optional for visual questions with Screen awareness in Voice.',
        )}
      {sparkDesktop()?.privacy &&
        disk.data &&
        disk.data.status !== 'unsupported' &&
        row(
          'Full Disk Access',
          granted,
          'Optional for protected files. You can allow folders individually. Spark’s approval rules still apply.',
        )}
    </div>
  );
}
