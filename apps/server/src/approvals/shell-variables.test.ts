import { describe, expect, it } from 'vitest';
import { resolveVariables } from './shell-variables.ts';
import { systemTempDir } from './temp-dirs.ts';

const WT = '/repo/.spark/worktrees/01a10e7d';

describe('resolveVariables', () => {
  it.each([
    [`R=${WT}; cd $R; sed -n 20,60p apps/a.ts`, `R=${WT}; cd ${WT}; sed -n 20,60p apps/a.ts`],
    [`R="${WT}"; cd "$R/libs" && ls`, `R="${WT}"; cd "${WT}/libs" && ls`],
    [`R='${WT}'\ncd \${R}\nrm -rf \${R}/dist`, `R='${WT}'\ncd ${WT}\nrm -rf ${WT}/dist`],
    [`export R=${WT}; rm -rf $R/dist`, `export R=${WT}; rm -rf ${WT}/dist`],
    [`R=${WT} && P=a.ts && rm "$R/$P"`, `R=${WT} && P=a.ts && rm "${WT}/a.ts"`],
    [`R=${WT}; P=$R/libs/a.ts; cat "$P"`, `R=${WT}; P=${WT}/libs/a.ts; cat "${WT}/libs/a.ts"`],
    [`R=${WT}; echo '$R' "\\$R" $R`, `R=${WT}; echo '$R' "\\$R" ${WT}`],
    [`R=${WT}; cat $R_old $R`, `R=${WT}; cat $R_old ${WT}`],
  ])('resolves %s', (command, resolved) => {
    expect(resolveVariables(command)).toBe(resolved);
  });

  it.each([
    'R=$(pwd)/..; rm -rf $R/x',
    'R=`pwd`; rm -rf $R/x',
    'R=$((1+1)); rm -rf $R',
    'R=$OTHER/x; rm -rf $R',
    'R=$1; rm -rf $R',
    `R=${WT}; R=$OTHER; rm $R/x`,
    `R=${WT}; R=/etc; rm $R/x`,
    `R=/etc; false && R=${WT}; rm -rf $R/x`,
    `R=/etc; true || R=${WT}; rm -rf $R/x`,
    `rm -rf $R/x; R=${WT}`,
    `R=${WT} true; rm -rf $R/x`,
    `(R=${WT}); rm -rf $R/x`,
    `if true; then R=${WT}; fi; rm -rf $R/x`,
    `R=${WT}; read R; rm -rf $R/x`,
    `R=${WT}; unset R; rm -rf $R/x`,
    `R=${WT}; for R in /etc; do rm -rf $R/x; done`,
    `R=${WT}; eval "R=/etc"; rm -rf $R/x`,
    `R=${WT}; source ./env.sh; rm -rf $R/x`,
    `R=${WT}; f() { unset R; }; f; rm -rf $R/x`,
    `R=${WT}; : \${R:=/etc}; rm -rf \${R:-/etc}/x`,
    `R=${WT}; IFS=/; rm -rf $R`,
    `R=${WT} & rm -rf $R/x`,
    `R="${WT} /etc"; rm -rf $R`,
    'R=~/x; rm -rf $R',
    `R='*'; rm -rf $R`,
    `R=${WT}; rm -rf $R:h`,
    `R=${WT}; rm -rf $R[1]`,
    `R=${WT}; rm -rf "$R`,
    `R+=${WT}; rm -rf $R/x`,
    `declare R=${WT}; rm -rf $R/x`,
  ])('leaves %s as written', (command) => {
    expect(resolveVariables(command)).toBe(command);
  });

  it('does not read assignments or uses inside a here-document', () => {
    const command = `R=${WT}; python3 - <<'EOF'\nR=5\nprint("$R don't")\nEOF\ncat $R/a.ts`;
    expect(resolveVariables(command)).toBe(
      `R=${WT}; python3 - <<'EOF'\nR=5\nprint("$R don't")\nEOF\ncat ${WT}/a.ts`,
    );
  });

  it('skips a comment with a stray quote', () => {
    expect(resolveVariables(`R=${WT} # don't\ncat $R/a.ts`)).toBe(
      `R=${WT} # don't\ncat ${WT}/a.ts`,
    );
  });
});

