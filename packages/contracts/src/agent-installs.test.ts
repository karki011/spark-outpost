import { describe, expect, it } from 'vitest';
import {
  agentInstallActive,
  agentInstallStateSchema,
  agentRefusalCodeSchema,
  agentRefusalWords,
  agentRegistryIdSchema,
  agentVersionSchema,
  httpsLinkSchema,
  startAgentInstallRequestSchema,
} from './agent-installs.ts';

describe('agent install contracts', () => {
  it('refuses registry ids and versions that could leave the install folder', () => {
    for (const bad of ['..', '.staging', 'a/b', '/a', '', 'a\\b', 'A', 'a\0b', 'a\n']) {
      expect(agentRegistryIdSchema.safeParse(bad).success, bad).toBe(false);
    }
    for (const bad of ['..', '../1.0.0', '1/2', '', '.1', '-rf']) {
      expect(agentVersionSchema.safeParse(bad).success, bad).toBe(false);
    }
    expect(agentRegistryIdSchema.parse('kimi-code')).toBe('kimi-code');
    expect(agentVersionSchema.parse('1.0.73+180523.e6179a')).toBe('1.0.73+180523.e6179a');
  });

  it('accepts only https links', () => {
    expect(httpsLinkSchema.safeParse('https://kiro.dev/docs').success).toBe(true);
    for (const bad of ['http://kiro.dev', 'javascript:alert(1)', 'file:///etc/passwd', 'kiro']) {
      expect(httpsLinkSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('counts only unfinished states as active', () => {
    expect(agentInstallStateSchema.options.filter((state) => !agentInstallActive(state))).toEqual([
      'done',
      'failed',
      'cancelled',
    ]);
  });

  it('has words for every refusal', () => {
    for (const code of agentRefusalCodeSchema.options) {
      expect(agentRefusalWords(code).label).not.toBe('');
      expect(agentRefusalWords(code).detail).toMatch(/\.$/);
    }
  });

  it('refuses an icon that is not base64', () => {
    const request = { version: '1.0.0', sha256: null, package: 'a@1.0.0' };
    expect(startAgentInstallRequestSchema.safeParse({ ...request, icon: '<svg>' }).success).toBe(
      false,
    );
    expect(startAgentInstallRequestSchema.safeParse({ ...request, icon: null }).success).toBe(true);
  });
});
