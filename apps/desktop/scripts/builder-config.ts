import { existsSync, readFileSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import path from 'node:path';
import { Arch, type AfterPackContext, type Configuration } from 'electron-builder';
import { channelConfig } from '../src/channel.ts';
import {
  GITHUB_APP_CLIENT_ID_ENV,
  GITHUB_APP_SLUG_ENV,
  gitHubAppIds,
  type GitHubAppIds,
} from '../src/github-app.ts';
import { SHARE_URL_ENV, shareServiceOrigin } from '@spark-outpost/contracts';
import { HEARTBEAT_URL_ENV, heartbeatUrl } from '../src/heartbeat.ts';
import { SLACK_CLIENT_ID_ENV, slackClientId } from '../src/slack-sign-in.ts';
import { googleClientFromDownload, type GoogleClient } from '../src/google-client.ts';
import { microsoftClientFromFile } from '../src/microsoft-client.ts';
import { cloudflareClientFromFile } from '../src/cloudflare-client.ts';
import { zoomClientFromFile } from '../src/zoom-client.ts';
import { checkTmuxBinary } from './tmux-bundle.ts';
import { checkCloudflaredBinary, cloudflaredBinaryPath } from './cloudflared-bundle.ts';
import { MAC_CONTROL_BINARY, macControlCheck } from './mac-control-bundle.ts';
import { checkStagedCalendar } from './calendar-bundle.ts';
import { checkStagedVoice } from './voice-bundle.ts';
import { NO_ACTIVATE_ADDON, noActivateCheck } from './no-activate-bundle.ts';

export const UPDATE_FEED_ENV = 'SPARK_UPDATE_FEED_URL';
const UPDATE_FEED_URL = '';
const HEARTBEAT_URL = '';
const SHARE_URL = '';
const GITHUB_APP_CLIENT_ID = 'Iv23li7XhI8fUF6WSltL';
const GITHUB_APP_SLUG = 'spark-outpost';
export const DEFAULT_PACKAGE_NAME = 'spark-outpost';
const SLACK_CLIENT_ID = '12090759669655.12602512337571';

export type MacArch = 'x64' | 'arm64';
export type BuildPlatform = 'mac' | 'win';

export const MICROPHONE_USAGE =
  'Spark Outpost listens only while you press the Voice shortcut or the mic button, or while a meeting you started is recording, and turns your speech into text on this Mac.';

export const AUDIO_CAPTURE_USAGE =
  'Spark Outpost hears what your Mac plays only while a meeting you started is recording, and turns it into text on this Mac. The audio is never saved.';

export const CALENDARS_USAGE =
  'Spark Outpost reads your calendars on this Mac for Today, reminders and focus time, and changes an event only when you, or an agent you allowed, do.';

export interface SigningPlan {
  adHoc: boolean;
  notarize: boolean;
}

type Env = Record<string, string | undefined>;

function present(env: Env, names: string[]): boolean {
  return names.every((name) => Boolean(env[name]));
}

export function hasNotaryCredentials(env: Env): boolean {
  return (
    present(env, ['APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER']) ||
    present(env, ['APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID']) ||
    present(env, ['APPLE_KEYCHAIN', 'APPLE_KEYCHAIN_PROFILE'])
  );
}

export function signingPlan(env: Env): SigningPlan {
  const developerId = Boolean(env.CSC_LINK || env.CSC_NAME);
  if (!developerId) return { adHoc: true, notarize: false };
  return { adHoc: false, notarize: hasNotaryCredentials(env) };
}

export function packagedGitHubApp(env: Env): GitHubAppIds | null {
  const clientId = (env[GITHUB_APP_CLIENT_ID_ENV] ?? GITHUB_APP_CLIENT_ID).trim();
  if (clientId === '') return null;
  const slug = (env[GITHUB_APP_SLUG_ENV] ?? GITHUB_APP_SLUG).trim();
  const ids = gitHubAppIds(clientId, slug);
  if (!ids || ids.slug !== slug) {
    throw new Error(
      `${GITHUB_APP_CLIENT_ID_ENV} must be the GitHub App's client ID (letters, digits and dots) and ${GITHUB_APP_SLUG_ENV} its URL name (letters, digits and dashes). Never a client secret or private key.`,
    );
  }
  return ids;
}

export const GOOGLE_CLIENT_FILE_ENV = 'SPARK_GOOGLE_CLIENT_FILE';
export const GOOGLE_APP_VERIFIED_ENV = 'SPARK_GOOGLE_APP_VERIFIED';

export function packagedGoogleClient(
  env: Env,
  read: (file: string) => string = (file) => readFileSync(file, 'utf8'),
): GoogleClient | null {
  const file = (env[GOOGLE_CLIENT_FILE_ENV] ?? '').trim();
  if (file === '') return null;
  const client = googleClientFromDownload(read(file));
  if (!client) {
    throw new Error(
      `${GOOGLE_CLIENT_FILE_ENV} must name the JSON file Google Cloud gives for a Desktop app OAuth client ({"installed": {"client_id", "client_secret"}}).`,
    );
  }
  return { ...client, verified: env[GOOGLE_APP_VERIFIED_ENV] === '1' };
}

export const MICROSOFT_CLIENT_FILE_ENV = 'SPARK_MICROSOFT_CLIENT_FILE';

export function packagedMicrosoftClient(
  env: Env,
  read: (file: string) => string = (file) => readFileSync(file, 'utf8'),
): string | null {
  const file = (env[MICROSOFT_CLIENT_FILE_ENV] ?? '').trim();
  if (file === '') return null;
  const clientId = microsoftClientFromFile(read(file));
  if (!clientId) {
    throw new Error(
      `${MICROSOFT_CLIENT_FILE_ENV} must name a JSON file holding the Microsoft app registration's client ID ({"client_id": "<application id>"}).`,
    );
  }
  return clientId;
}

export const ZOOM_CLIENT_FILE_ENV = 'SPARK_ZOOM_CLIENT_FILE';

export function packagedZoomClient(
  env: Env,
  read: (file: string) => string = (file) => readFileSync(file, 'utf8'),
): string | null {
  const file = (env[ZOOM_CLIENT_FILE_ENV] ?? '').trim();
  if (file === '') return null;
  const clientId = zoomClientFromFile(read(file));
  if (!clientId) {
    throw new Error(
      `${ZOOM_CLIENT_FILE_ENV} must name a JSON file holding the Zoom app's public client ID ({"client_id": "<public client id>"}).`,
    );
  }
  return clientId;
}

export const CLOUDFLARE_CLIENT_FILE_ENV = 'SPARK_CLOUDFLARE_CLIENT_FILE';

export function packagedCloudflareClient(
  env: Env,
  read: (file: string) => string = (file) => readFileSync(file, 'utf8'),
): string | null {
  const file = (env[CLOUDFLARE_CLIENT_FILE_ENV] ?? '').trim();
  if (file === '') return null;
  const clientId = cloudflareClientFromFile(read(file));
  if (!clientId) {
    throw new Error(
      `${CLOUDFLARE_CLIENT_FILE_ENV} must name a JSON file holding the Cloudflare OAuth client ID ({"client_id": "<client id>"}).`,
    );
  }
  return clientId;
}

export function packagedSlackClientId(env: Env): string | null {
  const wanted = (env[SLACK_CLIENT_ID_ENV] ?? SLACK_CLIENT_ID).trim();
  if (wanted === '') return null;
  const clientId = slackClientId(wanted);
  if (!clientId) {
    throw new Error(
      `${SLACK_CLIENT_ID_ENV} must be the Slack app's client ID (digits, a dot, digits). Never a client secret, signing secret or token.`,
    );
  }
  return clientId;
}

export const RELEASE_ARCHS: MacArch[] = ['x64', 'arm64'];

export function releaseProblems(env: Env, archs: MacArch[]): string[] {
  const problems: string[] = [];
  if (!env.CSC_NAME && !env.CSC_LINK) {
    problems.push(
      'CSC_NAME is not set. A release must be signed with your Developer ID Application certificate: install it in the login keychain, then set CSC_NAME="Developer ID Application: <Name> (<TEAMID>)". For an unsigned local build, leave out --release.',
    );
  }
  if (!hasNotaryCredentials(env)) {
    problems.push(
      'Notarization credentials are missing. Set APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID (or APPLE_API_KEY, APPLE_API_KEY_ID and APPLE_API_ISSUER).',
    );
  }
  if (!updateFeedUrl(env)) {
    problems.push(
      `No update feed. Set ${UPDATE_FEED_ENV} (or UPDATE_FEED_URL in apps/desktop/scripts/builder-config.ts) so the build writes the channel files and can update itself.`,
    );
  }
  if ((env[GOOGLE_CLIENT_FILE_ENV] ?? '').trim() === '') {
    problems.push(
      `Google Calendar sign-in is missing. Put the Desktop OAuth client JSON at .local/google-oauth-client.json, or set ${GOOGLE_CLIENT_FILE_ENV} to its path.`,
    );
  }
  if (!packagedSlackClientId(env)) {
    problems.push(
      `Slack sign-in is missing. Set ${SLACK_CLIENT_ID_ENV} (or SLACK_CLIENT_ID in apps/desktop/scripts/builder-config.ts) to the Slack app's client ID.`,
    );
  }
  const shareUrl = packagedShareUrl(env);
  if (!shareUrl) {
    problems.push(
      `Artifact sharing is missing. Set ${SHARE_URL_ENV} (or SHARE_URL in apps/desktop/scripts/builder-config.ts) to the share worker's https origin, or Share… stays hidden.`,
    );
  } else if (!shareUrl.startsWith('https://')) {
    problems.push(
      `Artifact sharing points at this computer (${shareUrl}). A release needs the share worker's https origin in ${SHARE_URL_ENV}; an http loopback address is for local builds only.`,
    );
  }
  if (!RELEASE_ARCHS.every((arch) => archs.includes(arch))) {
    problems.push(
      'A release builds Apple silicon and Intel together so one channel file lists both. Leave out --arch.',
    );
  }
  return problems;
}

export function updateFeedUrl(env: Env): string | null {
  const url = (env[UPDATE_FEED_ENV] ?? UPDATE_FEED_URL).trim().replace(/\/+$/, '');
  return url === '' ? null : url;
}

export function packagedHeartbeatUrl(env: Env): string | null {
  const value = (env[HEARTBEAT_URL_ENV] ?? HEARTBEAT_URL).trim();
  if (value === '') return null;
  const url = heartbeatUrl(value);
  if (!url) {
    throw new Error(
      `${HEARTBEAT_URL_ENV} must be an https address such as https://spark-outpost-heartbeat.<subdomain>.workers.dev/v1/heartbeat.`,
    );
  }
  return url;
}

export function packagedShareUrl(env: Env): string | null {
  const value = (env[SHARE_URL_ENV] ?? SHARE_URL).trim();
  if (value === '') return null;
  const origin = shareServiceOrigin(value);
  if (!origin) {
    throw new Error(
      `${SHARE_URL_ENV} must be the share service's https origin with no path, such as https://spark-outpost-artifact-share.<subdomain>.workers.dev.`,
    );
  }
  return origin;
}

function resourcesDir(context: AfterPackContext, platform: BuildPlatform): string {
  if (platform === 'win') return path.join(context.appOutDir, 'resources');
  const app = `${context.packager.appInfo.productFilename}.app`;
  return path.join(context.appOutDir, app, 'Contents/Resources');
}

async function copyRuntime(
  stageDir: string,
  arch: MacArch,
  resources: string,
  platform: BuildPlatform,
): Promise<void> {
  const copy = (from: string, to: string) =>
    cp(from, path.join(resources, to), { recursive: true, verbatimSymlinks: true });
  await copy(path.join(stageDir, arch, 'runtime/node_modules'), 'app/node_modules');
  await copy(path.join(stageDir, arch, 'server'), 'server');
  await copy(path.join(stageDir, 'web'), 'web');
  if (platform === 'win') {
    const helper = path.join(stageDir, arch, 'win-helper');
    if (existsSync(helper)) await copy(helper, 'win-helper');
    const cloudflared = path.join(stageDir, arch, 'cloudflared');
    if (existsSync(cloudflared)) await copy(cloudflared, 'cloudflared');
    await checkCloudflaredBinary(
      path.join(resources, 'cloudflared', cloudflaredBinaryPath('win')),
      arch,
      'win',
    );
    return;
  }
  await copy(path.join(stageDir, arch, 'tmux'), 'tmux');
  await checkTmuxBinary(path.join(resources, 'tmux/bin/tmux'), arch);
  await copy(path.join(stageDir, arch, 'cloudflared'), 'cloudflared');
  await checkCloudflaredBinary(path.join(resources, 'cloudflared/bin/cloudflared'), arch);
  await copy(path.join(stageDir, arch, 'mac-control'), 'mac-control');
  await macControlCheck(path.join(resources, 'mac-control/bin', MAC_CONTROL_BINARY), arch);
  await copy(path.join(stageDir, arch, 'calendar'), 'calendar');
  await checkStagedCalendar(path.join(resources, 'calendar'), arch);
  await copy(path.join(stageDir, arch, 'voice'), 'voice');
  await checkStagedVoice(path.join(resources, 'voice'), arch);
  await copy(path.join(stageDir, arch, 'no-activate'), 'no-activate');
  await noActivateCheck(path.join(resources, 'no-activate', NO_ACTIVATE_ADDON), arch);
}

export interface BuilderOptions {
  stageDir: string;
  outputDir: string;
  version: string;
  electronVersion: string;
  archs: MacArch[];
  env: Env;
  entitlements: string;
  icon: string;
  packageName?: string;
  appId?: string;
  formats?: ('zip' | 'dmg')[];
  platform?: BuildPlatform;
}

export function builderConfig(options: BuilderOptions): Configuration {
  const platform = options.platform ?? 'mac';
  const prod = channelConfig('prod');
  const signing = signingPlan(options.env);
  const feed = updateFeedUrl(options.env);
  const heartbeat = packagedHeartbeatUrl(options.env);
  const share = packagedShareUrl(options.env);
  const githubApp = packagedGitHubApp(options.env);
  const slackApp = packagedSlackClientId(options.env);
  const google = packagedGoogleClient(options.env);
  const microsoft = packagedMicrosoftClient(options.env);
  const zoom = packagedZoomClient(options.env);
  const cloudflare = packagedCloudflareClient(options.env);
  const shared: Configuration = {
    appId: options.appId ?? prod.appId,
    productName: prod.appName,
    electronVersion: options.electronVersion,
    extraMetadata: {
      version: options.version,
      name: options.packageName ?? DEFAULT_PACKAGE_NAME,
      ...(heartbeat ? { heartbeatUrl: heartbeat } : {}),
      ...(share ? { shareUrl: share } : {}),
      ...(githubApp ? { githubApp } : {}),
      ...(slackApp ? { slackApp: { clientId: slackApp } } : {}),
      ...(google
        ? {
            googleApp: {
              client_id: google.clientId,
              client_secret: google.clientSecret,
              verified: google.verified,
            },
          }
        : {}),
      ...(microsoft ? { microsoftApp: { client_id: microsoft } } : {}),
      ...(zoom ? { zoomApp: { client_id: zoom } } : {}),
      ...(cloudflare ? { cloudflareApp: { client_id: cloudflare } } : {}),
    },
    directories: { output: options.outputDir },
    npmRebuild: false,
    asar: false,
    files: ['package.json', 'dist/**', 'assets/**'],
    afterPack: (context) =>
      copyRuntime(
        options.stageDir,
        Arch[context.arch] as MacArch,
        resourcesDir(context, platform),
        platform,
      ),
    protocols: [{ name: prod.appName, schemes: [prod.linkScheme] }],
    artifactName: 'Spark-Outpost-${version}-${arch}.${ext}',
    generateUpdatesFilesForAllChannels: true,
    publish: feed ? [{ provider: 'generic', url: feed, useMultipleRangeRequest: false }] : null,
  };
  if (platform === 'win') {
    return {
      ...shared,
      win: {
        icon: options.icon,
        target: [{ target: 'nsis', arch: options.archs }],
      },
      nsis: {
        oneClick: true,
        perMachine: false,
        artifactName: 'Spark-Outpost-${version}-windows-alpha-${arch}.${ext}',
      },
    };
  }
  return {
    ...shared,
    mac: {
      category: 'public.app-category.developer-tools',
      icon: options.icon,
      electronLanguages: ['en'],
      target: (options.formats ?? ['zip', 'dmg']).map((target) => ({
        target,
        arch: options.archs,
      })),
      ...(signing.adHoc ? { identity: '-' } : {}),
      notarize: signing.notarize,
      hardenedRuntime: true,
      entitlements: options.entitlements,
      entitlementsInherit: options.entitlements,
      minimumSystemVersion: '13.0',
      extendInfo: {
        NSMicrophoneUsageDescription: MICROPHONE_USAGE,
        NSAudioCaptureUsageDescription: AUDIO_CAPTURE_USAGE,
        NSCalendarsFullAccessUsageDescription: CALENDARS_USAGE,
        NSCalendarsUsageDescription: CALENDARS_USAGE,
      },
    },
    dmg: { writeUpdateInfo: false, sign: !signing.adHoc },
  };
}
