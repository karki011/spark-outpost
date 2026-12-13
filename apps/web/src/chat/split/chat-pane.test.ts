import { describe, expect, it } from 'vitest';
import { campChatTitle } from '@spark-outpost/contracts';
import { chatHeading } from './chat-pane.ts';

describe('the heading of a chat that has no title yet', () => {
  it('says New thread in a camp, New chat outside one and New Terminal session for a terminal', () => {
    expect(chatHeading('New chat', true, false)).toBe('New thread');
    expect(chatHeading('', false, false)).toBe('New chat');
    expect(chatHeading('New chat', true, true)).toBe('New Terminal session');
  });

  it('keeps a real title', () => {
    expect(chatHeading('Fix the login', true, false)).toBe('Fix the login');
  });

  it('heads a camp conversation without its camp name, which the crumb already shows', () => {
    expect(chatHeading('Camp conversation · shop', true, false)).toBe('Camp conversation');
    expect(chatHeading('Camp conversation · shop', false, false)).toBe('Camp conversation · shop');
  });

  it('names a camp conversation without its camp where the camp is already shown', () => {
    expect(campChatTitle('Camp conversation · shop')).toBe('Camp conversation');
    expect(campChatTitle('Refund endpoint')).toBe('Refund endpoint');
  });
});
