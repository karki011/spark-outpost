import { routePattern, type RoutePattern } from '../api/route-match.ts';
import { oidcClient, type OidcClient } from './oidc-client.ts';
import { hostedSettingsOf, type HostedSettings } from './settings.ts';

export interface HostedAccess {
  settings: HostedSettings;
  oidc: OidcClient;
}

export const SIGN_IN_PATH = '/api/hosted/sign-in';
export const CALLBACK_PATH = '/api/hosted/callback';
export const APP_AUTHORIZE_PATH = '/api/hosted/app/authorize';
export const APP_TOKEN_ROUTE = 'POST /api/hosted/app/token';

export const PUBLIC_ROUTES = [
  'GET /api/health',
  `GET ${SIGN_IN_PATH}`,
  `GET ${CALLBACK_PATH}`,
  `GET ${APP_AUTHORIZE_PATH}`,
  APP_TOKEN_ROUTE,
] as const;

export const COOKIE_ONLY_ROUTES = [
  'GET /api/hosted/app/requests/:id',
  'POST /api/hosted/app/requests/:id',
  'GET /api/hosted/agent-tokens',
  'POST /api/hosted/agent-tokens',
  'DELETE /api/hosted/agent-tokens/:id',
] as const;

export const AGENT_ROUTES = [
  'GET /api/agent/repositories',
  'POST /api/agent/runs',
  'GET /api/agent/runs/:id',
  'POST /api/agent/runs/:id/messages',
  'POST /api/agent/runs/:id/stop',
  'POST /api/agent/mcp',
] as const;

export const SPARK_RUN_ROUTES = [
  'GET /api/spark-run/runs',
  'GET /api/spark-run/summary',
  'POST /api/spark-run/work-items',
  'GET /api/spark-run/work-items/:id',
  'PATCH /api/spark-run/work-items/:id',
  'DELETE /api/spark-run/work-items/:id',
  'GET /api/conversations/:id/tags',
  'PUT /api/conversations/:id/tags',
] as const;

export const HOSTED_RUN_ROUTES = [
  'GET /api/spark-run/new-run',
  'POST /api/spark-run/new-run',
  'GET /api/spark-run/chats/:id/view',
  'POST /api/spark-run/chats/:id/messages',
  'POST /api/spark-run/chats/:id/stop',
  'POST /api/spark-run/chats/:id/cards/:cardId',
  'POST /api/spark-run/chats/:id/publish',
] as const;

export const HOSTED_PROVIDER_ROUTES = [
  'GET /api/spark-run/providers',
  'PUT /api/spark-run/providers/:provider/key',
  'DELETE /api/spark-run/providers/:provider/key',
] as const;

export const SIGNED_IN_ROUTES = [
  'GET /api/hosted/me',
  'POST /api/hosted/sign-out',
  'POST /api/hosted/app/sign-out',
  ...SPARK_RUN_ROUTES,
  ...HOSTED_RUN_ROUTES,
  ...HOSTED_PROVIDER_ROUTES,
] as const;

export const publicPatterns: readonly RoutePattern[] = PUBLIC_ROUTES.map(routePattern);
export const signedInPatterns: readonly RoutePattern[] = SIGNED_IN_ROUTES.map(routePattern);
export const cookieOnlyPatterns: readonly RoutePattern[] = COOKIE_ONLY_ROUTES.map(routePattern);
export const agentPatterns: readonly RoutePattern[] = AGENT_ROUTES.map(routePattern);
export const originFreePatterns: readonly RoutePattern[] = [routePattern(APP_TOKEN_ROUTE)];

export function hostedAccess(settings: HostedSettings, fetchImpl: typeof fetch): HostedAccess {
  return {
    settings,
    oidc: oidcClient({
      issuer: settings.issuer,
      clientId: settings.clientId,
      clientSecret: settings.clientSecret,
      redirectUri: `${settings.publicOrigin}${CALLBACK_PATH}`,
      fetch: fetchImpl,
    }),
  };
}

export function hostedAccessOf(
  config: Parameters<typeof hostedSettingsOf>[0],
  fetchImpl: typeof fetch,
): HostedAccess | null {
  const settings = hostedSettingsOf(config);
  return settings ? hostedAccess(settings, fetchImpl) : null;
}
