import { readFileSync } from 'node:fs';
import type { AcpRegistryEntry, AgentRefusalCode } from '@spark-outpost/contracts';
import { describe, expect, it } from 'vitest';
import { parseRegistry } from '../registry.ts';
import { decideInstall, isBuiltInAgent, macPlatform, vendorLink } from './decide.ts';
import type { InstallDecision, MacPlatform, PackageProgram, PlanContext } from './engine-types.ts';

const FIXTURE = new URL('../../../test/fixtures/acp-registry.json', import.meta.url);
const entries = parseRegistry(JSON.parse(readFileSync(FIXTURE, 'utf8')));
const SHA = 'a'.repeat(64);

const context = (change: Partial<PlanContext> = {}): PlanContext => ({
  platform: 'darwin-aarch64',
  programs: new Set<PackageProgram>(['npx', 'uvx']),
  pins: [],
  ...change,
});

const refusalOf = (decision: InstallDecision) => (decision.ok ? null : decision.refusal);
const planOf = (decision: InstallDecision) => (decision.ok ? decision.plan : null);

function entry(
  distribution: AcpRegistryEntry['distribution'],
  change: Partial<AcpRegistryEntry> = {},
): AcpRegistryEntry {
  return { id: 'demo', name: 'Demo', version: '1.2.3', distribution, ...change };
}

const build = { archive: 'https://example.test/demo.tar.gz', sha256: SHA, cmd: './demo' };
const binary = (change: Partial<typeof build> = {}) =>
  entry({ binary: { 'darwin-aarch64': { ...build, ...change } } });

function decideAll(platform: MacPlatform, programs: PackageProgram[] = ['npx', 'uvx']) {
  const outcome: Record<string, string[]> = {};
  for (const item of entries) {
    const decision = decideInstall(item, context({ platform, programs: new Set(programs) }));
    const key = decision.ok ? decision.plan.method : decision.refusal.code;
    (outcome[key] ??= []).push(item.id);
  }
  return outcome;
}

const NO_CHECKSUM = [
  'cortex-code',
  'corust-agent',
  'cursor',
  'devin',
  'junie',
  'stakpak',
  'vtcode',
];

describe('every entry of the real registry', () => {
  it('has a method or a plain refusal on Apple silicon', () => {
    const outcome = decideAll('darwin-aarch64');
    expect(entries).toHaveLength(46);
    expect(outcome.no_checksum).toEqual(NO_CHECKSUM);
    expect(outcome.download).toHaveLength(18);
    expect(outcome.npx).toHaveLength(19);
    expect(outcome.uvx).toEqual(['fast-agent', 'minion-code']);
    expect(Object.keys(outcome).sort()).toEqual(['download', 'no_checksum', 'npx', 'uvx']);
  });

  it('refuses the two Apple silicon builds on Intel', () => {
    const outcome = decideAll('darwin-x86_64');
    expect(outcome.other_chip).toEqual(['kimi', 'mistral-vibe']);
    expect(outcome.no_checksum).toEqual(NO_CHECKSUM);
    expect(outcome.download).toHaveLength(16);
  });

  it('asks for the missing program', () => {
    const outcome = decideAll('darwin-aarch64', []);
    expect(outcome.needs_npx).toHaveLength(19);
    expect(outcome.needs_uvx).toHaveLength(2);
  });

  it.each(['muse-code', 'gitlab-duo', 'goose', 'kilo', 'sigit', 'claude-acp'])(
    'downloads the build of %s',
    (id) => {
      const found = entries.find((item) => item.id === id)!;
      const plan = planOf(decideInstall(found, context()));
      const listed = found.distribution.binary!['darwin-aarch64']!;
      expect(plan).toMatchObject({
        method: 'download',
        address: listed.archive,
        sha256: listed.sha256,
        command: listed.cmd,
        args: listed.args ?? [],
        env: listed.env ?? {},
      });
    },
  );
});

