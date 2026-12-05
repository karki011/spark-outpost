import { describe, expect, it } from 'vitest';
import { crewPath, untrustedReads } from './crew-path.ts';

describe('crewPath', () => {
  const clean = {
    modePath: 'perform' as const,
    fullAccess: false,
    userWrote: true,
    untrusted: [],
    deviceWithoutSettings: false,
  };

  it('follows the mode for a turn the user wrote with nothing untrusted read', () => {
    expect(crewPath(clean)).toBe('perform');
    expect(crewPath({ ...clean, modePath: 'confirm' })).toBe('confirm');
  });

  it('asks after an untrusted read, for text the user did not write, or when reads are unknown', () => {
    expect(crewPath({ ...clean, untrusted: ['web page (example.com)'] })).toBe('confirm');
    expect(crewPath({ ...clean, userWrote: false })).toBe('confirm');
    expect(crewPath({ ...clean, untrusted: null })).toBe('confirm');
  });

  it('never asks in Bypass permissions or Full access', () => {
    const risky = { ...clean, fullAccess: true, userWrote: false, untrusted: ['web page (a.com)'] };
    expect(crewPath(risky)).toBe('perform');
  });

  it('asks in every mode for a turn from a paired device while Change settings is off', () => {
    const locked = { ...clean, deviceWithoutSettings: true };
    expect(crewPath(locked)).toBe('confirm');
    expect(crewPath({ ...locked, fullAccess: true })).toBe('confirm');
  });

  it('does not count reading the crew or the docs', () => {
    expect(
      untrustedReads([
        'private work data (spark_sparks)',
        'private work data (spark_crew)',
        'private work data (spark_docs)',
        'private work data (spark_jira)',
      ]),
    ).toEqual(['private work data (spark_jira)']);
  });
});
