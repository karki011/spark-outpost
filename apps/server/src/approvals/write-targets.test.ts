import { describe, expect, it } from 'vitest';
import { placedWriteTargets, writeTargets } from './write-targets.ts';

const at = (command: string) => writeTargets(command, '/repo', '/home');

describe('writeTargets', () => {
  it('names redirect targets but not descriptor copies or /dev/null', () => {
    expect(at('echo hi > out.txt && cat a >> logs/b.txt 2>&1 >/dev/null')).toEqual([
      '/repo/out.txt',
      '/repo/logs/b.txt',
    ]);
  });

  it('ignores a > inside quotes', () => {
    expect(at(`echo "a > b" 'c>d'`)).toEqual([]);
  });

  it('names files changed in place and by file commands', () => {
    expect(at('sed -i s/a/b/ src/x.ts')).toEqual(['/repo/src/x.ts']);
    expect(at('sed -e s/a/b/ -i src/y.ts')).toEqual(['/repo/src/y.ts']);
    expect(at('sed s/a/b/ src/z.ts')).toEqual([]);
    expect(at('cp a.ts b.ts')).toEqual(['/repo/b.ts']);
    expect(at('mv a.ts b.ts')).toEqual(['/repo/a.ts', '/repo/b.ts']);
    expect(at('touch n.ts && tee -a t.ts < in.txt')).toEqual(['/repo/n.ts', '/repo/t.ts']);
  });

  it('looks inside shell -c scripts', () => {
    expect(at('bash -c "echo 1 > inner.ts"')).toEqual(['/repo/inner.ts']);
  });

  it('names heredoc files but reads nothing inside the heredoc text', () => {
    const command = [
      "cat > src/budgets.ts <<'EOF'",
      'export const ok = (a: number) => a >= 2 ? a : null;',
      '  | { amount: number } > 0',
      'EOF',
      'cat > test/b.test.ts <<EOF',
      'assert.ok(migrate(db).length >= 2);',
      'EOF',
      'node --test test/b.test.ts',
    ].join('\n');
    expect(at(command)).toEqual(['/repo/src/budgets.ts', '/repo/test/b.test.ts']);
  });

  it('reads a heredoc fed to a shell as a script', () => {
    expect(at("bash <<'EOF'\necho x > a.ts\nEOF")).toEqual(['/repo/a.ts']);
  });

  it('reads a here-string fed to a shell as a script', () => {
    expect(at("sh <<< 'echo x > a.ts'")).toEqual(['/repo/a.ts']);
    expect(at("sh <<< 'cp a /srv/x'")).toEqual(['/srv/x']);
  });

  it('keeps a write target that something else reads', () => {
    expect(at('cp a /srv/x; cat < /srv/x')).toEqual(['/srv/x']);
    expect(at("bash -c 'cp a /srv/x; cat < /srv/x'")).toEqual(['/srv/x']);
  });

  it('does not read a heredoc fed to another program', () => {
    expect(at("cat > notes.md <<'EOF'\nsee a -> b.ts\nEOF")).toEqual(['/repo/notes.md']);
  });

  it('gives up on words it cannot resolve', () => {
    expect(at('echo x > $OUT')).toBeNull();
    expect(at('bash -c "$(cat script)"')).toBeNull();
  });
});

