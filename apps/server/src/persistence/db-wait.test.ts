import { describe, expect, it } from 'vitest';
import { SLOW_CONNECT_MARKER, SLOW_CONNECT_MS, slowConnectWarning } from './db.ts';

const FULL = { total: 8, idle: 0, waiting: 3, max: 8 };

describe('slowConnectWarning', () => {
  it('says nothing for a connection that arrived quickly', () => {
    expect(slowConnectWarning(SLOW_CONNECT_MS - 1, FULL)).toBeNull();
  });

  it('reports the wait with how busy the pool was when the request asked', () => {
    expect(slowConnectWarning(4200.4, FULL)).toBe(
      `${SLOW_CONNECT_MARKER} of 4200 ms: 8 of 8 connections busy, 3 more waiting`,
    );
  });
});
