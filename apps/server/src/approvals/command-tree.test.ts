import { describe, expect, it } from 'vitest';
import { commandDirs, deleteTargets } from './command-dirs.ts';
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

describe('the end of a substitution inside double quotes', () => {
  it.each([
    ['echo "$(case $x in a) cp a /etc/x ;; esac)"', 'cp a /etc/x'],
    ['echo "$(case $x in (a) true ;; b) cp a /etc/x ;; esac)"', 'cp a /etc/x'],
    ['echo "$(true # :)\ncp a /etc/x)"', 'cp a /etc/x'],
    ['echo "$(echo ${a:-)}; cp a /etc/x)"', 'cp a /etc/x'],
    ['echo "$(f() { cp a /etc/x; }; f)"', 'cp a /etc/x'],
  ])('is not taken at a bracket that does not close it: %s', (command, inner) => {
    expect(programs(command).some((program) => program.startsWith(inner))).toBe(true);
  });

  it('keeps the line that opens a here-document, without its body', () => {
    const tree = commandTree('echo "$(cat <<EOF > /etc/x\nrm -rf /etc/y\nEOF\n)"');
    expect(tree.scripts.some((script) => script.includes('> /etc/x'))).toBe(true);
    expect(programs('echo "$(cat <<EOF > /etc/x\nrm -rf /etc/y\nEOF\n)"')).not.toContain(
      'rm -rf /etc/y',
    );
  });

  it('is found without failing however deep the nesting goes', () => {
    const deep = `${'echo "$( '.repeat(10000)}date${' )"'.repeat(10000)}`;
    expect(commandTree(deep).opaque).toBe(true);
  });
});

describe('here-text fed to a shell', () => {
  it.each([
    ["bash <<< 'mv /work/app /tmp/x'", 'mv /work/app /tmp/x'],
    ['sh <<< "rm -rf /work/app"', 'rm -rf /work/app'],
    ["bash <<'EOF'\ngit worktree add /opt/w\nEOF", 'git worktree add /opt/w'],
    [`zsh -lc "bash <<< 'echo K=1 > .env'"`, 'echo K=1 .env'],
  ])('is entered like a script given with -c: %s', (command, inner) => {
    expect(programs(command)).toContain(inner);
  });

  it('is not entered when it goes to a program that only reads it', () => {
    expect(programs("cat <<< 'rm -rf /etc/x'")).not.toContain('rm -rf /etc/x');
  });
});

describe('a script given to a shell with -c or as here-text', () => {
  const deleted = (command: string) => deleteTargets(commandTree(command), '/work/app', '/home');

  it.each([
    "cd /etc; bash <<< 'rm x'",
    'cd /etc && sh <<EOF\nrm x\nEOF',
    "cd /etc; bash -c 'rm x'",
    "cat <<EOF\nnote\nEOF\ncd /etc; bash <<< 'rm x'",
  ])('starts where the commands before it left the shell: %s', (command) => {
    expect(deleted(command)).toContain('/etc/x');
  });

  it.each(["bash <<< 'rm x'; cd /etc", "bash -c 'rm x'; cd /etc", "bash <<< 'cd /etc'; rm x"])(
    'is not moved by a later change, and does not move what follows: %s',
    (command) => {
      expect(deleted(command)).toEqual(['/work/app/x']);
    },
  );

  it.each([
    "source /dev/stdin <<< 'cd /etc'; rm x",
    '. /dev/stdin <<EOF\ncd /etc\nEOF\nrm x',
    'eval "$(cat <<EOF\ncd /etc\nEOF\n)"; rm x',
    "ssh host <<< 'cd /etc'; rm x",
  ])('moves what follows when it is not a shell of its own that reads it: %s', (command) => {
    expect(deleted(command)).toEqual(expect.arrayContaining(['/work/app/x', '/etc/x']));
  });

  it('stops at a shell of its own on the way out', () => {
    expect(deleted(`bash -c ". /dev/stdin <<< 'cd /etc'"; rm x`)).toEqual(['/work/app/x']);
  });

  it('lets eval move the shell it runs in', () => {
    expect(deleted("eval 'cd /etc'; rm x")).toContain('/etc/x');
  });

  it('still reports every directory a nested script moves to', () => {
    expect(commandDirs(commandTree("bash -c 'cd /etc && ls'"), '/work/app', '/home')).toEqual(
      expect.arrayContaining(['/work/app', '/etc']),
    );
  });
});

describe('the directories of a command with many nested scripts', () => {
  function counted(command: string) {
    const tree = commandTree(command);
    const reads = { count: 0 };
    tree.commands = new Proxy(tree.commands, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads.count += 1;
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    return { tree, reads };
  }

  it.each([
    ["bash -c 'true'", 2],
    ["bash -c 'cd /etc; rm x'", 3],
    ['echo "$(cd /etc; pwd)"', 3],
  ])('are found by reading each command a fixed number of times: %s', (part, perPart) => {
    const { tree, reads } = counted(Array.from({ length: 2000 }, () => part).join('; '));
    expect(tree.commands).toHaveLength(2000 * perPart);
    reads.count = 0;
    commandDirs(tree, '/work/app', '/home');
    deleteTargets(tree, '/work/app', '/home');
    expect(reads.count).toBeLessThanOrEqual(6 * tree.commands.length);
  });

  it('places a delete after two thousand shells of their own where the outer shell is', () => {
    const shells = Array.from({ length: 2000 }, () => "bash -c 'cd /etc'").join('; ');
    expect(deleteTargets(commandTree(`${shells}; cd /srv; rm x`), '/work/app', '/home')).toEqual([
      '/work/app/x',
      '/srv/x',
    ]);
  });
});

describe('a directory change inside a substitution', () => {
  const deleted = (command: string) => deleteTargets(commandTree(command), '/work/app', '/home');

  it('stays inside the substitution', () => {
    expect(deleted('echo "$(cd /etc; pwd)"; rm local.txt')).toEqual(['/work/app/local.txt']);
  });

  it('places what the substitution itself deletes', () => {
    expect(deleted('echo "$(cd /etc; rm x)"')).toContain('/etc/x');
    expect(deleted('cd /etc; echo "$(rm x)"')).toContain('/etc/x');
  });
});

describe('a redirect that overwrites with >|', () => {
  it('is one command, with the file as its redirect target', () => {
    expect(splitSimpleCommands('echo x >| /etc/x')).toEqual([['echo', 'x', '/etc/x']]);
  });
});
