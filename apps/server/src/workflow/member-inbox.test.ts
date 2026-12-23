import { describe, expect, it } from 'vitest';
import { messagePrompt } from './member-inbox.ts';

describe('member inbox', () => {
  it('writes one message plainly and several as a list', () => {
    expect(messagePrompt([{ body: ' Use UTC. ' }], 'claude')).toBe(
      '## Message from the user\nUse UTC.\n\nThe user sent this to you directly. Act on it first. If you are still in the middle of something, finish that as well and reply with both. If you had already given your answer, reply to this message only and do not repeat the earlier answer.',
    );
    expect(messagePrompt([{ body: 'One' }, { body: 'Two' }])).toContain(
      '## Message from the user\n- One\n- Two\n',
    );
  });

  it('asks Codex for both answers and never to reply to the new message only', () => {
    expect(messagePrompt([{ body: 'Use UTC.' }], 'codex')).toBe(
      '## Message from the user\nUse UTC.\n\nThe user sent this to you directly while you work. Act on it first, then finish what you were doing and reply with both.',
    );
  });
});
