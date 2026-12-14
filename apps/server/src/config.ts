import { existsSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { z } from 'zod';
import { connectableIdSchema, shareServiceOrigin } from '@spark-outpost/contracts';
import { DEFAULT_BRANCH_PREFIX } from './projects/worktrees.ts';
import { DEFAULT_KEYCHAIN_SERVICE } from './setup/secrets.ts';
import { secretFileKey } from './setup/secret-file.ts';
import { hostedConfigIssues, hostedConfigShape } from './hosted/settings.ts';
import { hostedRunConfigIssues, hostedRunConfigShape } from './hosted/run-settings.ts';

const providerUrl = z
  .url()
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === 'https:' || url.hostname === '127.0.0.1';
  }, 'Provider URLs must use HTTPS, or 127.0.0.1 for local test stubs.')
  .transform((value) => value.replace(/\/$/, ''));

const memorySecretsSchema = z.partialRecord(
  z.union([
    connectableIdSchema,
    z.literal('github'),
    z.enum(['ticket:linear', 'ticket:jira', 'slack:bot', 'slack:user', 'slack:app']),
    z.templateLiteral(['signin:', z.uuid()]),
  ]),
  z.string().min(1),
);

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

const memorySecrets = z
  .string()
  .default('{}')
  .transform((value, context) => {
    const parsed = memorySecretsSchema.safeParse(parseJson(value));
    if (parsed.success) return parsed.data;
    context.addIssue({
      code: 'custom',
      message: 'MEMORY_SECRETS must map connection IDs to keys.',
    });
    return z.NEVER;
  });

const configSchema = z.object({
  DATABASE_URL: z.url(),
  ...hostedConfigShape,
  ...hostedRunConfigShape,
  API_PORT: z.coerce.number().int().positive().default(4318),
  SPARK_HOSTED_SPARK_LOOPBACK: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  ALLOWED_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://127.0.0.1:5173')
    .transform((value) => value.split(',').map((origin) => origin.trim())),
  LEASE_SECONDS: z.coerce.number().int().min(5).default(30),
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(1).default(240),
  ASSISTANT_IDLE_COMPACT_SECONDS: z.coerce
    .number()
    .int()
    .min(1)
    .default(15 * 60),
  ASSISTANT_IDLE_COMPACT_TOKENS: z.coerce.number().int().min(0).default(40_000),
  AUDIT_RETENTION_DAYS: z.coerce.number().int().min(1).default(14),
  OUTCOME_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0.2),
  AGENT_RUNTIME: z.enum(['acp', 'fake']).default('acp'),
  FAKE_ACP_AGENT: z.string().min(1).optional(),
  SECRET_STORE: z.enum(['keychain', 'memory', 'file']).default('keychain'),
  SECRET_FILE: z.string().optional(),
  SECRET_FILE_KEY: z.string().optional(),
  MEMORY_SECRETS: memorySecrets,
  CLI_LOOKUP_LOGIN_SHELL: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  ANTHROPIC_BASE_URL: providerUrl.default('https://api.anthropic.com'),
  OPENAI_BASE_URL: providerUrl.default('https://api.openai.com'),
  TYPESAFE_BASE_URL: providerUrl.default('https://api.typesafe.ai'),
  ZAI_BASE_URL: providerUrl.default('https://api.z.ai/api/anthropic'),
  GITHUB_API_URL: providerUrl.optional(),
  GITHUB_LOGIN_URL: providerUrl.optional(),
  SPARK_GITHUB_APP_CLIENT_ID: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9.]{0,64}$/)
    .default(''),
  SPARK_GITHUB_APP_SLUG: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{0,64}$/)
    .default(''),
  LINEAR_API_URL: providerUrl.optional(),
  ACP_REGISTRY_URL: providerUrl.optional(),
  SLACK_API_URL: providerUrl.optional(),
  SPARK_SLACK_CLIENT_ID: z
    .string()
    .trim()
    .regex(/^(?:\d{1,20}\.\d{1,20})?$/)
    .default(''),
  SPARK_GOOGLE_CLIENT_ID: z
    .string()
    .trim()
    .regex(/^(?:\d{1,30}-[a-z0-9]{1,64}\.apps\.googleusercontent\.com)?$/)
    .default(''),
  SPARK_GOOGLE_CLIENT_SECRET: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{0,100}$/)
    .default(''),
  SPARK_GOOGLE_VERIFIED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  SPARK_MICROSOFT_CLIENT_ID: z
    .string()
    .trim()
    .regex(/^(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})?$/)
    .default(''),
  SPARK_ZOOM_CLIENT_ID: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{0,64}$/)
    .default(''),
  SPARK_CLOUDFLARE_CLIENT_ID: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{0,64}$/)
    .default(''),
  SPARK_SHARE_WORKER_FILE: z.string().trim().max(1024).default(''),
  SPARK_CLOUDFLARED_BIN: z.string().trim().max(1024).default(''),
  SPARK_SHARE_URL: z
    .string()
    .default('')
    .refine(
      (value) => value.trim() === '' || shareServiceOrigin(value) !== null,
      'SPARK_SHARE_URL must be an https origin with no path, or http on a loopback host for tests.',
    )
    .transform((value) => shareServiceOrigin(value)),
  GOOGLE_ACCOUNTS_URL: providerUrl.optional(),
  GOOGLE_OAUTH_URL: providerUrl.optional(),
  GOOGLE_CALENDAR_API_URL: providerUrl.optional(),
  MICROSOFT_LOGIN_URL: providerUrl.optional(),
  MICROSOFT_GRAPH_URL: providerUrl.optional(),
  ZOOM_OAUTH_URL: providerUrl.optional(),
  ZOOM_API_URL: providerUrl.optional(),
  CLOUDFLARE_OAUTH_URL: providerUrl.optional(),
  CLOUDFLARE_API_URL: providerUrl.optional(),
  SPARK_LINK_SCHEME: z
    .string()
    .regex(/^[a-z][a-z0-9-]*$/)
    .optional(),
  KEYCHAIN_SERVICE: z.string().min(1).default(DEFAULT_KEYCHAIN_SERVICE),
  BRANCH_PREFIX: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]*$/)
    .default(DEFAULT_BRANCH_PREFIX),
  BACKUP_DIR: z.string().min(1).optional(),
  MAP_ROOT_PREFIX: z.string().min(1).optional(),
  CLONE_TEST_ROOT: z.string().min(1).optional(),
  PAIRING_TEST_ATTEMPTS_PER_MINUTE: z.coerce.number().int().positive().optional(),
  WEB_ROOT: z.string().min(1).optional(),
  SPARK_APP_VERSION: z.string().min(1).optional(),
  SPARK_LOG_DIR: z.string().min(1).optional(),
  SPARK_DATA_DIR: z.string().min(1).optional(),
  MORNING_BRIEF: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  WEEK_RECAP: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  CHAT_SUGGESTIONS: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  ARCHIVE_SWEEP: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  WORKFLOW_SCHEDULES: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
});

