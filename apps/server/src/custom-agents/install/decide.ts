import {
  agentRegistryIdSchema,
  agentSha256Schema,
  agentVersionSchema,
  httpsLinkSchema,
  missingProgramRefusal,
  sameAgentVersion,
  type AcpRegistryEntry,
  type AgentRefusal,
  type AgentRefusalCode,
} from '@spark-outpost/contracts';
import type { DecideInstall, InstallDecision, MacPlatform, PlanContext } from './engine-types.ts';
import { installPlanSchema } from './plan-schema.ts';

const BUILT_IN = new Set(['claude-acp', 'codex-acp']);

const NPM_SPEC = /^((?:@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*)(?:@(.+))?$/i;
const NPM_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const NPM_READS_AS_FILE = /[.](?:tgz|tar.gz|tar)$/i;
const PYPI_SPEC = /^([a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)(?:(?:==|@)(.+))?$/i;
const PYPI_VERSION =
  /^\d+(?:\.\d+)*(?:(?:a|b|rc)\d+)?(?:\.post\d+)?(?:\.dev\d+)?(?:\+[a-z0-9]+(?:[._-][a-z0-9]+)*)?$/i;

const PACKAGE_REDIRECTS = /^(npm_config_.*|uv_.*|pip_.*|node_options|path)$/i;

type Binary = NonNullable<AcpRegistryEntry['distribution']['binary']>[string];

export function macPlatform(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): MacPlatform | null {
  if (platform !== 'darwin') return null;
  if (arch === 'arm64') return 'darwin-aarch64';
  return arch === 'x64' ? 'darwin-x86_64' : null;
}

export function isBuiltInAgent(registryId: string): boolean {
  return BUILT_IN.has(registryId);
}

export function vendorLink(entry: AcpRegistryEntry): string | null {
  const links = [entry.website, entry.repository];
  return links.find((link) => httpsLinkSchema.safeParse(link).success) ?? null;
}

function refuse(code: AgentRefusalCode, link: string | null = null): InstallDecision {
  const refusal: AgentRefusal = { code, link };
  return { ok: false, refusal };
}

function planOf(entry: AcpRegistryEntry, method: Record<string, unknown>): InstallDecision {
  const plan = installPlanSchema.safeParse({
    registryId: entry.id,
    name: entry.name,
    maker: entry.authors?.[0] ?? null,
    version: entry.version,
    link: vendorLink(entry),
    ...method,
  });
  if (!plan.success) return refuse('bad_entry');
  const words = [...plan.data.args, ...Object.values(plan.data.env)];
  return words.some((word) => word.includes('\0'))
    ? refuse('bad_entry')
    : { ok: true, plan: plan.data };
}

function insideFolder(command: string): boolean {
  if (command.startsWith('/') || command.endsWith('/') || command.includes('\0')) return false;
  const parts = command.split('/').filter((part) => part !== '' && part !== '.');
  return parts.length > 0 && !parts.includes('..');
}

function plainAddress(address: string): boolean {
  if (!httpsLinkSchema.safeParse(address).success) return false;
  const { username, password } = new URL(address);
  return username === '' && password === '';
}

function decideBinary(
  entry: AcpRegistryEntry,
  build: Binary,
  platform: MacPlatform,
  pins: PlanContext['pins'],
): InstallDecision {
  if (!build.sha256) return refuse('no_checksum', vendorLink(entry));
  const sha256 = build.sha256.toLowerCase();
  if (!agentSha256Schema.safeParse(sha256).success) return refuse('bad_entry');
  if (!plainAddress(build.archive) || !insideFolder(build.cmd)) return refuse('bad_entry');
  const rewritten = pins.some(
    (pin) =>
      pin.registryId === entry.id &&
      sameAgentVersion(pin.version, entry.version) &&
      pin.platform === platform &&
      pin.sha256 !== sha256,
  );
  if (rewritten) return refuse('checksum_changed');
  return planOf(entry, {
    method: 'download',
    platform,
    address: build.archive,
    sha256,
    command: build.cmd,
    args: build.args ?? [],
    env: build.env ?? {},
  });
}

function pinnedPackage(method: 'npx' | 'uvx', spec: string, entryVersion: string): string | null {
  const [pattern, exact] = method === 'npx' ? [NPM_SPEC, NPM_VERSION] : [PYPI_SPEC, PYPI_VERSION];
  const match = pattern.exec(spec);
  if (!match) return null;
  const version = match[2] ?? entryVersion;
  if (!exact.test(version) || (method === 'npx' && NPM_READS_AS_FILE.test(version))) return null;
  return `${match[1]}@${version}`;
}

function decidePackages(entry: AcpRegistryEntry, programs: PlanContext['programs']) {
  const decisions = (['npx', 'uvx'] as const).flatMap((method) => {
    const listed = entry.distribution[method];
    if (!listed) return [];
    const pinned = pinnedPackage(method, listed.package, entry.version);
    const redirected = Object.keys(listed.env ?? {}).some((name) => PACKAGE_REDIRECTS.test(name));
    if (!pinned || redirected) return [refuse('bad_entry')];
    if (!programs.has(method)) {
      const refusal = missingProgramRefusal(method);
      return [refuse(refusal.code, refusal.link)];
    }
    return [
      planOf(entry, { method, package: pinned, args: listed.args ?? [], env: listed.env ?? {} }),
    ];
  });
  return decisions.find((decision) => decision.ok) ?? decisions[0] ?? null;
}

export const decideInstall: DecideInstall = (entry, { platform, programs, pins }) => {
  if (!platform) return refuse('not_available_here');
  if (
    !agentRegistryIdSchema.safeParse(entry.id).success ||
    !agentVersionSchema.safeParse(entry.version).success
  ) {
    return refuse('bad_entry');
  }
  const builds = entry.distribution.binary ?? {};
  const build = builds[platform];
  const binary = build ? decideBinary(entry, build, platform, pins) : null;
  if (binary && (binary.ok || binary.refusal.code === 'checksum_changed')) return binary;
  const packaged = decidePackages(entry, programs);
  if (packaged) return packaged;
  if (binary) return binary;
  const otherChip = platform === 'darwin-aarch64' ? 'darwin-x86_64' : 'darwin-aarch64';
  return refuse(builds[otherChip] ? 'other_chip' : 'no_mac_build');
};
