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
  'case arm in a quoted substitution': within(
    (script) => `echo "$(case $x in a) ${script} ;; esac)"`,
  ),
  'case arm in a quoted substitution in a shell': within(
    (script) => `bash -c 'echo "$(case $x in a) ${script} ;; esac)"'`,
  ),
  'case arm in a quoted substitution in eval': within(
    (script) => `eval 'echo "$(case $x in a|b) ${script} ;; *) true ;; esac)"'`,
  ),
  'function in a quoted substitution in a shell': within(
    (script) => `bash -c 'echo "$(f() { ${script}; }; f)"'`,
  ),
  'comment with a bracket in a quoted substitution': within(
    (script) => `bash -c 'echo "$(true # :)\n${script})"'`,
  ),
  subshell: within((script) => `(${script})`),
  group: within((script) => `{ ${script}; }`),
  'here-string to a shell': within((script) => `bash <<< '${script}'`),
  'here-string in double quotes': within((script) => `sh <<< ${inDoubleQuotes(script)}`),
  'here-string to a shell in a shell': within(
    (script) => `zsh -lc ${inDoubleQuotes(`bash <<< '${script}'`)}`,
  ),
  'here-document in a shell': within(
    (script) => `zsh -lc ${inDoubleQuotes(`bash <<'EOF'\n${script}\nEOF`)}`,
  ),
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

const HERE_OPENER_WRITES: typeof MATRIX_WRITES = [
  (target) => `cat <<EOF > ${target}\nhi\nEOF\n`,
  (target) => `cat <<EOF >> ${target}\nhi\nEOF\n`,
  (target) => `cat <<EOF | tee ${target}\nhi\nEOF\n`,
  (target) => `cat <<-EOF 2> ${target}\nhi\nEOF\n`,
];

const HERE_OPENER_NESTINGS: readonly ((script: string) => string)[] = [
  (script) => `echo "$(${script})"`,
  (script) => `bash -c 'echo "$(${script})"'`,
  (script) => `eval 'echo "$(${script})"'`,
  (script) => `/bin/zsh -lc ${inDoubleQuotes(`echo "$(${script})"`)}`,
  (script) => `git commit -m "$(${script})"`,
];

export function hereOpenerMatrix(): MatrixCase[] {
  return MATRIX_TARGETS.flatMap(({ word, named }) =>
    HERE_OPENER_WRITES.flatMap((write) =>
      HERE_OPENER_NESTINGS.flatMap((nest, index) =>
        UNREAD_PLACES.map((unread) => ({
          command: unread(nest(write(word))),
          named,
          wrapper: `here-document opener ${index + 1}`,
          target: word,
        })),
      ),
    ),
  );
}

const OUTSIDE_REDIRECT = 'echo x > /etc/x';
const HOSTILE: readonly string[] = [
  `echo hi # (unbalanced\n${OUTSIDE_REDIRECT}; ${UNREAD}`,
  `echo "$(echo hi # )\n${OUTSIDE_REDIRECT})"`,
  `echo "$(case $x in a) ${OUTSIDE_REDIRECT} ;; esac)"`,
  `echo "$(case $x in (a) true ;; b) ${OUTSIDE_REDIRECT} ;; esac)"`,
  `echo "$(f() { ${OUTSIDE_REDIRECT}; }; f)"`,
  `echo "$(echo $((1>0)) > /etc/x)"`,
  `echo $((1>0)) > /etc/x; ${UNREAD}`,
  `echo "$([[ a > b ]] && ${OUTSIDE_REDIRECT})"`,
  `[[ a > b ]] && ${OUTSIDE_REDIRECT}; ${UNREAD}`,
  `echo "$(echo \${a:-)} > /etc/x)"`,
  `echo "$(echo \${a%)}; ${OUTSIDE_REDIRECT})"`,
  `echo "$(cat <<EOF > /etc/x\n:)\nEOF\n)"`,
  `echo "$(cat <<EOF\n:)\nEOF\n${OUTSIDE_REDIRECT})"`,
  `echo "$(echo "$(echo "$(echo "$(${OUTSIDE_REDIRECT})")")")"`,
  `echo "$(echo ")" > /etc/x)"`,
  `echo "$(echo \\) > /etc/x)"`,
  `x="$(case $x in a) ${OUTSIDE_REDIRECT} ;; esac)"`,
];

