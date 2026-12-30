import { describe, expect, it } from 'vitest';
import { commandTree } from './command-tree.ts';
import { splitSimpleCommands } from './commands.ts';

const programs = (command: string) => commandTree(command).commands.map((words) => words.join(' '));

describe('a command with a substitution inside double quotes', () => {
  it('is marked unread and its other commands are still read', () => {
    const tree = commandTree('cp a /etc/x; echo "$(date)"');
    expect(tree.opaque).toBe(true);
    expect(programs('cp a /etc/x; echo "$(date)"')).toContain('cp a /etc/x');
  });

  it('has the commands inside the substitution read too', () => {
    expect(programs('echo "$(cp a "$HOME/x")"')).toContain('cp a $HOME/x');
    expect(programs('echo "`touch /etc/x`"')).toContain('touch /etc/x');
    expect(programs('echo "$(echo "$(rm -rf /etc/x)")"')).toContain('rm -rf /etc/x');
  });

  it('does not read here-text inside the substitution as commands', () => {
    const command = 'git commit -m "$(cat <<\'EOF\'\nrm -rf /etc/x\nEOF\n)"';
    expect(programs(command)).not.toContain('rm -rf /etc/x');
  });

  it.each([
    ['eval \'cp a /etc/x\'; echo "$(date)"', 'cp a /etc/x'],
    ['bash -c \'eval "mv . /tmp/x"\'; echo "$(date)"', 'mv . /tmp/x'],
    ['find . -exec touch /etc/x \\;; echo "$(date)"', 'touch /etc/x'],
    ['sudo -n env A=1 cp a /etc/x; echo "$(date)"', 'cp a /etc/x'],
  ])('enters the same constructs as a command it reads whole: %s', (command, inner) => {
    expect(programs(command)).toContain(inner);
  });

  it('lists every script it entered', () => {
    const tree = commandTree(`bash -c 'echo x > /etc/x'; eval 'echo y > /etc/y'; echo "$(date)"`);
    expect([...tree.scripts].sort()).toEqual(['date', 'echo x > /etc/x', 'echo y > /etc/y']);
  });
});

describe('a redirect that overwrites with >|', () => {
  it('is one command, with the file as its redirect target', () => {
    expect(splitSimpleCommands('echo x >| /etc/x')).toEqual([['echo', 'x', '/etc/x']]);
  });
});
