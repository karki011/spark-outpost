import path from 'node:path';
import { fromArtifactPage } from './artifact-frames.ts';

const MEDIA_GUARD_PRELOAD = 'media-guard-preload.cjs';
export const MEDIA_GUARD_ID = 'spark-media-guard';

export const RECORDING_PERMISSIONS: ReadonlySet<string> = new Set(['media', 'speaker-selection']);

interface MediaRequestDetails {
  requestingUrl?: string;
  isMainFrame?: boolean;
  mediaTypes?: readonly string[];
}

export interface MediaGuardTarget {
  setPermissionRequestHandler(
    handler: (
      contents: unknown,
      permission: string,
      callback: (granted: boolean) => void,
      details?: MediaRequestDetails,
    ) => void,
  ): void;
  setPermissionCheckHandler(
    handler: (contents: unknown, permission: string, requestingOrigin?: string) => boolean,
  ): void;
  registerPreloadScript(script: { type: 'frame'; filePath: string; id: string }): string;
}

export function mediaGuardPreload(dir: string = import.meta.dirname): string {
  return path.join(dir, MEDIA_GUARD_PRELOAD);
}

const guarded = new WeakSet<object>();

function asksForDisplay(permission: string, details?: MediaRequestDetails): boolean {
  return (
    permission === 'media' && details?.isMainFrame === true && details.mediaTypes?.length === 0
  );
}

export function guardSessionMedia(
  target: MediaGuardTarget,
  preload: string = mediaGuardPreload(),
): void {
  if (guarded.has(target)) return;
  guarded.add(target);
  target.setPermissionRequestHandler((_contents, permission, callback, details) =>
    callback(
      (!RECORDING_PERMISSIONS.has(permission) || asksForDisplay(permission, details)) &&
        !fromArtifactPage(details?.requestingUrl),
    ),
  );
  target.setPermissionCheckHandler(
    (_contents, permission, requestingOrigin) =>
      !RECORDING_PERMISSIONS.has(permission) && !fromArtifactPage(requestingOrigin),
  );
  target.registerPreloadScript({ type: 'frame', filePath: preload, id: MEDIA_GUARD_ID });
}
