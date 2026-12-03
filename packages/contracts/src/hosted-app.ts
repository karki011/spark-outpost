import { z } from 'zod';

export const HOSTED_APP_CALLBACK_PATH = '/hosted-spark/callback';
export const HOSTED_APP_DEVICE_MAX = 60;
export const HOSTED_APP_CONNECT_PAGE = '/connect-app/';

const SECRET = /^[A-Za-z0-9_-]{43}$/;
const STATE = /^[A-Za-z0-9_-]{16,128}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

export const hostedAppSecretSchema = z.string().regex(SECRET);

export const hostedAppAuthorizeQuerySchema = z.object({
  redirect_uri: z.string().min(1).max(100),
  state: z.string().regex(STATE),
  code_challenge: z.string().regex(SECRET),
  code_challenge_method: z.literal('S256'),
  device: z.string().trim().min(1).max(200),
});
export type HostedAppAuthorizeQuery = z.infer<typeof hostedAppAuthorizeQuerySchema>;

export const hostedAppRequestViewSchema = z.object({
  device: z.string(),
  sparkName: z.string(),
  email: z.string().nullable(),
  account: z.string(),
  expiresAt: z.string(),
});
export type HostedAppRequestView = z.infer<typeof hostedAppRequestViewSchema>;

export const hostedAppAnswerSchema = z.strictObject({
  answer: z.enum(['allow', 'cancel']),
  account: z.string().min(1).max(100),
});
export type HostedAppAnswer = z.infer<typeof hostedAppAnswerSchema>;

export const hostedAppAnswerResultSchema = z.object({ redirect: z.string() });
export type HostedAppAnswerResult = z.infer<typeof hostedAppAnswerResultSchema>;

export const hostedAppTokenRequestSchema = z.strictObject({
  code: z.string().regex(SECRET),
  code_verifier: z.string().regex(VERIFIER),
  redirect_uri: z.string().min(1).max(100),
});
export type HostedAppTokenRequest = z.infer<typeof hostedAppTokenRequestSchema>;

export const hostedAppTokenResponseSchema = z.object({
  token: z.string().regex(SECRET),
  expiresAt: z.string(),
});
export type HostedAppTokenResponse = z.infer<typeof hostedAppTokenResponseSchema>;

export function deviceLabel(value: string): string {
  const trimmed = value
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [...trimmed].slice(0, HOSTED_APP_DEVICE_MAX).join('') || 'a computer';
}
