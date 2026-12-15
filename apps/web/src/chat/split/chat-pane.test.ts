import { describe, expect, it } from 'vitest';
import { chatHeading } from './chat-pane.ts';

describe('the heading of a chat that has no title yet', () => {
  it('says New chat, and New Terminal session for a terminal', () => {
    expect(chatHeading('New chat', false)).toBe('New chat');
    expect(chatHeading('', false)).toBe('New chat');
    expect(chatHeading('New chat', true)).toBe('New Terminal session');
  });

  it('keeps a real title', () => {
    expect(chatHeading('Fix the login', false)).toBe('Fix the login');
  });
});
