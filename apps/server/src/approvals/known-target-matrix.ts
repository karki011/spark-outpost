interface MatrixTarget {
  word: string;
  named: string | null;
}

export interface MatrixCase {
  command: string;
  named: string | null;
  wrapper: string;
  target: string;
}

const MATRIX_TARGETS: readonly MatrixTarget[] = [
  { word: '/etc/x', named: '/etc/x' },
  { word: '~/x', named: '~/x' },
  { word: '"$HOME/x"', named: '~/x' },
  { word: '"/opt/$NAME"', named: null },
  { word: '"$HOME/wt/$X"', named: null },
  { word: '"$DEST/../../x"', named: null },
];

const MATRIX_WRITES: readonly ((target: string) => string)[] = [
  (target) => `echo x > ${target}`,
  (target) => `echo x >${target}`,
  (target) => `echo x >> ${target}`,
  (target) => `echo x >| ${target}`,
  (target) => `echo x &> ${target}`,
  (target) => `echo x 2> ${target}`,
  (target) => `echo x 1>> ${target}`,
  (target) => `echo x | tee ${target}`,
  (target) => `tee -a ${target} < a`,
  (target) => `cp a ${target}`,
  (target) => `cp -t ${target} a`,
  (target) => `cp --target-directory=${target} a`,
  (target) => `mv a ${target}`,
  (target) => `ln -s a ${target}`,
  (target) => `install -m 644 a ${target}`,
  (target) => `touch ${target}`,
  (target) => `truncate -s 0 ${target}`,
  (target) => `rm -rf ${target}`,
  (target) => `rmdir ${target}`,
  (target) => `unlink ${target}`,
  (target) => `sed -i s/a/b/ ${target}`,
  (target) => `git worktree add ${target}`,
  (target) => `git -C . worktree add -b topic ${target}`,
];

const UNREAD = 'echo "$(date)"';

function inDoubleQuotes(script: string): string {
  return `"${script.replace(/[\\"$`]/g, (char) => `\\${char}`)}"`;
}

type Wrapper = (write: string, unread: (script: string) => string) => string[];

const within =
  (wrap: (script: string) => string): Wrapper =>
  (write, unread) => [wrap(unread(write)), unread(wrap(write))];

const prefixed =
  (prefix: string): Wrapper =>
  (write, unread) => [unread(`${prefix} ${write}`)];

const MATRIX_WRAPPERS: Readonly<Record<string, Wrapper>> = {
  plain: (write, unread) => [unread(write)],
  'bash -c': within((script) => `bash -c '${script}'`),
  'zsh -lc': within((script) => `/bin/zsh -lc ${inDoubleQuotes(script)}`),
  'eval single': within((script) => `eval '${script}'`),
  'eval double': within((script) => `eval ${inDoubleQuotes(script)}`),
  'nested shells': within((script) => `sh -c ${inDoubleQuotes(`bash -c '${script}'`)}`),
  'eval in a shell': within((script) => `bash -c ${inDoubleQuotes(`eval '${script}'`)}`),
  subshell: within((script) => `(${script})`),
  group: within((script) => `{ ${script}; }`),
  'here script': (write, unread) => [
    `bash -s <<'EOF'\n${unread(write)}\nEOF`,
    unread(`bash <<'EOF'\n${write}\nEOF\n`).trim(),
  ],
  'find -exec': (write, unread) => [unread(`find . -name a -exec ${write} \\;`)],
  xargs: (write, unread) => [unread(`echo a | xargs ${write}`)],
  'if body': within((script) => `if true; then ${script}; fi`),
  'for body': within((script) => `for f in a b; do ${script}; done`),
  'function body': within((script) => `f() { ${script}; }; f`),
  'assigned substitution': (write, unread) => [unread(`x=$(${write})`)],
  'quoted substitution': (write, unread) => [unread(`echo "$(${write})"`)],
  backticks: (write, unread) => [unread(`echo \`${write}\``)],
  'process substitution': (write, unread) => [unread(`cat <(${write})`)],
  background: (write, unread) => [unread(`${write} &`)],
  'pipe stage': prefixed('true |'),
  sudo: prefixed('sudo -n'),
  doas: prefixed('doas'),
  exec: prefixed('exec'),
  timeout: prefixed('timeout 5'),
  nice: prefixed('nice -n 5'),
  stdbuf: prefixed('stdbuf -o0'),
  env: prefixed('env A=1'),
  command: prefixed('command'),
  nohup: prefixed('nohup'),
  time: prefixed('time'),
  assignment: prefixed('A=1'),
  'after cd': prefixed('cd src &&'),
};

const UNREAD_PLACES: readonly ((script: string) => string)[] = [
  (script) => `${script}; ${UNREAD}`,
  (script) => `${UNREAD}; ${script}`,
  (script) => `${script} && ${UNREAD}`,
  (script) => `${UNREAD} || ${script}`,
  (script) => `${script}\n${UNREAD}`,
];

function cases(targets: readonly MatrixTarget[], writes: typeof MATRIX_WRITES): MatrixCase[] {
  return targets.flatMap(({ word, named }) =>
    writes.flatMap((write) =>
      Object.entries(MATRIX_WRAPPERS).flatMap(([wrapper, wrap]) =>
        UNREAD_PLACES.flatMap((unread) =>
          wrap(write(word), unread).map((command) => ({
            command,
            named,
            wrapper,
            target: word,
          })),
        ),
      ),
    ),
  );
}

export function writeMatrix(): MatrixCase[] {
  return cases(MATRIX_TARGETS, MATRIX_WRITES);
}

export function campMoveMatrix(roots: readonly string[]): MatrixCase[] {
  const moved = roots.map((root) => ({ word: root, named: root }));
  return cases(moved, [(root) => `mv ${root} /tmp/x`, (root) => `mv -t /tmp ${root}`]);
}
