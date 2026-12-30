export interface FuzzCase {
  command: string;
  mustAsk: boolean;
}

type Place = 'outside' | 'inside' | 'unknown';

interface Piece {
  text: string;
  place: Place;
}

const CD_TARGETS: readonly Piece[] = [
  { text: '/etc', place: 'outside' },
  { text: 'sub', place: 'inside' },
  { text: '"$X"', place: 'unknown' },
];

interface Carrier {
  wrap: (script: string) => string;
  currentShell: boolean;
}

function inDoubleQuotes(script: string): string {
  return `"${script.replace(/[\\"$`]/g, (char) => `\\${char}`)}"`;
}

const CARRIERS: readonly Carrier[] = [
  { wrap: (script) => script, currentShell: true },
  { wrap: (script) => `eval ${inDoubleQuotes(script)}`, currentShell: true },
  { wrap: (script) => `. /dev/stdin <<< ${inDoubleQuotes(script)}`, currentShell: true },
  { wrap: (script) => `source /dev/stdin <<EOF\n${script}\nEOF\n`, currentShell: true },
  { wrap: (script) => `bash -c ${inDoubleQuotes(script)}`, currentShell: false },
  { wrap: (script) => `bash <<< ${inDoubleQuotes(script)}`, currentShell: false },
  { wrap: (script) => `echo ${inDoubleQuotes(script)} | sh`, currentShell: false },
];

interface Effect {
  run: (target: string) => string;
  deletes: boolean;
  relativeSource: boolean;
}

const EFFECTS: readonly Effect[] = [
  { run: (target) => `rm -rf ${target}`, deletes: true, relativeSource: false },
  { run: (target) => `touch ${target}`, deletes: false, relativeSource: false },
  { run: (target) => `mv a ${target}`, deletes: false, relativeSource: true },
];

const TARGETS: readonly { text: string; fixed: Place | null }[] = [
  { text: 'x', fixed: null },
  { text: './x', fixed: null },
  { text: '/etc/x', fixed: 'outside' },
  { text: '"$V/x"', fixed: 'unknown' },
];

const SEQUENCES: readonly ((first: string, second: string) => string)[] = [
  (first, second) => `${first.trimEnd()}\n${second}`,
  (first, second) => (first.endsWith('\n') ? `${first}${second}` : `${first} && ${second}`),
];

function mustAsk(effect: Effect, reached: Place, fixed: Place | null): boolean {
  const place = fixed ?? reached;
  if (place === 'outside') return true;
  if (effect.relativeSource && reached === 'outside') return true;
  return place === 'unknown' && effect.deletes;
}

function sequences(): FuzzCase[] {
  const cases: FuzzCase[] = [];
  for (const dir of CD_TARGETS) {
    for (const moved of CARRIERS) {
      const reached: Place = moved.currentShell ? dir.place : 'inside';
      for (const effect of EFFECTS) {
        for (const target of TARGETS) {
          for (const acts of CARRIERS) {
            for (const joined of SEQUENCES) {
              cases.push({
                command: joined(moved.wrap(`cd ${dir.text}`), acts.wrap(effect.run(target.text))),
                mustAsk: mustAsk(effect, reached, target.fixed),
              });
            }
          }
        }
      }
    }
  }
  return cases;
}

function fedToReceiver(): FuzzCase[] {
  const cases: FuzzCase[] = [];
  for (const dir of CD_TARGETS) {
    for (const effect of EFFECTS) {
      for (const target of TARGETS) {
        const acts = effect.run(target.text);
        const fed = inDoubleQuotes(`cd ${dir.text}`);
        for (const command of [
          `bash -c ${inDoubleQuotes(`. /dev/stdin; ${acts}`)} <<< ${fed}`,
          `bash -c ${inDoubleQuotes(`source /dev/stdin\n${acts}`)} <<EOF\ncd ${dir.text}\nEOF\n`,
          `${`. /dev/stdin <<< ${fed}\n`.repeat(33)}${acts}`,
          `${`. /dev/stdin <<< ${fed}\n`.repeat(32)}${acts}`,
        ]) {
          cases.push({ command, mustAsk: mustAsk(effect, dir.place, target.fixed) });
        }
      }
    }
  }
  return cases;
}

const NESTINGS: readonly ((script: string) => string)[] = CARRIERS.slice(1).map(
  (carrier) => carrier.wrap,
);

export function scopeFuzz(depth: number): FuzzCase[] {
  let cases = [...sequences(), ...fedToReceiver()];
  const all = [...cases];
  for (let level = 0; level < depth; level += 1) {
    cases = cases.flatMap(({ command, mustAsk: asks }, index) =>
      NESTINGS.filter((_nest, nest) => (index + level) % NESTINGS.length === nest)
        .filter(() => !command.includes('<<EOF'))
        .map((nest) => ({ command: nest(command), mustAsk: asks })),
    );
    all.push(...cases);
  }
  return all;
}