const checkedConfigSchema = configSchema.superRefine((config, context) => {
  for (const issue of [...hostedConfigIssues(config), ...hostedRunConfigIssues(config)]) {
    context.addIssue({ code: 'custom', path: [issue.path], message: issue.message });
  }
  if (config.SECRET_STORE !== 'file') return;
  if (!config.SECRET_FILE || !isAbsolute(config.SECRET_FILE)) {
    context.addIssue({
      code: 'custom',
      path: ['SECRET_FILE'],
      message: 'SECRET_FILE must be an absolute path when SECRET_STORE is file.',
    });
  }
  if (!secretFileKey(config.SECRET_FILE_KEY ?? '')) {
    context.addIssue({
      code: 'custom',
      path: ['SECRET_FILE_KEY'],
      message: 'SECRET_FILE_KEY must be base64 of 32 bytes when SECRET_STORE is file.',
    });
  }
});

export type Config = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = checkedConfigSchema.safeParse(env);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error(
      `Invalid configuration: ${fields}. Run pnpm db:setup to create .local/credentials.env.`,
    );
  }
  return result.data;
}

const REPO_ROOT = resolve(import.meta.dirname, '../../..');
export const LOCAL_DATA_DIR = resolve(REPO_ROOT, '.local');
const RUNS_FROM_CHECKOUT = existsSync(resolve(REPO_ROOT, 'pnpm-workspace.yaml'));

export function sparkDataDir(
  config: Pick<Config, 'SPARK_DATA_DIR'>,
  fromCheckout: boolean = RUNS_FROM_CHECKOUT,
): string {
  const dataDir = config.SPARK_DATA_DIR;
  if (dataDir !== undefined) {
    if (!isAbsolute(dataDir)) throw new Error('SPARK_DATA_DIR must be an absolute path.');
    return dataDir;
  }
  if (fromCheckout) return LOCAL_DATA_DIR;
  throw new Error('SPARK_DATA_DIR is not set, and Spark is not running from a source checkout.');
}