describe.skipIf(process.platform === 'win32')('resolveVariables with mktemp', () => {
  const temp = systemTempDir();
  const made = `${temp}/tmp.XXXXXXXXXX`;

  it.each([
    ['L=$(mktemp); echo hi > "$L"', `L=$(mktemp); echo hi > "${made}"`],
    ['L=$(mktemp)\necho hi > $L\nexit 1', `L=$(mktemp)\necho hi > ${made}\nexit 1`],
    ['D=`mktemp -d`; rm -rf ${D}', `D=\`mktemp -d\`; rm -rf ${made}`],
    [
      'export D=$(mktemp -dq) || exit 1; rm -rf $D',
      `export D=$(mktemp -dq) || exit 1; rm -rf ${made}`,
    ],
    [
      'L=$(mktemp -dt spark.XXXX); tee "$L"',
      `L=$(mktemp -dt spark.XXXX); tee "${temp}/spark.XXXX"`,
    ],
    ['L=$(mktemp -t spark); tee "$L"', `L=$(mktemp -t spark); tee "${temp}/spark"`],
    ['L=$(mktemp --tmpdir x.XXXX); tee "$L"', `L=$(mktemp --tmpdir x.XXXX); tee "${temp}/x.XXXX"`],
    ['L=$(mktemp /tmp/x.XXXX); tee "$L"', 'L=$(mktemp /tmp/x.XXXX); tee "/tmp/x.XXXX"'],
    ['L=$(mktemp "$TMPDIR/x.XXXX"); tee $L', `L=$(mktemp "$TMPDIR/x.XXXX"); tee ${temp}/x.XXXX`],
    [
      'L="$(mktemp "${TMPDIR:-/tmp}/x.XXXX")"; tee $L',
      `L="$(mktemp "\${TMPDIR:-/tmp}/x.XXXX")"; tee ${temp}/x.XXXX`,
    ],
    ['L=$(mktemp /Users/x/y.XXXX); tee "$L"', 'L=$(mktemp /Users/x/y.XXXX); tee "/Users/x/y.XXXX"'],
    ['L=$(mktemp -p /etc); tee "$L"', 'L=$(mktemp -p /etc); tee "/etc/tmp.XXXXXXXXXX"'],
    [
      'L=$(mktemp --tmpdir=/etc a.XXXX); tee "$L"',
      'L=$(mktemp --tmpdir=/etc a.XXXX); tee "/etc/a.XXXX"',
    ],
  ])('reads %s as a path', (command, resolved) => {
    expect(resolveVariables(command)).toBe(resolved);
  });

  it.each([
    'D=$(mktemp -d); echo hi > "$D/../x"',
    'D=$(mktemp -d); echo hi >> "$D/out.log"',
    'D=$(mktemp -d); rm -rf "$D/sub"',
    'D=$(mktemp -d); rm -rf "$D""/etc"',
    'D=$(mktemp -d); rm -rf $D""/etc',
    'D=$(mktemp -d); rm -rf $D""*',
    "D=$(mktemp -d); rm -rf $D'/etc'",
    'D=$(mktemp -d); rm -rf "$D"\\/etc',
    'D=$(mktemp -d); rm -rf /etc/"$D"',
    'D=$(mktemp -d); rm -rf ""$D',
    'D=$(mktemp -d); rm -rf /tmp/..\\\n$D',
    'D=$(mktemp -d); rm -rf /etc\\ "$D"',
    'D=$(mktemp -d); tee --output="$D"',
    'D=$(mktemp -d /tmp/not-a-template); rm -rf "$D/Users/me"',
    'D="$(mktemp -d)"; cp a "$D/"',
    'D=$(mktemp -d); rm -rf "$D"/sub',
    'D=$(mktemp -d); touch ${D}/a',
    'L=$(mktemp out.XXXX); tee "$L"',
    'cd /etc; L=$(mktemp x.XXXX); tee "$L"',
    'L=$(mktemp -p build); tee "$L"',
    'D=$(mktemp -d); rm -rf "$D"/*',
    'D=$(mktemp -d); rm -rf $D/..',
    'L=$(mktemp); L=/etc/hosts; tee "$L"',
    'L=/etc/hosts; L=$(mktemp); tee "$L"',
    'L=$(mktemp); L=$(mktemp); tee "$L"',
    'L=$(mktemp); read L; tee "$L"',
    'L=$(mktemp)/../x; tee "$L"',
    'L=$(mktemp) tee "$L"',
    'L=$(mktemp) | tee "$L"',
    'L=$(mktemp) & tee "$L"',
    'L=$(mktemp; echo /etc/hosts); tee "$L"',
    'L=$(mktemp | sed s/tmp/etc/); tee "$L"',
    'L=$(cd /etc && mktemp); tee "$L"',
    'L=$(mktemp $(echo /etc/x)); tee "$L"',
    'L=$(mktemp "$OTHER/x.XXXX"); tee "$L"',
    'L=$(mktemp ../x.XXXX); tee "$L"',
    'L=$(mktemp -p /tmp -t x); tee "$L"',
    'L=$(mktemp --suffix=.log); tee "$L"',
    'L=$(mktemp a.XXXX b.XXXX); tee "$L"',
    'L=$(TMPDIR=/etc mktemp); tee "$L"',
    'L=$(/opt/bin/mktemp); tee "$L"',
    'L=$(mymktemp); tee "$L"',
    'TMPDIR=/etc; L=$(mktemp); tee "$L"',
    ': ${TMPDIR:=/etc}; L=$(mktemp); tee "$L"',
    ': "${TMPDIR=/etc}"; L=$(mktemp); tee "$L"',
    'read TMPDIR; L=$(mktemp); tee "$L"',
    'unset TMPDIR; L=$(mktemp); tee "$L"',
    ': ${PATH:=/evil}; L=$(mktemp); tee "$L"',
    'export T"MP"DIR=/x; L=$(mktemp); tee "$L"',
    'export TMP\\DIR=/x; L=$(mktemp); tee "$L"',
    'D=$(mktemp -d -p /tmp/link/..); rm -rf "$D"',
    'D=$(mktemp -d /tmp/link/../x.XXXX); rm -rf "$D"',
    'export TMPDIR=/etc\nL=$(mktemp); tee "$L"',
    'PATH=/evil:$PATH; L=$(mktemp); tee "$L"',
    'mktemp() { echo /etc/hosts; }; L=$(mktemp); tee "$L"',
    'function mktemp { echo /etc/hosts; }; L=$(mktemp); tee "$L"',
    'alias mktemp=echo; L=$(mktemp); tee "$L"',
    'cd /x && L=$(mktemp); tee "$L"',
    'if true; then L=$(mktemp); fi; tee "$L"',
    '(L=$(mktemp)); tee "$L"',
    'tee "$L"; L=$(mktemp)',
    'L="`mktemp`"; tee "$L"',
    'local L=$(mktemp); tee "$L"',
  ])('leaves %s as written', (command) => {
    expect(resolveVariables(command)).toBe(command);
  });

  it.each([
    'export L=`mktemp /tmp/a.XXXX`; tee "$L"',
    'export L=$(mktemp "$TMPDIR/a.XXXX"); tee "$L"',
    'export L="$(mktemp /tmp/a.XXXX)"; tee "$L"',
  ])('follows an exported mktemp variable in %s', (command) => {
    expect(resolveVariables(command)).not.toContain('tee "$L"');
  });

  it.each([
    ['A=TMP; B=DIR=/x; export "$A$B"; L=$(mktemp); tee "$L"', 'tee "$L"'],
    ['N=D; D=$(mktemp -d); printf -v "$N" /Users/me/notes; rm -rf "$D"', 'rm -rf "$D"'],
    ['N=D; D=$(mktemp -d); read "$N" <<< /Users/me/notes; rm -rf "$D"', 'rm -rf "$D"'],
    ['N=D; D=$(mktemp -d); declare "$N=/Users/me/notes"; rm -rf "$D"', 'rm -rf "$D"'],
    ['N=D; D=$(mktemp -d); unset `echo D`; rm -rf "$D"', 'rm -rf "$D"'],
    ['N=D; D=$(mktemp -d); export "$N=/Users/me/notes"; rm -rf "$D"', 'rm -rf "$D"'],
    ['N=D; D=$(mktemp -d)\nprintf -v \\\n"$N" /Users/me/notes\nrm -rf "$D"', 'rm -rf "$D"'],
    ['N=D; D=$(mktemp -d); export "$N"=$(echo /Users/me/notes); rm -rf "$D"', 'rm -rf "$D"'],
    [
      'N=D; D=$(mktemp -d); echo \'X=`\'; export "$N"=/Users/me/notes; echo \'`\'; rm -rf "$D"',
      'rm -rf "$D"',
    ],
    [
      'N=D; D=$(mktemp -d); export \'X=$(mktemp\' "$N"=/Users/me/notes \')\'; rm -rf "$D"',
      'rm -rf "$D"',
    ],
    [
      'N=D; D=$(mktemp -d); echo \'X=$(mktemp\'; export "$N"=/Users/me/notes; echo \')\'; rm -rf "$D"',
      'rm -rf "$D"',
    ],
    ['D=$(mktemp -d); export LOG="$HOME/log"; rm -rf "$D"', 'rm -rf "$D"'],
  ])('keeps the mktemp variable unknown in %s', (command, kept) => {
    expect(resolveVariables(command)).toContain(kept);
  });

  it('does not carry a mktemp path into another variable', () => {
    const command = 'D=$(mktemp -d); P=$D/../x; tee "$P"';
    expect(resolveVariables(command)).toBe(command);
  });
});
