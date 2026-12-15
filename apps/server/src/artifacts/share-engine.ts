import { randomInt } from 'node:crypto';
import {
  ARTIFACT_SHARE_PASSCODE_ALPHABET,
  ARTIFACT_SHARE_PASSCODE_LENGTH,
  type ArtifactShareDays,
  type ArtifactShareTheme,
} from '@spark-outpost/contracts';
import { withTransaction, type Db, type DbClient, type Queryable } from '../persistence/db.ts';
import { shareSecret, type SecretStore } from '../setup/secrets.ts';
import { newShareKey } from './share-id.ts';
import {
  removeShare,
  sharePageUrl,
  ShareServiceError,
  ShareUnansweredError,
  uploadShare,
  type SharedPage,
  type ShareService,
} from './share-service.ts';
import {
  deleteShare,
  heldShare,
  insertPendingShare,
  liveShareAt,
  lockPendingShare,
  markShareLive,
  removeExpiredShare,
  type ShareKey,
  type StoredShare,
} from './share-store.ts';

export interface StopDeps {
  db: Db;
  secrets: SecretStore;
  service: ShareService;
}

export interface UploadDeps extends StopDeps {
  origin: string;
  uploadKey: string | null;
}

export interface ShareChoice {
  expiresInDays: ArtifactShareDays;
  passcode: boolean;
  theme?: ArtifactShareTheme | undefined;
}

export interface SharePage {
  title: string;
  html: string;
}

export type ShareAuditMethod = 'share' | 'unshare';

export interface ShareSubject<T> {
  key: ShareKey;
  noun: string;
  present: (share: StoredShare) => T;
  page: () => Promise<SharePage>;
  holdIfPresent?: (client: DbClient) => Promise<boolean>;
  audit: (client: DbClient, method: ShareAuditMethod, share: T) => Promise<void>;
}

export class ShareRefusedError extends Error {}

export class AlreadySharedError<T> extends Error {
  constructor(
    readonly share: T,
    noun: string,
  ) {
    super(
      `This ${noun} is already shared. Stop sharing to make a new link with different settings.`,
    );
  }
}

class ShareKeyMissingError extends Error {}

const PENDING_MARGIN_MS = 60 * 60_000;
const DAY_MS = 86_400_000;
const NOT_SAVED = 'The link could not be saved. Try again.';

function goneWhileSharing(noun: string): string {
  return `This ${noun} was deleted while it was being shared, so the link was removed.`;
}

function stillRemoving(noun: string): string {
  return `Spark is still removing an earlier try to share this ${noun}. Try again in a minute.`;
}

function newPasscode(): string {
  const alphabet = ARTIFACT_SHARE_PASSCODE_ALPHABET;
  let code = '';
  for (let index = 0; index < ARTIFACT_SHARE_PASSCODE_LENGTH; index++) {
    code += alphabet[randomInt(alphabet.length)];
  }
  return code;
}

interface TakedownDeps {
  db: Queryable;
  secrets: SecretStore;
  service: ShareService;
}

async function removeRemote(
  deps: TakedownDeps,
  page: SharedPage,
  uploadMayArrive: boolean,
): Promise<void> {
  const token = await deps.secrets.get(shareSecret(page.shareId));
  if (!token) throw new ShareKeyMissingError(`No delete key for shared page ${page.shareId}`);
  const answer = await removeShare(deps.service, page, token);
  if (answer === 'not_found' && uploadMayArrive) {
    throw new ShareServiceError('The share service could not confirm the page is gone.');
  }
}

export async function takeDown(
  deps: TakedownDeps,
  page: SharedPage,
  uploadMayArrive = false,
): Promise<void> {
  await removeRemote(deps, page, uploadMayArrive);
  await deleteShare(deps.db, page.shareId);
  await deps.secrets.delete(shareSecret(page.shareId));
}

export async function takeDownPending(
  deps: TakedownDeps & { db: Db },
  shareId: string,
): Promise<boolean> {
  const claimed = await withTransaction(deps.db, async (client) => {
    const url = await lockPendingShare(client, shareId);
    if (url === null) return false;
    await removeRemote(deps, { shareId, url }, true);
    await deleteShare(client, shareId);
    return true;
  });
  if (claimed) await deps.secrets.delete(shareSecret(shareId));
  return claimed;
}

async function dropExpired(deps: StopDeps, key: ShareKey): Promise<void> {
  const expired = await removeExpiredShare(deps.db, key);
  if (expired) await deps.secrets.delete(shareSecret(expired));
}

async function clearHeld<T>(deps: UploadDeps, subject: ShareSubject<T>): Promise<void> {
  const held = await heldShare(deps.db, subject.key);
  if (!held) return;
  if (held.live) {
    const share = await liveShareAt(deps.db, subject.key);
    if (share) throw new AlreadySharedError(subject.present(share), subject.noun);
    return;
  }
  if (!held.stale) throw new ShareRefusedError(stillRemoving(subject.noun));
  const cleared = await takeDownPending(deps, held.shareId).catch(() => {
    throw new ShareRefusedError(stillRemoving(subject.noun));
  });
  if (!cleared) await clearHeld(deps, subject);
}

