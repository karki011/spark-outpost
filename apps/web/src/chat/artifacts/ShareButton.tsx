import { useEffect, useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  type ArtifactShareDays,
  type ArtifactShareService,
  type SharedPageLink,
} from '@spark-outpost/contracts';
import { ApiError } from '../../api/client.ts';
import { currentShareTheme } from './share-theme.ts';
import { usePaneRemote } from '../../phone/use-pane-remote.ts';
import { usePlaceConnection } from '../../places/PlaceScope.tsx';
import { useTooltip } from '../../ui/Tooltip.tsx';
import { CheckIcon, ExternalLinkIcon } from '../../ui/icons.tsx';
import { openCloudflareCard } from '../../cloudflare/cloudflare-open.ts';
import { ShareConfirmSheet, ShareConnectSheet, SharedSheet } from './ShareSheets.tsx';

interface ShareStatus<T extends SharedPageLink> {
  available: boolean;
  service: ArtifactShareService | null;
  host: string | null;
  days: number[];
  share: T | null;
}

export interface ShareButtonProps<T extends SharedPageLink> {
  path: string;
  queryKey: readonly unknown[];
  shareSchema: z.ZodType<T>;
  offered: boolean;
  title: string;
  lede: string;
  heading: (share: T) => string;
  noun: string;
  plural: string;
  disabledReason?: string | null;
  onOpenChange?: (open: boolean) => void;
}

type Sheet = 'confirm' | 'connect' | 'shared' | null;

const STATUS_STALE_MS = 5 * 60_000;

async function copiedToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function failureText(error: unknown): string {
  return error instanceof Error ? error.message : 'That didn’t work. Try again.';
}

export function ShareButton<T extends SharedPageLink>(props: ShareButtonProps<T>) {
  const { path, queryKey, shareSchema, offered, disabledReason = null } = props;
  const { remote } = usePaneRemote();
  const { request } = usePlaceConnection();
  const client = useQueryClient();
  const reasonId = useId();
  const tip = useTooltip(disabledReason ?? '');
  const [sheet, setSheetState] = useState<Sheet>(null);
  const statusSchema = z.object({
    available: z.boolean(),
    service: z.enum(['own', 'hosted']).nullable(),
    host: z.string().nullable(),
    days: z.array(z.number().int().positive()),
    share: shareSchema.nullable(),
  });
  const status = useQuery({
    queryKey,
    queryFn: () => request(statusSchema, path) as Promise<ShareStatus<T>>,
    enabled: offered,
    staleTime: STATUS_STALE_MS,
  });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [passcode, setPasscode] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const focusOwed = useRef(false);
  const loaded = (offered ? status.data : undefined) ?? null;
  const current = loaded && (!remote || loaded.available || loaded.share) ? loaded : null;
  const visible = current !== null;
  useEffect(() => {
    if (sheet !== null || !visible || !focusOwed.current) return;
    focusOwed.current = false;
    buttonRef.current?.focus();
  }, [sheet, visible]);

  if (!current) return null;
  const { available, share } = current;
  const disabled = disabledReason !== null && share === null;

  const setSheet = (next: Sheet) => {
    setSheetState(next);
    props.onOpenChange?.(next !== null);
  };

  const settle = async (next: T | null) => {
    await client.cancelQueries({ queryKey });
    client.setQueryData<ShareStatus<T>>(queryKey, { ...current, share: next });
  };

  const open = () => setSheet(share ? 'shared' : available ? 'confirm' : 'connect');

  const close = () => {
    setSheet(null);
    setLinkCopied(false);
    setPasscode(null);
    setFailure(null);
    setNotice(null);
    focusOwed.current = true;
  };

  const connect = () => {
    close();
    focusOwed.current = false;
    openCloudflareCard();
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setFailure(null);
    try {
      await work();
    } catch (error) {
      setFailure(failureText(error));
    } finally {
      setBusy(false);
    }
  };

  const created = z.object({ share: shareSchema, passcode: z.string().nullable() });
  const already = z.object({ error: z.string(), share: shareSchema });

  const create = (choice: { expiresInDays: ArtifactShareDays; passcode: boolean }) =>
    run(async () => {
      try {
        const made = await request(created, path, {
          method: 'POST',
          body: JSON.stringify({
            ...choice,
            service: current.service ?? undefined,
            host: current.host ?? undefined,
            theme: currentShareTheme() ?? undefined,
          }),
        });
        await settle(made.share as T);
        setPasscode(made.passcode);
        setLinkCopied(await copiedToClipboard(made.share.url));
      } catch (error) {
        const found = already.safeParse(error instanceof ApiError ? error.body : null);
        if (!found.success) {
          void client.invalidateQueries({ queryKey });
          throw error;
        }
        await settle(found.data.share as T);
        setPasscode(null);
        setNotice(found.data.error);
      }
      setSheet('shared');
    });

  const stop = () =>
    run(async () => {
      await request(z.null(), path, { method: 'DELETE' });
      await settle(null);
      close();
    });

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="btn ghost sm"
        {...(disabled ? tip.triggerProps : {})}
        aria-haspopup="dialog"
        aria-disabled={disabled}
        aria-describedby={disabled ? reasonId : undefined}
        onClick={() => !disabled && open()}
      >
        {share ? <CheckIcon /> : <ExternalLinkIcon />}
        {share ? 'Shared' : 'Share…'}
      </button>
      {disabled && (
        <span id={reasonId} className="sr-only">
          {disabledReason}
        </span>
      )}
      {disabled && tip.tooltip}
      {sheet === 'confirm' && available && (
        <ShareConfirmSheet
          title={props.title}
          lede={props.lede}
          service={current.service}
          host={current.host}
          days={current.days}
          busy={busy}
          failure={failure}
          onCancel={close}
          onConnect={remote ? null : connect}
          onCreate={(choice) => void create(choice)}
        />
      )}
      {(sheet === 'connect' || sheet === 'confirm') && !available && !share && (
        <ShareConnectSheet what={props.plural} onCancel={close} onConnect={connect} />
      )}
      {sheet === 'shared' && share && (
        <SharedSheet
          share={share}
          heading={props.heading(share)}
          noun={props.noun}
          passcode={passcode}
          linkCopied={linkCopied}
          notice={notice}
          canShareAgain={available}
          busy={busy}
          failure={failure}
          onStop={() => void stop()}
          onDone={close}
        />
      )}
    </>
  );
}