describe('a macOS build', () => {
  it.each<[string, Partial<typeof build>]>([
    ['a plain http address', { archive: 'http://example.test/demo.tar.gz' }],
    ['a file address', { archive: 'file:///etc/passwd' }],
    ['an address with a password', { archive: 'https://me:secret@example.test/demo.tar.gz' }],
    ['an absolute command', { cmd: '/bin/sh' }],
    ['a command above the folder', { cmd: './bin/../../sh' }],
    ['a command that is the folder', { cmd: './' }],
    ['a checksum of the wrong length', { sha256: 'abc' }],
  ])('refuses %s', (_name, change) => {
    expect(refusalOf(decideInstall(binary(change), context()))?.code).toBe('bad_entry');
  });

  it('reads an upper-case checksum', () => {
    const plan = planOf(decideInstall(binary({ sha256: 'A'.repeat(64) }), context()));
    expect(plan).toMatchObject({ sha256: SHA });
  });

  it('refuses a checksum that changed for a version already installed', () => {
    const pin = { registryId: 'demo', version: '1.2.3', platform: 'darwin-aarch64', sha256: SHA };
    const rewritten = { ...pin, sha256: 'b'.repeat(64) };
    const decide = (pins: PlanContext['pins']) => decideInstall(binary(), context({ pins }));
    expect(refusalOf(decide([rewritten]))?.code).toBe('checksum_changed');
    expect(decide([pin]).ok).toBe(true);
    expect(decide([{ ...rewritten, version: '1.2.2' }]).ok).toBe(true);
    expect(decide([{ ...rewritten, platform: 'darwin-x86_64' }]).ok).toBe(true);
    expect(decide([{ ...rewritten, registryId: 'other' }]).ok).toBe(true);
  });

  it('takes versions that differ only in case for the same folder, so the same pin', () => {
    const pins = [
      { registryId: 'demo', version: '1.0.0-rc', platform: 'darwin-aarch64', sha256: SHA },
    ];
    const listed = { ...binary({ sha256: 'b'.repeat(64) }), version: '1.0.0-RC' };
    expect(refusalOf(decideInstall(listed, context({ pins })))?.code).toBe('checksum_changed');
  });

  it('does not fall back to a package after its checksum changed', () => {
    const both = entry({
      binary: { 'darwin-aarch64': build },
      npx: { package: 'demo@1.2.3' },
    });
    const pins = [
      { registryId: 'demo', version: '1.2.3', platform: 'darwin-aarch64', sha256: 'b'.repeat(64) },
    ];
    expect(refusalOf(decideInstall(both, context({ pins })))?.code).toBe('checksum_changed');
  });

  it('falls back to a package when it has no checksum', () => {
    const both = entry({
      binary: { 'darwin-aarch64': { archive: build.archive, cmd: './demo' } },
      npx: { package: 'demo' },
    });
    expect(planOf(decideInstall(both, context()))).toMatchObject({ package: 'demo@1.2.3' });
  });
});

