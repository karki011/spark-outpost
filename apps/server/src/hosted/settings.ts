import { z } from 'zod';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const EMAIL = z.email();
const DOMAIN_ENTRY =
  /^@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const LISTEN_HOST = /^(?:[0-9a-f.:]{2,45}|[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?)$/i;
const CLIENT_ID = /^[\x21-\x7e]{1,256}$/;
const CLIENT_SECRET = /^[\x21-\x7e]{1,512}$/;

export const LOCAL_API_HOST = '127.0.0.1';

function entries(value: string): string[] {
  return value
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
}

export const hostedConfigShape = {
  SPARK_DEPLOYMENT: z.enum(['local', 'hosted']).default('local'),
  API_HOST: z.string().trim().regex(LISTEN_HOST).default(LOCAL_API_HOST),
  SPARK_PUBLIC_URL: z.string().trim().optional(),
  SPARK_NAME: z.string().trim().max(60).optional(),
  OIDC_ISSUER: z.string().trim().optional(),
  OIDC_CLIENT_ID: z.string().trim().optional(),
  OIDC_CLIENT_SECRET: z.string().trim().optional(),
  SPARK_ADMIN_EMAILS: z.string().default('').transform(entries),
  SPARK_ALLOWED_EMAILS: z.string().default('').transform(entries),
  OIDC_ALLOW_MISSING_EMAIL_VERIFIED: z.enum(['true', 'false']).default('false'),
};

interface HostedConfigFields {
  SPARK_DEPLOYMENT: 'local' | 'hosted';
  API_HOST: string;
  SPARK_PUBLIC_URL?: string | undefined;
  SPARK_NAME?: string | undefined;
  OIDC_ISSUER?: string | undefined;
  OIDC_CLIENT_ID?: string | undefined;
  OIDC_CLIENT_SECRET?: string | undefined;
  SPARK_ADMIN_EMAILS: string[];
  SPARK_ALLOWED_EMAILS: string[];
  OIDC_ALLOW_MISSING_EMAIL_VERIFIED: 'true' | 'false';
}

export interface HostedSettings {
  publicOrigin: string;
  publicHost: string;
  name: string;
  issuer: string;
  clientId: string;
  clientSecret: string | null;
  adminEmails: readonly string[];
  allowedEmails: readonly string[];
  allowMissingEmailVerified: boolean;
}

function parsedUrl(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function secureOrLoopback(url: URL): boolean {
  return (
    url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))
  );
}

export function publicOriginOf(value: string | undefined): string | null {
  const url = parsedUrl(value);
  if (!url || !secureOrLoopback(url) || url.username || url.password) return null;
  if (url.pathname !== '/' || url.search || url.hash) return null;
  return url.origin;
}

function issuerOf(value: string | undefined): string | null {
  const url = parsedUrl(value);
  if (!url || !secureOrLoopback(url) || url.username || url.password) return null;
  if (url.search || url.hash) return null;
  return value ?? null;
}

type Issue = { path: string; message: string };

export function hostedConfigIssues(config: HostedConfigFields): Issue[] {
  if (config.SPARK_DEPLOYMENT === 'local') {
    return config.API_HOST === LOCAL_API_HOST
      ? []
      : [
          {
            path: 'API_HOST',
            message: 'API_HOST must be 127.0.0.1 unless SPARK_DEPLOYMENT is hosted.',
          },
        ];
  }
  const issues: Issue[] = [];
  if (!publicOriginOf(config.SPARK_PUBLIC_URL)) {
    issues.push({
      path: 'SPARK_PUBLIC_URL',
      message: 'SPARK_PUBLIC_URL must be an https origin with no path.',
    });
  }
  if (!issuerOf(config.OIDC_ISSUER)) {
    issues.push({ path: 'OIDC_ISSUER', message: 'OIDC_ISSUER must be an https URL.' });
  }
  if (!CLIENT_ID.test(config.OIDC_CLIENT_ID ?? '')) {
    issues.push({ path: 'OIDC_CLIENT_ID', message: 'OIDC_CLIENT_ID is required.' });
  }
  const secret = config.OIDC_CLIENT_SECRET ?? '';
  if (secret !== '' && !CLIENT_SECRET.test(secret)) {
    issues.push({ path: 'OIDC_CLIENT_SECRET', message: 'OIDC_CLIENT_SECRET is malformed.' });
  }
  const admins = config.SPARK_ADMIN_EMAILS;
  if (admins.length === 0 || admins.some((entry) => !EMAIL.safeParse(entry).success)) {
    issues.push({
      path: 'SPARK_ADMIN_EMAILS',
      message: 'SPARK_ADMIN_EMAILS must list at least one email address.',
    });
  }
  const allowed = config.SPARK_ALLOWED_EMAILS;
  if (allowed.some((entry) => !EMAIL.safeParse(entry).success && !DOMAIN_ENTRY.test(entry))) {
    issues.push({
      path: 'SPARK_ALLOWED_EMAILS',
      message: 'SPARK_ALLOWED_EMAILS takes email addresses and @domain entries.',
    });
  }
  return issues;
}

export function hostedSettingsOf(config: HostedConfigFields): HostedSettings | null {
  if (config.SPARK_DEPLOYMENT !== 'hosted') return null;
  const publicOrigin = publicOriginOf(config.SPARK_PUBLIC_URL);
  const issuer = issuerOf(config.OIDC_ISSUER);
  if (!publicOrigin || !issuer || !config.OIDC_CLIENT_ID) {
    throw new Error('Hosted settings were not checked before use.');
  }
  const publicHost = new URL(publicOrigin).host;
  return {
    publicOrigin,
    publicHost,
    name: config.SPARK_NAME || publicHost,
    issuer,
    clientId: config.OIDC_CLIENT_ID,
    clientSecret: config.OIDC_CLIENT_SECRET || null,
    adminEmails: config.SPARK_ADMIN_EMAILS,
    allowedEmails: config.SPARK_ALLOWED_EMAILS,
    allowMissingEmailVerified: config.OIDC_ALLOW_MISSING_EMAIL_VERIFIED === 'true',
  };
}
