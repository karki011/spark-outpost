import { describe, expect, it } from 'vitest';
import { blockedAddress, callbackUrlOf, CallbackAddressError } from './callback-address.ts';

describe('callback addresses', () => {
  it('accepts a public https address and drops its fragment', () => {
    expect(callbackUrlOf('https://hooks.example.net/spark?run=1#x', 'spark.example.com').href).toBe(
      'https://hooks.example.net/spark?run=1',
    );
  });

  it.each([
    'http://hooks.example.net/x',
    'ftp://hooks.example.net/x',
    'https://user:pass@hooks.example.net/x',
    'https://hooks.example.net:8443/x',
    'https://10.0.0.5/x',
    'https://[::1]/x',
    'https://localhost/x',
    'https://printer.local/x',
    'https://db.internal/x',
    'https://intranet/x',
    'https://spark.example.com/x',
    'not a url',
  ])('refuses %s', (value) => {
    expect(() => callbackUrlOf(value, 'spark.example.com')).toThrow(CallbackAddressError);
  });

  it.each([
    ['127.0.0.1', true],
    ['10.1.2.3', true],
    ['172.20.0.1', true],
    ['192.168.1.1', true],
    ['169.254.169.254', true],
    ['100.100.100.100', true],
    ['::1', true],
    ['fd00::1', true],
    ['fe80::1', true],
    ['::ffff:127.0.0.1', true],
    ['8.8.8.8', false],
    ['2606:4700:4700::1111', false],
    ['not-an-ip', true],
  ])('blocks %s: %s', (address, blocked) => {
    expect(blockedAddress(address)).toBe(blocked);
  });
});