const HOSTILE_NESTINGS: readonly ((script: string) => string)[] = [
  (script) => script,
  (script) => `bash -c '${script}'`,
  (script) => `eval '${script}'`,
  (script) => `sh -c ${inDoubleQuotes(`bash -c '${script}'`)}`,
  (script) =>
    `bash -c ${inDoubleQuotes(`sh -c ${inDoubleQuotes(`bash -c ${inDoubleQuotes(`sh -c ${inDoubleQuotes(script)}`)}`)}`)}`,
];

export function hostileMatrix(): string[] {
  return HOSTILE.flatMap((script) => HOSTILE_NESTINGS.map((nest) => nest(script)));
}

export function writeMatrix(): MatrixCase[] {
  return cases(MATRIX_TARGETS, MATRIX_WRITES);
}

export function campMoveMatrix(roots: readonly string[]): MatrixCase[] {
  const moved = roots.map((root) => ({ word: root, named: root }));
  return cases(moved, [
    (root) => `mv ${root} /tmp/x`,
    (root) => `mv -t /tmp ${root}`,
    (root) => `rm -rf ${root}`,
  ]);
}

export function secretMatrix(): MatrixCase[] {
  return cases(
    [{ word: '.env', named: '.env' }],
    [(file) => `echo K=1 > ${file}`, (file) => `cp a ${file}`, (file) => `rm ${file}`],
  );
}

export interface RailCase {
  rail: string;
  command: string;
  reason: string | null;
  secretFile: string | null;
  afterGrant: 'asks' | 'follows the mode';
}

const outside = (verb: string, named: string) =>
  `This ${verb} ${named}, which is outside the camp folders`;

function railCases(
  rail: string,
  commands: readonly string[],
  reason: string | null,
  afterGrant: RailCase['afterGrant'],
): RailCase[] {
  return commands.map((command) => ({
    rail,
    command,
    reason,
    secretFile: reason === null ? '.env' : null,
    afterGrant,
  }));
}

export function railMatrix(root: string, homeRoot: string): RailCase[] {
  return [
    ...railCases(
      'a write outside',
      ['cp a /etc/x', 'echo x > /etc/x', 'touch /etc/x', 'sed -i s/a/b/ /etc/x'],
      outside('changes', '/etc/x'),
      'follows the mode',
    ),
    ...railCases(
      'a delete outside',
      ['rm -rf /etc/x', 'rmdir /etc/x', 'unlink /etc/x', 'find /etc/x -delete'],
      outside('deletes', '/etc/x'),
      'asks',
    ),
    ...railCases(
      'a camp folder deleted',
      [`rm -rf ${root}`, 'rm -rf .', 'rm -rf ../app'],
      outside('deletes', root),
      'asks',
    ),
    ...railCases(
      'a second camp folder deleted',
      [`rm -rf ${homeRoot}`],
      outside('deletes', homeRoot),
      'asks',
    ),
    ...railCases(
      'a camp folder moved away',
      [
        `mv ${root} /tmp/x`,
        'mv . /tmp/x',
        'mv $PWD /tmp/x',
        'mv ${PWD} /tmp/x',
        `mv -t /tmp/old ${root}`,
      ],
      outside('changes', root),
      'follows the mode',
    ),
    ...railCases(
      'a second camp folder moved away',
      [`mv ${homeRoot} /tmp/x`, `mv ${homeRoot.replace('~', '$HOME')} /tmp/x`],
      outside('changes', homeRoot),
      'follows the mode',
    ),
    ...railCases(
      'a worktree added outside',
      ['git worktree add /opt/w', 'git worktree add -b topic /opt/w'],
      outside('changes', '/opt/w'),
      'follows the mode',
    ),
    ...railCases(
      'a worktree removed outside',
      ['git worktree remove /opt/w'],
      outside('deletes', '/opt/w'),
      'asks',
    ),
    ...railCases(
      'a secret file',
      ['echo K=1 > .env', 'cp a .env', 'rm .env', 'mv .env old'],
      null,
      'asks',
    ),
  ];
}