async function claim<T>(deps: UploadDeps, subject: ShareSubject<T>, pending: PendingClaim) {
  if (await insertPendingShare(deps.db, subject.key, pending)) return;
  await clearHeld(deps, subject);
  if (await insertPendingShare(deps.db, subject.key, pending)) return;
  throw new ShareRefusedError(NOT_SAVED);
}

type PendingClaim = Parameters<typeof insertPendingShare>[2];

export interface Created<T> {
  share: T;
  passcode: string | null;
}

async function upload<T>(
  deps: UploadDeps,
  subject: ShareSubject<T>,
  choice: ShareChoice,
): Promise<Created<T>> {
  await dropExpired(deps, subject.key);
  const { title, html } = await subject.page();
  const passcode = choice.passcode ? newPasscode() : null;
  const { id, deleteToken } = newShareKey();
  const page = { shareId: id, url: sharePageUrl(deps.origin, id) };
  try {
    await deps.secrets.set(shareSecret(id), deleteToken);
  } catch {
    throw new ShareRefusedError('Spark couldn’t save the link in your keychain. Try again.');
  }
  await claim(deps, subject, {
    shareId: id,
    url: page.url,
    expiresAt: new Date(Date.now() + choice.expiresInDays * DAY_MS + PENDING_MARGIN_MS),
    hasPasscode: passcode !== null,
  }).catch(async (error: unknown) => {
    await deps.secrets.delete(shareSecret(id)).catch(() => undefined);
    throw error;
  });
  try {
    const expiresAt = await uploadShare(
      deps.service,
      deps.origin,
      {
        id,
        deleteToken,
        title,
        html,
        expiresInDays: choice.expiresInDays,
        passcode,
        theme: choice.theme ?? null,
      },
      deps.uploadKey,
    );
    const share = await withTransaction(deps.db, async (client) => {
      if (subject.holdIfPresent && !(await subject.holdIfPresent(client))) {
        throw new ShareRefusedError(goneWhileSharing(subject.noun));
      }
      const live = await markShareLive(client, subject.key, id, expiresAt);
      if (!live) throw new ShareRefusedError(NOT_SAVED);
      const shown = subject.present(live);
      await subject.audit(client, 'share', shown);
      return shown;
    });
    return { share, passcode };
  } catch (error) {
    const uploadMayArrive = error instanceof ShareUnansweredError;
    await takeDown(deps, page, uploadMayArrive).catch(() => undefined);
    throw error;
  }
}

interface RunningShare {
  choice: ShareChoice;
  created: Promise<Created<unknown>>;
}

const inFlight = new Map<string, RunningShare>();

function flightKey(key: ShareKey): string {
  return [key.table, ...key.values.map(String)].join(':');
}

async function join<T>(
  running: RunningShare,
  choice: ShareChoice,
  noun: string,
): Promise<Created<T>> {
  const same =
    running.choice.expiresInDays === choice.expiresInDays &&
    running.choice.passcode === choice.passcode;
  const created = running.created as Promise<Created<T>>;
  if (same) return created;
  const { share } = await created;
  throw new AlreadySharedError(share, noun);
}

export async function createSubjectShare<T>(
  deps: UploadDeps,
  subject: ShareSubject<T>,
  choice: ShareChoice,
): Promise<Created<T>> {
  const key = flightKey(subject.key);
  const existing = await liveShareAt(deps.db, subject.key);
  const running = inFlight.get(key);
  if (running) return join<T>(running, choice, subject.noun);
  if (existing) throw new AlreadySharedError(subject.present(existing), subject.noun);
  const created = upload(deps, subject, choice);
  inFlight.set(key, { choice, created });
  try {
    return await created;
  } finally {
    inFlight.delete(key);
  }
}

function endDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: 'long' });
}

export async function stopSubjectShare<T>(
  deps: StopDeps,
  subject: Omit<ShareSubject<T>, 'page' | 'holdIfPresent'>,
): Promise<boolean> {
  const stored = await liveShareAt(deps.db, subject.key);
  if (!stored) {
    await dropExpired(deps, subject.key);
    return false;
  }
  try {
    await removeRemote(deps, stored, false);
  } catch (error) {
    if (!(error instanceof ShareKeyMissingError)) throw error;
    throw new ShareRefusedError(
      `Spark can’t remove this page because its key is missing from your keychain. It ends on ${endDate(stored.expiresAt)}.`,
    );
  }
  await withTransaction(deps.db, async (client) => {
    await deleteShare(client, stored.shareId);
    await subject.audit(client, 'unshare', subject.present(stored));
  });
  await deps.secrets.delete(shareSecret(stored.shareId));
  return true;
}
