import { describe, expect, it } from 'vitest';
import type { AttachmentsState } from '../attachments/use-attachments.ts';
import { TURN_FACTS, busyWait } from '../queue/busy-wording.ts';
import { composerHint, composerPlaceholder } from './composer-hint.ts';

function files(state: Partial<AttachmentsState> = {}): AttachmentsState {
  return { items: [], uploading: false, failed: false, ...state } as AttachmentsState;
}

describe('composer hint', () => {
  const claude = { ...TURN_FACTS, agent: 'Claude' };

  it('names no keys during a plain turn, since the placeholder and send button carry them', () => {
    expect(composerHint(files(), true, 'queue')).toBe('');
    expect(composerHint(files(), true, 'now', { ...claude, queued: 2 })).toBe('');
  });

  it('says what Enter does, and why, while the agent waits on sub-agents or a Spark', () => {
    const agents = { ...claude, wait: busyWait([], 2, null) };
    expect(composerHint(files(), true, 'now', agents)).toMatch(
      /^Claude is waiting on 2 sub-agents · Enter to send to Claude now/,
    );
    const spark = { ...claude, wait: busyWait(['Slowpoke'], 0, null) };
    expect(composerHint(files(), true, 'queue', spark)).toMatch(
      /^Claude is waiting on Slowpoke · Enter to queue for Claude · /,
    );
    expect(composerHint(files(), false, 'queue', spark)).toBe('');
  });

  it('keeps the file hints and leaves the keys to the send button when idle', () => {
    expect(composerHint(files({ uploading: true }), true, 'queue')).toBe('Uploading your files…');
    expect(composerHint(files({ failed: true }), false, 'queue')).toBe(
      'Remove or retry the files that failed',
    );
    expect(composerHint(files(), false, 'queue')).toBe('');
  });
});

describe('composer placeholder', () => {
  const idle = { queueing: false, preferred: 'queue' as const };

  it('keeps Spark mentions discoverable on a new chat', () => {
    expect(
      composerPlaceholder({ ...idle, welcome: true, hasRepos: false, hasSparks: true }),
    ).toContain('@ for a Spark');
  });

  it('names only what @ reaches in this chat', () => {
    expect(composerPlaceholder({ ...idle, hasRepos: true, hasSparks: false })).toBe(
      'Ask anything. @ for files, / for commands',
    );
    expect(composerPlaceholder({ ...idle, hasRepos: true, hasSparks: true })).toBe(
      'Ask anything. @ for files or a Spark, / for commands',
    );
    expect(composerPlaceholder({ ...idle, hasRepos: false, hasSparks: true })).toBe(
      'Ask anything. @ for a Spark, / for commands',
    );
    expect(composerPlaceholder({ ...idle, hasRepos: false, hasSparks: false })).toBe(
      'Ask anything. / for commands',
    );
  });

  it('says where a message goes while a turn runs, and on whom the agent waits', () => {
    const running = { queueing: true, hasRepos: true, hasSparks: true };
    expect(composerPlaceholder({ ...running, preferred: 'queue' })).toBe(
      'Queue a message for when this turn ends',
    );
    const busy = { wait: busyWait(['Slowpoke'], 0, null), agent: 'Claude', queued: 0 };
    expect(composerPlaceholder({ ...running, preferred: 'queue', busy })).toBe(
      'Queue a message for Claude, waiting on Slowpoke',
    );
    expect(composerPlaceholder({ ...running, preferred: 'now', busy })).toBe(
      'Send a message to Slowpoke',
    );
  });

  it('says a message asks for changes while a plan waits, whatever Enter is set to', () => {
    const waiting = { queueing: true, planWaiting: true, hasRepos: true, hasSparks: true };
    expect(composerPlaceholder({ ...waiting, preferred: 'queue' })).toBe(
      'Ask for changes to the plan',
    );
    expect(composerPlaceholder({ ...waiting, preferred: 'now' })).toBe(
      'Ask for changes to the plan',
    );
    expect(composerPlaceholder({ ...waiting, queueing: false, preferred: 'queue' })).toBe(
      'Ask anything. @ for files or a Spark, / for commands',
    );
  });
});
