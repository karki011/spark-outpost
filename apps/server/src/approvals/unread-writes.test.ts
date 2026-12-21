import { describe, expect, it } from 'vitest';
import { unreadWriteTargets } from './unread-writes.ts';

const at = (command: string) => unreadWriteTargets(command, '/repo', '/home');

describe('unreadWriteTargets', () => {
  it('places the words of a command that writes by their literal part', () => {
    expect(at('cp a "$HOME/.zshrc.$(date +"%s")"')).toEqual([
      '/repo/cp',
      '/repo/a',
      '/home/.zshrc.spark-unknown',
    ]);
  });

  it('keeps a quoted substitution with spaces in one word', () => {
    expect(at('echo "$(date +%s) done" > "logs/$(whoami).txt"')).toEqual([
      '/repo/echo',
      '/repo/logs/spark-unknown.txt',
    ]);
  });

  it('skips flags, assignments and words that start with a variable', () => {
    expect(at('X=/etc/y cp -f "$(pwd)/a" $OUT')).toEqual(['/repo/cp']);
  });

  it('places a word that climbs above its leading variable outside every folder', () => {
    expect(at('eval "$CMD" > "$(pwd)/../../etc/x"')).toContain('/spark-unknown-parent');
  });

  it('finds nothing in a command that writes nothing', () => {
    expect(at('git log "$(git merge-base HEAD main)"..HEAD -- /etc')).toEqual([]);
    expect(at('echo "$(date)" > /dev/null')).toEqual([]);
  });
});
