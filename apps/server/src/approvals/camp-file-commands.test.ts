import { describe, expect, it } from 'vitest';
import { campFileCommand, safeChmodMode } from './camp-file-commands.ts';
import type { FileLister, FileSource } from './file-lister.ts';
import { withPrefetchedFiles } from './prefetched-files.ts';

const CAMP = '/work/app';
const OTHER_CAMP = '/work/lib';
const ROOTS = [
  { path: CAMP, ignore: ['private/**'] },
  { path: OTHER_CAMP, ignore: [] },
];
const TREES: Record<string, string[]> = {
  [`${CAMP}/docs`]: [`${CAMP}/docs/intro.md`, `${CAMP}/docs/CLAUDE.md`],
  [`${CAMP}/config`]: [`${CAMP}/config/app.json`, `${CAMP}/config/.env`],
  [`${CAMP}/src`]: [`${CAMP}/src/a.ts`, `${CAMP}/src/b.ts`],
  [`${CAMP}/s`]: [`${CAMP}/s/rules/x.mdc`],
  [`${CAMP}/kit`]: [`${CAMP}/kit/hooks/pre-commit`],
  [`${CAMP}/s2`]: [`${CAMP}/s2/rules`],
  [`${CAMP}/web`]: [`${CAMP}/web/index.ts`],
  [`${CAMP}/app`]: [`${CAMP}/app/node_modules/pkg`, `${CAMP}/app/node_modules/pkg/.env`],
  [`${CAMP}/node_modules/pkg`]: [`${CAMP}/node_modules/pkg/index.js`],
};
const LINKS = new Set([`${CAMP}/link`, `${CAMP}/notes/link`, `${CAMP}/out/a.txt`]);
const HOLDS_LINK_OR_REPO = new Set([`${CAMP}/repoA`, `${CAMP}/vendor`]);
const UNWALKED = [
  `${CAMP}/app/node_modules/pkg/.env`,
  `${CAMP}/web/node_modules/pkg/.env`,
  `${CAMP}/web/node_modules/pkg/AGENTS.md`,
  `${CAMP}/node_modules/pkg/.env`,
  `${CAMP}/node_modules/pkg/AGENTS.md`,
];
const SKIPPED = /(?:^|\/)(?:node_modules|\.git)(?:\/|$)/;

function hidden(target: string, below: boolean): boolean {
  if (LINKS.has(target) || SKIPPED.test(target.slice(CAMP.length))) return true;
  if (!below) return false;
  const holds = UNWALKED.some((file) => file.startsWith(`${target}/`));
  return HOLDS_LINK_OR_REPO.has(target) || holds;
}
const files: FileLister = {
  glob: () => [],
  walk: () => [],
  tree: (target) => TREES[target] ?? [],
  script: () => null,
  hidden,
};
const unlisted: FileLister = { ...files, tree: () => null };

function changes(command: string, lister: FileLister = files) {
  const found = campFileCommand(command, CAMP, '/Users/me', ROOTS, lister);
  if (found === null) return null;
  return found.hidden ? 'hidden' : found.paths;
}

