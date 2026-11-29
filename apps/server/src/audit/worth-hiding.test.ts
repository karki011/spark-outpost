import { describe, expect, it } from 'vitest';
import { worthHiding } from './worth-hiding.ts';

describe('worthHiding', () => {
  it.each([
    ['X_URL', 'http://127.0.0.1:18000/v1/messages'],
    ['API_BASE', 'https://api.example.com/v2/projects/list'],
    ['SOCKET_URL', 'wss://realtime.example.com:8443/socket'],
    ['CALLBACK', 'https://app.example.com/callback?next=/home&page=2'],
    ['DB_HOST', 'db-primary-1.internal.example.com'],
    ['UPSTREAM', 'cache01.internal.example.com:6379'],
    ['BIND', '2001:0db8:85a3:0000:0000:8a2e:0370:7334'],
    ['BIND', '[2001:db8::8a2e:370:7334]:8080'],
    ['DATA_DIR', '/Users/dev/projects/app2/data'],
    ['CERT_FILE', '~/certs/local-dev-2024.pem'],
    ['WIN_DIR', 'C:\\Users\\dev\\app2\\data'],
    ['ADMIN_EMAIL', 'ops-team-42@example.com'],
    ['APP_VERSION', '12.4.1-beta.3+build.77'],
    ['PORT', '3000'],
    ['NODE_ENV', 'development'],
    ['AWS_REGION', 'us-east-1'],
    ['FEATURE_ON', 'true'],
  ])('leaves %s=%s visible', (key, value) => {
    expect(worthHiding(key, value)).toBe(false);
  });

  it.each([
    ['SESSION_ID', 'a1b2c3d4e5f6g7h8i9'],
    ['REQUEST_ID', '550e8400-e29b-41d4-a716-446655440000'],
    ['HOOK_URL', 'https://hooks.example.com/services/T0001/B0002/a1b2c3d4e5f6g7h8i9j0'],
    ['FEED_URL', 'https://api.example.com/feed?sig=a1b2c3d4e5f6g7h8i9j0'],
    ['FEED_URL', 'https://api.example.com/feed?token=hunter2pw'],
    ['FEED_URL', 'https://api.example.com/feed#a1b2c3d4e5f6g7h8i9j0'],
    ['DATABASE_URL', 'postgres://app:hunter2secret@db.example.com/app'],
    ['PROXY_URL', 'http://app:hunter2secret@proxy.example.com:8080/'],
    ['MOUNT', '/run/secrets/a1b2c3d4e5f6g7h8i9'],
    ['SALT', '/aB3dEf9hIjKlMnOp+QrStUv=='],
    ['TENANT', 'a1b2c3d4e5f6g7h8i9.example.com'],
    ['BUILD', '1.0-a8f9e7d6c5b4a3f2e1d0'],
  ])('hides %s=%s', (key, value) => {
    expect(worthHiding(key, value)).toBe(true);
  });

  it.each([
    ['API_KEY', 'tok_live_9f8e7d6c5b4a3210'],
    ['MATHLIB_API_TOKEN', 'plainword'],
    ['STRIPE_KEY', 'rk_live_short'],
    ['DB_PASSWORD', 'hunter2'],
    ['AUTH_URL', 'http://127.0.0.1:18000/auth'],
    ['DB_PASSWORD', 'test_dHar4XY7LxsDOtmnkVtjNVWXLSlXsM'],
    ['DB_PASSWORD', '$uperSecret'],
  ])('keeps hiding %s=%s under a sensitive name', (key, value) => {
    expect(worthHiding(key, value)).toBe(true);
  });

  it.each([
    ['ANTHROPIC_API_KEY', 'test-key'],
    ['DB_PASSWORD', 'changeme'],
    ['API_TOKEN', 'xxxxxxxx'],
    ['OPENAI_API_KEY', 'your-api-key'],
    ['GITHUB_TOKEN', '<token>'],
    ['API_KEY', '${OPENAI_API_KEY}'],
    ['DB_PASSWORD', 'two words'],
    ['API_KEY', 'short'],
  ])('leaves the placeholder or short value %s=%s visible', (key, value) => {
    expect(worthHiding(key, value)).toBe(false);
  });
});