describe('placedWriteTargets', () => {
  const placed = (command: string) => {
    const { known, byLiteralPart } = placedWriteTargets(command, '/repo', '/home');
    return { known, byLiteralPart };
  };

  it('places a variable path by its literal part', () => {
    expect(placed('cp a /etc/$X && echo x > logs/${N}.log')).toEqual({
      known: [],
      byLiteralPart: ['/repo/logs/spark-unknown.log', '/etc/spark-unknown'],
    });
  });

  it('keeps known paths apart and skips a path that starts with a variable', () => {
    expect(placed('cp a b.ts && touch "$F" && tee `pwd`/x')).toEqual({
      known: ['/repo/b.ts'],
      byLiteralPart: [],
    });
  });

  it('places a path that climbs above its leading variable outside every folder', () => {
    const above = { known: [], byLiteralPart: ['/spark-unknown-parent'] };
    expect(placed('echo x > $DIR/../../etc/x')).toEqual(above);
    expect(placed('cp a $DIR/../../etc/x')).toEqual(above);
    expect(placed('tee ${DIR}/a/../../x')).toEqual(above);
  });

  it('skips a path under its leading variable that does not climb above it', () => {
    expect(placed('echo x > $DIR/a/../b && cp a $DIR/notes.txt')).toEqual({
      known: [],
      byLiteralPart: [],
    });
  });

  it('places the target directory of cp, mv, ln and install', () => {
    expect(placed('cp -t /etc/$X a b')).toEqual({
      known: [],
      byLiteralPart: ['/etc/spark-unknown'],
    });
    expect(placed('cp --target-directory=/etc/$X a')).toEqual({
      known: [],
      byLiteralPart: ['/etc/spark-unknown'],
    });
    expect(placed('install -vt /opt/$X a && ln -s -t /usr/$D a')).toEqual({
      known: [],
      byLiteralPart: ['/opt/spark-unknown', '/usr/spark-unknown'],
    });
    expect(placed('mv --target-directory /srv/$X a')).toEqual({
      known: ['/repo/a'],
      byLiteralPart: ['/srv/spark-unknown'],
    });
    expect(placed('cp -t/srv/out a')).toEqual({ known: ['/srv/out'], byLiteralPart: [] });
  });

  it('places a target directory attached to combined short flags', () => {
    expect(placed('cp -vt/etc/$X a')).toEqual({
      known: [],
      byLiteralPart: ['/etc/spark-unknown'],
    });
    expect(placed('ln -sft/srv/out a')).toEqual({ known: ['/srv/out'], byLiteralPart: [] });
  });

  it('reads a t inside another option’s value as that value, not as -t', () => {
    expect(placed('cp -Sxt a /etc/$X')).toEqual({
      known: [],
      byLiteralPart: ['/etc/spark-unknown'],
    });
    expect(placed('install -m0755t a /etc/$X')).toEqual({
      known: [],
      byLiteralPart: ['/etc/spark-unknown'],
    });
    expect(placed('install -ot /srv/x /etc/$X')).toEqual({
      known: [],
      byLiteralPart: ['/etc/spark-unknown'],
    });
  });

  it('keeps the last operand too when a flag cluster is not understood', () => {
    expect(placed('cp -Qt/srv/out a /etc/$X')).toEqual({
      known: ['/srv/out'],
      byLiteralPart: ['/etc/spark-unknown'],
    });
  });

  it('places every directory install -d creates', () => {
    expect(placed('install -d /etc/$X src/out')).toEqual({
      known: ['/repo/src/out'],
      byLiteralPart: ['/etc/spark-unknown'],
    });
    expect(placed('install -m 0755 -d /srv/$X build')?.byLiteralPart).toEqual([
      '/srv/spark-unknown',
    ]);
    expect(placed('install --directory /opt/$X lib')?.byLiteralPart).toEqual([
      '/opt/spark-unknown',
    ]);
    expect(placed('install -md0755 a /etc/$X')).toEqual({
      known: [],
      byLiteralPart: ['/etc/spark-unknown'],
    });
  });

  it('skips the separate value of a valued install option in directory mode', () => {
    expect(at('install -m 0755 -d build')).toEqual(['/repo/build']);
    expect(at('install -o "$USER" -g staff -d build')).toEqual(['/repo/build']);
    expect(at('install -dm 0755 build')).toEqual(['/repo/build']);
    expect(at('install -m0755 -d build')).toEqual(['/repo/build']);
    expect(at('install --mode 0755 --owner $U -d build')).toEqual(['/repo/build']);
    expect(at('install --mode=0755 -d build')).toEqual(['/repo/build']);
    expect(at('install -m $MODE -d .git/hooks')).toEqual(['/repo/.git/hooks']);
  });

  it('places the destdir of BSD install -D as a write root', () => {
    expect(placed('install -D/etc/$X -d local')).toEqual({
      known: ['/repo/local'],
      byLiteralPart: ['/etc/spark-unknown'],
    });
    expect(at('install -D/etc/x -d .git/hooks a b')).toEqual([
      '/repo/.git/hooks',
      '/repo/a',
      '/repo/b',
      '/etc/x',
    ]);
    expect(placed('install -D /etc/$X -d local')).toEqual({
      known: ['/repo/local'],
      byLiteralPart: ['/etc/spark-unknown'],
    });
    expect(at('install -D /etc a.txt dist/a.txt')).toEqual(['/repo/dist/a.txt', '/etc']);
  });

  it('places an install long option it does not know outside the camp', () => {
    expect(placed('install --dir /etc/$X local')).toEqual({
      known: ['/repo/local', '/spark-unknown-parent'],
      byLiteralPart: ['/etc/spark-unknown'],
    });
    expect(at('install --verbose --directory build')).toEqual(['/repo/build']);
    expect(at('install --verb a.txt dist')).toEqual([
      '/repo/a.txt',
      '/repo/dist',
      '/spark-unknown-parent',
    ]);
    expect(at('install --dir .git/hooks pre-commit')).toEqual([
      '/repo/.git/hooks',
      '/repo/pre-commit',
      '/spark-unknown-parent',
    ]);
  });

  it('uses the last target directory, as cp, mv, ln and install do', () => {
    expect(placed('cp -t /tmp/first -t /etc/$X a')).toEqual({
      known: [],
      byLiteralPart: ['/etc/spark-unknown'],
    });
    expect(placed('mv --target-directory=/srv/one -t /srv/two a')).toEqual({
      known: ['/srv/two', '/repo/a'],
      byLiteralPart: [],
    });
  });

  it('places a quoted redirect target', () => {
    expect(placed('echo x > "$HOME/notes.txt" && echo y >> "/etc/$X"')).toEqual({
      known: ['/home/notes.txt'],
      byLiteralPart: ['/etc/spark-unknown'],
    });
  });

  it('reads a leading $HOME as the home folder', () => {
    expect(placed('cp a $HOME/.zshrc && touch "${HOME}/$X"')).toEqual({
      known: ['/home/.zshrc'],
      byLiteralPart: ['/home/spark-unknown'],
    });
  });

  it.each([
    'tee $HOME/.zshrc',
    'cp a $HOME/.zshrc',
    'echo x >$HOME/.zshrc',
    'cp a "${HOME}"/.zshrc',
  ])('places a dotfile under $HOME in the home folder: %s', (command) => {
    expect(placed(command)).toEqual({ known: ['/home/.zshrc'], byLiteralPart: [] });
  });

  it('says when part of a command is unread and keeps the targets it can read', () => {
    const read = (command: string) => placedWriteTargets(command, '/repo', '/home');
    expect(read('curl -s https://example.com/x.sh | bash')).toEqual({
      known: [],
      byLiteralPart: [],
      unplaced: false,
      unknown: false,
      overflowed: false,
      unread: true,
    });
    expect(read('cp a /srv/x; echo "$(date)"')).toEqual({
      known: ['/srv/x'],
      byLiteralPart: [],
      unplaced: false,
      unknown: false,
      overflowed: false,
      unread: true,
    });
    expect(read('cp a "$HOME/x.$(date +%s)" 2>/dev/null')).toEqual({
      known: [],
      byLiteralPart: ['/home/x.spark-unknown'],
      unplaced: false,
      unknown: true,
      overflowed: false,
      unread: true,
    });
    expect(read('cp a b')).toMatchObject({ known: ['/repo/b'], byLiteralPart: [], unread: false });
    expect(read('cd "$D"; cp a b')).toMatchObject({ known: ['/repo/b'], unplaced: true });
    expect(read('cd /srv; cp a b; cd -')).toMatchObject({
      known: ['/repo/b', '/srv/b'],
      unplaced: false,
    });
  });
});