describe('campFileCommand', () => {
  it('names every path a camp file command changes', () => {
    expect(changes('mkdir -p src/new && touch src/new/x.ts')).toEqual([
      `${CAMP}/src/new`,
      `${CAMP}/src/new/x.ts`,
    ]);
    expect(changes('chmod +x scripts/a.sh')).toEqual([`${CAMP}/scripts/a.sh`]);
    expect(changes('cp a.txt b.txt; mv c.txt "notes/c d.txt"')).toEqual([
      `${CAMP}/a.txt`,
      `${CAMP}/b.txt`,
      `${CAMP}/b.txt/a.txt`,
      `${CAMP}/c.txt`,
      `${CAMP}/notes/c d.txt`,
      `${CAMP}/notes/c d.txt/c.txt`,
    ]);
    expect(changes('cp README.md ../lib/README.md')).toEqual([
      `${CAMP}/README.md`,
      `${OTHER_CAMP}/README.md`,
      `${OTHER_CAMP}/README.md/README.md`,
    ]);
  });

  it.each([
    'mkdir -pv a/b',
    'mkdir --parents a/b',
    'touch -c a.txt',
    'cp -r src out',
    'cp -a src out',
    'cp -Rfv src/ out/',
    'cp --recursive --no-clobber src out',
    'mv -f a.txt b.txt',
    'mv -- -odd.txt b.txt',
    'chmod -R u+rwX,go-w src',
    'chmod 755 bin/run',
    'chmod 1777 shared',
    'chmod -x bin/run',
    'chmod =rw,+X a.txt',
    'chmod -v -R 644 src',
    'touch ~/../../work/app/x.txt',
  ])('allows %s inside the camp', (command) => {
    expect(changes(command)).not.toBeNull();
  });

  it.each([
    ['rm src/x.ts', 'deletes'],
    ['rmdir src', 'deletes'],
    ['chmod +x $F', 'has a variable'],
    ['touch "$HOME/x"', 'has a variable'],
    ['mkdir ${DIR}', 'has a variable'],
    ['cp a "$(pwd)/b"', 'has a command substitution'],
    ['touch `date`', 'has a command substitution'],
    ['touch src/*.ts', 'has a glob'],
    ['mkdir src/{a,b}', 'has a brace expansion'],
    ['chmod +x scripts/[ab].sh', 'has a glob'],
    ['touch ~root/x', 'names another home folder'],
    ['touch a\\ b', 'escapes a character'],
    ['bash scripts/setup.sh', 'runs code'],
    ['./scripts/setup.sh', 'runs code'],
    ['node build.js', 'runs code'],
    ['npm install', 'runs a package manager'],
    ['make', 'runs code'],
    ['chown me a.txt', 'is chown'],
    ['ln -s a b', 'is ln'],
    ['install -d build', 'is install'],
    ['sudo mkdir x', 'is sudo'],
    ['env A=1 touch x', 'has a wrapper'],
    ['A=1 touch x', 'sets a variable'],
    ['/bin/mkdir x', 'names the program by path'],
    ['command mkdir x', 'has a wrapper'],
    ['mkdir x | cat', 'pipes'],
    ['mkdir x && echo done', 'chains another program'],
    ['mkdir x; ls', 'chains another program'],
    ['cd src && mkdir x', 'chains cd'],
    ['mkdir x || true', 'has ||'],
    ['mkdir x &', 'runs in the background'],
    ['(mkdir x)', 'runs a subshell'],
    ['touch x > log.txt', 'redirects'],
    ['touch x 2>/dev/null', 'redirects'],
    ['cp a b < c', 'reads a redirect'],
    ['mkdir x\nrm y', 'has a second line'],
    ['touch x # note', 'has a comment'],
    ['curl -o a.txt https://example.com', 'uses the network'],
    ['cp a ../outside', 'leaves the camp'],
    ['mkdir /tmp/x', 'is in a temp folder'],
    ['touch $TMPDIR/x', 'is in a temp folder'],
    ['touch ~/notes.txt', 'is in the home folder'],
    ['cp /etc/hosts hosts', 'reads from outside the camp'],
    ['chmod -R +x .', 'is the camp folder itself'],
    ['cp -r tmpl/. .', 'copies into the camp folder itself'],
    ['touch AGENTS.md', 'is an instruction file'],
    ['mkdir -p .claude/commands', 'is an instruction folder'],
    ['cp notes.md docs/CLAUDE.md', 'is an instruction file'],
    ['mv x.md .claude', 'is an instruction folder'],
    ['chmod +x .git/hooks/pre-commit', 'is a git hook'],
    ['mkdir .git/hooks/x', 'is inside .git'],
    ['touch .git/config', 'is git config'],
    ['mv pre-commit .git', 'is the git folder'],
    ['cp .env .env.backup', 'is a secret file'],
    ['touch private/keys.txt', 'is in .sparkignore'],
    ['chmod 600 id_rsa', 'is a secret file'],
    ['chmod u+s bin/run', 'sets setuid'],
    ['chmod g+s shared', 'sets setgid'],
    ['chmod 4755 bin/run', 'sets setuid'],
    ['chmod 2755 shared', 'sets setgid'],
    ['chmod 04755 bin/run', 'sets setuid'],
    ['chmod 6755 bin/run', 'sets both'],
    ['chmod 17777 bin/run', 'is not a mode'],
    ['chmod +a "everyone deny read" a.txt', 'changes an ACL'],
    ['chmod g=u a.txt', 'copies permissions'],
    ['chmod -L -R +x src', 'follows links'],
    ['chmod +x', 'names no file'],
    ['chmod bin/run', 'has no valid mode'],
    ['mkdir -m 4755 x', 'sets a mode'],
    ['touch -r /etc/hosts x', 'reads a reference file'],
    ['touch -d yesterday x', 'takes a value'],
    ['cp -s a b', 'makes a symlink'],
    ['cp -l a b', 'makes a hard link'],
    ['cp -t out a', 'names a target directory'],
    ['cp --target-directory=out a', 'names a target directory'],
    ['mv -t out a', 'names a target directory'],
    ['mv a', 'names one path'],
    ['cp a', 'names one path'],
    ['touch -', 'names standard output'],
    ['touch ""', 'names an empty path'],
    ['mv docs old-docs', 'moves an instruction file inside a folder'],
    ['cp -r config backup', 'copies a secret file inside a folder'],
    ['chmod -R a-w docs', 'changes an instruction file inside a folder'],
  ])('asks for %s, which %s', (command) => {
    expect(changes(command)).toBeNull();
  });

  it.each([
    ['mv s .cursor', 'lands a file in .cursor/rules'],
    ['cp -r s .cursor', 'lands a file in .cursor/rules'],
    ['cp copilot-instructions.md .github', 'lands the Copilot instructions file'],
    ['mv notes.md private', 'lands a file in a .sparkignore folder'],
    ['cp -r kit/. .git', 'lands a hook in .git'],
    ['mkdir -p t/rules && touch t/rules/x.mdc && mv t .cursor', 'moves a folder it just filled'],
    ['touch t/AGENTS.md; mv t docs', 'moves a folder it just filled'],
    ['touch t/x && chmod -R +x t', 'changes a folder it just filled'],
    ['cp a.txt b.txt; mv b.txt c.txt', 'moves something it just made'],
    ['cp pre-commit repoA/.git/hooks/pre-commit', 'writes into a nested .git'],
    ['mkdir sub/.GIT', 'names a .git folder'],
    ['mv s2 .cursor', 'lands an empty folder as .cursor/rules'],
  ])('asks for %s, which %s', (command) => {
    expect(changes(command)).toBeNull();
  });

  it.each([
    ['chmod -R +x repoA', 'changes a nested repository'],
    ['cp -r kit repoA', 'copies into a nested repository'],
    ['mv src repoA', 'moves into a nested repository'],
    ['mv repoA old', 'moves a nested repository'],
    ['cp -r vendor out', 'copies a folder holding a symlink'],
    ['cp -r web out', 'copies a folder holding node_modules'],
    ['cp -r app out', 'copies a folder whose node_modules holds a secret file'],
    ['mv web lib', 'moves a folder holding node_modules'],
    ['chmod -R +x web', 'changes a folder holding node_modules'],
    ['cp -r node_modules/pkg out', 'copies from inside node_modules'],
    ['mv node_modules/pkg lib', 'moves from inside node_modules'],
    ['cp a.txt out', 'lands on a symlink in the destination'],
    ['mv a.txt out', 'lands on a symlink in the destination'],
    ['chmod +x link', 'changes a symlink'],
    ['cp a.txt link', 'writes through a symlink'],
    ['mkdir -p link/x', 'creates below a symlink'],
    ['touch notes/link/a.txt', 'creates below a symlink'],
  ])('asks for %s, which %s', (command) => {
    expect(changes(command)).toBe('hidden');
  });

  it('checks only the path, not the tree, of a command that changes one file', () => {
    expect(changes('chmod +x repoA/run.sh')).toEqual([`${CAMP}/repoA/run.sh`]);
    expect(changes('cp a.txt vendor')).not.toBeNull();
  });

  it('looks up every path of a long chain in one round', async () => {
    const names = Array.from({ length: 40 }, (_name, index) => `f${index}.txt`);
    const command = names.map((name) => `touch ${name}`).join(' && ');
    const source: FileSource = {
      glob: () => Promise.resolve([]),
      walk: () => Promise.resolve([]),
      script: () => Promise.resolve(null),
      hidden: (target, below) => Promise.resolve(hidden(target, below)),
      tree: (target) => Promise.resolve(TREES[target] ?? []),
    };
    const decided = await withPrefetchedFiles(source, (lister) => changes(command, lister), null);
    expect(decided).toHaveLength(40);
  });

  it('asks when Spark cannot look at the files on disk', () => {
    const blind: FileLister = { glob: files.glob, walk: files.walk, script: files.script };
    expect(changes('touch a.txt', { ...blind, hidden })).toBeNull();
    expect(changes('touch a.txt', blind)).toBeNull();
    expect(changes('touch a.txt', { ...files, hidden: () => null })).toBeNull();
  });

  it('checks where a copied or moved file lands', () => {
    expect(changes('mv a.txt notes')).toEqual([
      `${CAMP}/a.txt`,
      `${CAMP}/notes`,
      `${CAMP}/notes/a.txt`,
    ]);
    expect(changes('mkdir dest && cp a.txt dest')).not.toBeNull();
  });

  it('asks when the files inside a folder it moves or copies are not listed', () => {
    expect(changes('mv src lib', unlisted)).toBeNull();
    expect(changes('cp -r src out', unlisted)).toBeNull();
    expect(changes('chmod -R +x src', unlisted)).toBeNull();
    expect(changes('chmod +x src/a.ts', unlisted)).toEqual([`${CAMP}/src/a.ts`]);
    expect(changes('mv src lib')).toEqual([
      `${CAMP}/src`,
      `${CAMP}/lib`,
      `${CAMP}/lib/src`,
      `${CAMP}/src/a.ts`,
      `${CAMP}/lib/a.ts`,
      `${CAMP}/lib/src/a.ts`,
      `${CAMP}/src/b.ts`,
      `${CAMP}/lib/b.ts`,
      `${CAMP}/lib/src/b.ts`,
    ]);
  });
});

describe('safeChmodMode', () => {
  it.each(['+x', 'u+x', 'a-w', 'u=rwx,go=rx', '+X', '+t', '755', '0644', '1777', '00755'])(
    'accepts %s',
    (mode) => expect(safeChmodMode(mode)).toBe(true),
  );

  it.each(['u+s', 'g+s', '+s', 'ug+rs', '4755', '2755', '6755', '04755', '17777', 'g=u', '+a', ''])(
    'refuses %s',
    (mode) => expect(safeChmodMode(mode)).toBe(false),
  );
});
