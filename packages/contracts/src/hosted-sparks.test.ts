import { describe, expect, it } from 'vitest';
import { deviceLabel } from './hosted-app.ts';
import { parseHostedAddress, repositoryKey } from './hosted-sparks.ts';

const STRICT = { ownHostname: 'my-mac.tail1234.ts.net', allowLoopback: false };

describe('a hosted Spark address', () => {
  it('takes a plain https name, with or without the scheme', () => {
    expect(parseHostedAddress('spark.example.com', STRICT)).toEqual({
      ok: true,
      origin: 'https://spark.example.com',
      hostname: 'spark.example.com',
    });
    expect(parseHostedAddress(' https://Spark.Example.com/ ', STRICT)).toMatchObject({
      ok: true,
      origin: 'https://spark.example.com',
    });
  });

  it('refuses other schemes, logins, paths, ports, IPs and this computer', () => {
    const problem = (input: string) => {
      const parsed = parseHostedAddress(input, STRICT);
      return parsed.ok ? null : parsed.problem;
    };
    expect(problem('')).toBe('empty');
    expect(problem('http://spark.example.com')).toBe('scheme');
    expect(problem('ftp://spark.example.com')).toBe('scheme');
    expect(problem('https://me:pw@spark.example.com')).toBe('shape');
    expect(problem('https://spark.example.com/team')).toBe('shape');
    expect(problem('https://spark.example.com?x=1')).toBe('shape');
    expect(problem('https://spark.example.com#x')).toBe('shape');
    expect(problem('https://spark.example.com:8443')).toBe('shape');
    expect(problem('https://192.168.1.4')).toBe('host');
    expect(problem('https://[::1]')).toBe('host');
    expect(problem('https://localhost')).toBe('host');
    expect(problem('http://localhost:4618')).toBe('scheme');
    expect(problem('https://my-mac.tail1234.ts.net')).toBe('own');
  });

  it('takes a loopback http address only when a dev setting allows it', () => {
    const dev = { ownHostname: null, allowLoopback: true };
    expect(parseHostedAddress('http://localhost:4618', dev)).toMatchObject({
      ok: true,
      origin: 'http://localhost:4618',
    });
    expect(parseHostedAddress('http://127.0.0.1:4618', dev)).toMatchObject({ ok: true });
    expect(parseHostedAddress('http://spark.example.com', dev)).toMatchObject({ ok: false });
  });
});

describe('a repository key', () => {
  it('matches https, ssh and scp forms of the same repository', () => {
    const key = 'github.com/acme/web';
    expect(repositoryKey('https://github.com/acme/web.git')).toBe(key);
    expect(repositoryKey('https://github.com/Acme/Web/')).toBe(key);
    expect(repositoryKey('git@github.com:acme/web.git')).toBe(key);
    expect(repositoryKey('ssh://git@github.com/acme/web')).toBe(key);
    expect(repositoryKey('file:///tmp/web')).toBeNull();
    expect(repositoryKey('not a remote')).toBeNull();
  });
});

describe('a device label', () => {
  it('is one short line of text', () => {
    expect(deviceLabel('  Maya’s\n\tMac  ')).toBe('Maya’s Mac');
    expect(deviceLabel('x'.repeat(80))).toHaveLength(60);
    expect(deviceLabel('\u0000')).toBe('a computer');
  });
});
