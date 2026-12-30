import { describe, expect, it } from 'vitest';
import { rawWriteWords } from './raw-write-scan.ts';

const pathWords = (command: string) =>
  rawWriteWords(command).filter((word) => /^(?:\/|~|\$HOME|\.\.)/.test(word));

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
    expect(rawWriteWords(command)).toEqual(words);
  });

  it.each([
    ['echo "cp a /etc/x" | sh', ['/etc/x']],
    ['echo "run: /bin/cp -t /etc/x a b"', ['/etc/x']],
    ["printf 'touch /etc/x ~/y' | bash", ['/etc/x', '~/y']],
    ['echo "mv a /etc/x; rm -rf ~/old"', ['/etc/x', '~/old']],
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
});
