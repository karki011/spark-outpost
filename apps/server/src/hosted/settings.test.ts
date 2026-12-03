import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.ts';
import { roleFor } from './roles.ts';
import { hostedSettingsOf } from './settings.ts';

const DATABASE_URL = 'postgres://spark@127.0.0.1:5432/spark_outpost';
const HOSTED = {
  DATABASE_URL,
  SPARK_DEPLOYMENT: 'hosted',
  API_HOST: '0.0.0.0',
  SPARK_PUBLIC_URL: 'https://spark.example.com',
  OIDC_ISSUER: 'https://login.example.com/realms/team',
  OIDC_CLIENT_ID: 'spark',
  OIDC_CLIENT_SECRET: 'client-secret-value',
  SPARK_ADMIN_EMAILS: 'Admin@Example.com, second@example.com',
  SPARK_ALLOWED_EMAILS: '@example.com,guest@other.org',
};

describe('deployment mode', () => {
  it('stays local and on loopback by default', () => {
    const config = loadConfig({ DATABASE_URL });
    expect(config.SPARK_DEPLOYMENT).toBe('local');
    expect(config.API_HOST).toBe('127.0.0.1');
    expect(hostedSettingsOf(config)).toBeNull();
  });

  it('refuses to listen beyond loopback in local mode', () => {
    expect(() => loadConfig({ DATABASE_URL, API_HOST: '0.0.0.0' })).toThrow(/API_HOST/);
  });

  it('reads the hosted settings', () => {
    expect(hostedSettingsOf(loadConfig(HOSTED))).toEqual({
      publicOrigin: 'https://spark.example.com',
      publicHost: 'spark.example.com',
      name: 'spark.example.com',
      issuer: 'https://login.example.com/realms/team',
      clientId: 'spark',
      clientSecret: 'client-secret-value',
      adminEmails: ['admin@example.com', 'second@example.com'],
      allowedEmails: ['@example.com', 'guest@other.org'],
      allowMissingEmailVerified: false,
    });
  });

  it('takes a display name, or falls back to the public host', () => {
    expect(hostedSettingsOf(loadConfig({ ...HOSTED, SPARK_NAME: ' Team Spark ' }))?.name).toBe(
      'Team Spark',
    );
    expect(() => loadConfig({ ...HOSTED, SPARK_NAME: 'x'.repeat(61) })).toThrow(/SPARK_NAME/);
  });

  it('accepts a missing email_verified only when told to', () => {
    const on = loadConfig({ ...HOSTED, OIDC_ALLOW_MISSING_EMAIL_VERIFIED: 'true' });
    expect(hostedSettingsOf(on)?.allowMissingEmailVerified).toBe(true);
    expect(() => loadConfig({ ...HOSTED, OIDC_ALLOW_MISSING_EMAIL_VERIFIED: 'yes' })).toThrow(
      /OIDC_ALLOW_MISSING_EMAIL_VERIFIED/,
    );
  });

  it.each([
    ['SPARK_PUBLIC_URL', 'http://spark.example.com'],
    ['SPARK_PUBLIC_URL', 'https://spark.example.com/app'],
    ['OIDC_ISSUER', 'http://login.example.com'],
    ['OIDC_ISSUER', ''],
    ['OIDC_CLIENT_ID', ''],
    ['SPARK_ADMIN_EMAILS', ''],
    ['SPARK_ADMIN_EMAILS', 'not-an-email'],
    ['SPARK_ALLOWED_EMAILS', 'example.com'],
  ])('names %s when it is %j, never the secret', (key, value) => {
    expect(() => loadConfig({ ...HOSTED, [key]: value })).toThrow(new RegExp(key));
    try {
      loadConfig({ ...HOSTED, [key]: value });
    } catch (error) {
      expect((error as Error).message).not.toContain('client-secret-value');
    }
  });
});

describe('who may sign in', () => {
  const settings = {
    adminEmails: ['admin@example.com'],
    allowedEmails: ['@example.com', 'guest@other.org'],
    allowMissingEmailVerified: false,
  };
  const claims = (email: string | null, emailVerified: boolean | null = true) => ({
    subject: 's',
    email,
    emailVerified,
    name: null,
  });

  it('makes listed admins admin and allowed people members', () => {
    expect(roleFor(claims('admin@example.com'), settings)).toBe('admin');
    expect(roleFor(claims('someone@example.com'), settings)).toBe('member');
    expect(roleFor(claims('guest@other.org'), settings)).toBe('member');
  });

  it('turns away unverified, missing and unlisted emails', () => {
    expect(roleFor(claims('admin@example.com', false), settings)).toBeNull();
    expect(roleFor(claims(null), settings)).toBeNull();
    expect(roleFor(claims('someone@other.org'), settings)).toBeNull();
    expect(roleFor(claims('someone@sub.example.com'), settings)).toBeNull();
  });

  it('treats a missing email_verified as unverified unless the setting is on', () => {
    expect(roleFor(claims('admin@example.com', null), settings)).toBeNull();
    const lenient = { ...settings, allowMissingEmailVerified: true };
    expect(roleFor(claims('admin@example.com', null), lenient)).toBe('admin');
    expect(roleFor(claims('admin@example.com', false), lenient)).toBeNull();
    expect(roleFor(claims('someone@other.org', null), lenient)).toBeNull();
  });
});
