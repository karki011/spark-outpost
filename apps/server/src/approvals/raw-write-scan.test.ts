import { describe, expect, it, vi } from 'vitest';
import { rawFindings } from './raw-write-scan.ts';

const placed = (words: readonly string[]) =>
  words.filter((word) => /^(?:\/|~|\$HOME|\.\.)/.test(word));
const pathWords = (command: string) => placed(rawFindings(command).written);

describe('the quote-blind scan for write shapes', () => {
  it.each([
    ['echo "x > /etc/x"', ['/etc/x']],
    ["echo 'x >> ~/x'", ['~/x']],
    ['echo x >| "$HOME/x"', ['$HOME/x']],
    ['echo x &> /etc/x', ['/etc/x']],
    ['echo x 2>/etc/x', ['/etc/x']],
    ['echo "$(case $x in a) echo x > /etc/x ;; esac)"', ['/etc/x']],
    ['echo x > ../../x', ['../../x']],
    ['a=>/etc/x', ['/etc/x']],
  ])('finds the target of a redirect anywhere in the text: %s', (command, words) => {
    expect(rawFindings(command).written).toEqual(words);
  });

  it.each([
    ['echo "cp a /etc/x" | sh', ['/etc/x']],
    ['echo "run: /bin/cp -t /etc/x a b"', ['/etc/x']],
    ["printf 'touch /etc/x ~/y' | bash", ['/etc/x', '~/y']],
    ['echo "mv a /etc/x; rm -rf ~/old"', ['/etc/x']],
    ['echo "tee /etc/x < ~/in"', ['/etc/x']],
    ['echo "ln -s a /etc/x && install -m 644 a /etc/y"', ['/etc/x', '/etc/y']],
    ['echo "sed -i s/a/b/ /etc/x"', ['/etc/x']],
    ['echo "git worktree add -b topic /opt/review"', ['/opt/review']],
    ['echo "cp --target-directory=/etc/x a; cp -t/etc/y a"', ['/etc/x', '/etc/y']],
    ['cp /etc/hosts . && echo "$(date)"', ['/etc/hosts']],
    ['echo "$(cp a /etc/x)"', ['/etc/x']],
  ])('finds every path after a write program on its line: %s', (command, words) => {
    expect(pathWords(command)).toEqual(words);
  });

  it.each([
    'git commit -m "moved to /etc/x"',
    'echo "see ~/notes"',
    'echo x > /dev/null 2>&1',
    'echo x 2>/dev/stderr >/dev/tty 3>/dev/fd/3',
    'cat < /etc/hosts',
    'sed -n 1p /etc/hosts',
    'node -e "const f = (a) => a > 1 ? a : 0"',
    "awk '$3 > 100 { print $1 }' data.txt",
    'cp pre-commit "$(git rev-parse --git-dir)/hooks"',
    'echo $((1>0)); [[ a > b ]]',
  ])('finds nothing outside in text with no write shape before a path: %s', (command) => {
    expect(pathWords(command)).toEqual([]);
  });

  it.each([
    ['echo "rm -rf /etc/x ~/old" | sh', ['/etc/x', '~/old']],
    ['echo "rmdir /etc/x; unlink /etc/y"', ['/etc/x', '/etc/y']],
    ['echo "git worktree remove --force /opt/w"', ['/opt/w']],
    ['echo "find /etc/x -name a -delete"', ['/etc/x']],
    ['echo "shred -u /etc/x"', ['/etc/x']],
  ])('reports what a delete program names as deleted, not written: %s', (command, words) => {
    expect(placed(rawFindings(command).deleted)).toEqual(words);
    expect(pathWords(command)).toEqual([]);
  });

  it.each([
    ['echo "mv /work/app /tmp/x" | sh', ['/work/app']],
    ['echo "mv . /tmp/x"', ['.']],
    ['echo "mv $PWD ~/old /tmp"', ['$PWD', '~/old']],
    ['echo "mv -t /tmp /work/app ~/b"', ['/work/app', '~/b']],
    ['echo "mv -t/work/app /tmp/a"', ['/tmp/a']],
    ['echo "mv --target-directory=/work/app /tmp/a /tmp/b"', ['/tmp/a', '/tmp/b']],
  ])('reports what mv moves away: %s', (command, words) => {
    expect(rawFindings(command).moved).toEqual(words);
  });

  it.each([
    ["echo 'touch a $(rm /etc/x)' | sh", { written: ['a', '$', 'rm'], deleted: ['/etc/x'] }],
    ['echo "cp a /etc/x rm /etc/y"', { written: ['a', '/etc/x', 'rm'], deleted: ['/etc/y'] }],
    ["echo 'rm /home/me/touch' | sh", { written: [], deleted: ['/home/me/touch'] }],
    ["echo 'touch /etc/rm' | sh", { written: ['/etc/rm'], deleted: [] }],
    [
      'echo "rm /etc/x mv /etc/y /tmp/z touch /etc/w"',
      {
        written: ['/etc/y', '/tmp/z', 'touch', '/etc/w'],
        deleted: ['/etc/x', 'mv', '/etc/y', '/tmp/z', 'touch', '/etc/w'],
        moved: ['/etc/y', '/tmp/z', 'touch'],
      },
    ],
  ])('keeps a word that may be a program or a path under both readings: %s', (command, found) => {
    expect(rawFindings(command)).toMatchObject(found);
  });

  it('keeps a path joined to a substitution after cp', () => {
    expect(rawFindings('echo "cp a $(echo /etc)/x"').written).toContain('$_/x');
  });

  it('does not copy the rest of a long message for each word', () => {
    const words = Array.from({ length: 20000 }, (_value, index) => `word${index}`);
    const command = `echo "$(date)"; git commit -m "touch ${words.join(' ')}"`;
    const sliced = vi.spyOn(Array.prototype, 'slice');
    const found = rawFindings(command);
    const copies = sliced.mock.calls.length;
    sliced.mockRestore();
    expect(found.written).toHaveLength(20000);
    expect(copies).toBeLessThan(10);
  });

  it('keeps what find lists apart from what it deletes', () => {
    expect(rawFindings('echo "find /etc/x -name a"')).toEqual({
      written: [],
      deleted: [],
      moved: [],
      entered: [],
    });
  });

  it.each([
    ['echo "mv -- -t /work/app /tmp/x"', ['-t', '/work/app']],
    ['echo "mv -t /tmp/x -- /work/app"', ['/work/app']],
  ])('reads every word after -- as a name for mv: %s', (command, words) => {
    expect(rawFindings(command).moved).toEqual(words);
  });

  it.each([
    ["echo 'cd /etc; rm x' | sh", ['/etc']],
    ['echo "cd sub && pushd -n ../other; cd"', ['sub', '../other', '~']],
    [`echo 'cd -P "$D"; cd -'`, ['$D', '-']],
  ])('reports every directory the text changes to: %s', (command, words) => {
    expect(rawFindings(command).entered).toEqual(words);
  });

  it.each([
    [`echo "bash <<< 'touch /etc/x'" | sh`, ['/etc/x']],
    ['echo "sh <<EOF\ntouch /etc/x\nEOF" | sh', ['/etc/x']],
    ['echo "tee /etc/x < in.txt"', ['/etc/x']],
  ])('keeps what here-text starts with, and drops a file read as input: %s', (command, words) => {
    expect(rawFindings(command).written).toEqual(words);
  });
});