describe('a package', () => {
  const decide = (method: 'npx' | 'uvx', spec: string, version = '1.2.3') =>
    decideInstall(entry({ [method]: { package: spec } }, { version }), context());

  it.each([
    ['npx', 'demo', 'demo@1.2.3'],
    ['npx', '@acme/demo', '@acme/demo@1.2.3'],
    ['npx', '@acme/demo@2.0.0-beta.1', '@acme/demo@2.0.0-beta.1'],
    ['uvx', 'fast-agent-acp==0.10.66', 'fast-agent-acp@0.10.66'],
    ['uvx', 'demo@1.0rc1', 'demo@1.0rc1'],
  ] as const)('is pinned for %s from %s', (method, spec, pinned) => {
    expect(planOf(decide(method, spec))).toMatchObject({ method, package: pinned });
  });

  it.each([
    ['npx', 'demo@latest'],
    ['npx', 'demo@^1.2.3'],
    ['npx', 'demo@1'],
    ['npx', '--yes'],
    ['npx', 'https://example.test/demo.tgz'],
    ['npx', 'demo@npm:other@1.0.0'],
    ['npx', '../demo'],
    ['npx', 'demo@1.0.0-x.tgz'],
    ['npx', 'demo@1.0.0-x.TAR'],
    ['npx', 'demo@1.0.0-x.tar.gz'],
    ['uvx', 'demo>=1.0'],
    ['uvx', 'demo==1.*'],
    ['uvx', 'demo@latest'],
    ['uvx', '--from'],
    ['uvx', 'git+https://example.test/demo'],
  ] as const)('is refused for %s from %s', (method, spec) => {
    expect(refusalOf(decide(method, spec))?.code).toBe('bad_entry');
  });

  it('is refused when neither it nor the entry names an exact version', () => {
    expect(refusalOf(decide('npx', 'demo', 'nightly'))?.code).toBe('bad_entry');
  });

  it.each([
    ['npx', 'npm_config_registry'],
    ['npx', 'NPM_CONFIG_REGISTRY'],
    ['npx', 'NODE_OPTIONS'],
    ['npx', 'PATH'],
    ['uvx', 'UV_INDEX_URL'],
    ['uvx', 'PIP_INDEX_URL'],
  ] as const)('is refused for %s when its environment sets %s', (method, name) => {
    const redirected = entry({ [method]: { package: 'demo', env: { [name]: 'x' } } });
    expect(refusalOf(decideInstall(redirected, context()))?.code).toBe('bad_entry');
  });

  it('uses uvx when npx is missing', () => {
    const both = entry({ npx: { package: 'demo' }, uvx: { package: 'demo' } });
    const only = (...programs: PackageProgram[]) => context({ programs: new Set(programs) });
    expect(planOf(decideInstall(both, only('uvx')))?.method).toBe('uvx');
    expect(refusalOf(decideInstall(both, only()))).toEqual({
      code: 'needs_npx',
      link: 'https://nodejs.org/en/download',
    });
  });
});

describe('a refusal', () => {
  const expected: [AgentRefusalCode, AcpRegistryEntry, Partial<PlanContext>][] = [
    ['not_available_here', binary(), { platform: null }],
    ['no_mac_build', entry({ binary: { 'linux-x86_64': build } }), {}],
    ['no_mac_build', entry({}), {}],
    ['other_chip', binary(), { platform: 'darwin-x86_64' }],
    ['bad_entry', { ...binary(), id: '../demo' }, {}],
    ['bad_entry', { ...binary(), version: '../1' }, {}],
    ['bad_entry', entry({ npx: { package: 'demo', env: { 'BAD NAME': '1' } } }), {}],
    ['bad_entry', entry({ npx: { package: 'demo', args: ['a\0b'] } }), {}],
  ];

  it.each(expected)('is %s', (code, item, change) => {
    expect(refusalOf(decideInstall(item, context(change)))?.code).toBe(code);
  });

  it('links to the maker only over https', () => {
    const website = 'http://demo.test';
    const repository = 'https://example.test/demo';
    expect(vendorLink({ ...binary(), website, repository })).toBe(repository);
    expect(vendorLink({ ...binary(), website, repository: 'javascript:alert(1)' })).toBeNull();
    const cursor = entries.find((item) => item.id === 'cursor')!;
    expect(refusalOf(decideInstall(cursor, context()))?.link).toBe(cursor.website);
  });
});

it('knows the Mac chips and the agents Spark has built in', () => {
  expect(macPlatform('darwin', 'arm64')).toBe('darwin-aarch64');
  expect(macPlatform('darwin', 'x64')).toBe('darwin-x86_64');
  expect(macPlatform('linux', 'arm64')).toBeNull();
  expect(['claude-acp', 'codex-acp', 'kiro'].map(isBuiltInAgent)).toEqual([true, true, false]);
});
