import { describe, expect, it } from 'vitest';
import { checkoutLayoutUnder, treeOf } from '../checkout/layout.ts';
import { LauncherRefusal, RUN_ID, execRequestOf, runIdOf, runTreeOf } from './requests.ts';

const ID = 'run_1-A';
const TREE = `/work/trees/${ID}`;

function request(fields: Record<string, unknown> = {}) {
  return {
    command: 'node',
    args: ['-v'],
    cwd: `${TREE}/w`,
    env: { ANTHROPIC_API_KEY: 'k' },
    ...fields,
  };
}

function refused(value: unknown, id = ID): string {
  try {
    execRequestOf(value, id);
  } catch (error) {
    expect(error).toBeInstanceOf(LauncherRefusal);
    return (error as LauncherRefusal).message;
  }
  throw new Error('expected a refusal');
}

describe('run ids', () => {
  const samples = [
    'abc',
    'A-b_9',
    '-leading',
    '_x',
    'a'.repeat(64),
    'a'.repeat(65),
    '',
    'a/b',
    '..',
    'a.b',
    'a b',
    'é',
    'a%2Fb',
    'a\n',
  ];

  it('accepts exactly the ids the hosted checkout layout accepts', () => {
    const layout = checkoutLayoutUnder('/work');
    for (const id of samples) {
      let layoutAccepts = true;
      try {
        treeOf(layout, id);
      } catch {
        layoutAccepts = false;
      }
      expect(RUN_ID.test(id), id).toBe(layoutAccepts);
    }
  });

  it('places a run tree where the hosted layout puts its folder', () => {
    expect(runTreeOf(ID)).toBe(`/work/trees/${ID}`);
    expect(treeOf(checkoutLayoutUnder('/work'), ID).startsWith(`${runTreeOf(ID)}/`)).toBe(true);
    expect(() => runIdOf('../x')).toThrow(LauncherRefusal);
  });
});

describe('exec requests', () => {
  it('accepts a request inside the run tree', () => {
    expect(execRequestOf(request(), ID)).toEqual(request());
    expect(execRequestOf(request({ cwd: TREE }), ID).cwd).toBe(TREE);
  });

  it.each([
    ['another run', '/work/trees/other/w'],
    ['a sibling prefix', `${TREE}x/w`],
    ['a parent', '/work/trees'],
    ['a climb out', `${TREE}/w/../../other`],
    ['a relative path', 'w'],
    ['a doubled slash', `${TREE}//w`],
    ['a dot segment', `${TREE}/./w`],
    ['the git folder', '/work/git'],
    ['the data folder', '/data'],
  ])('refuses a working folder in %s', (_name, cwd) => {
    expect(refused(request({ cwd }))).toMatch(/working folder/);
  });

  it.each([
    'LD_PRELOAD',
    'LD_LIBRARY_PATH',
    'LD_AUDIT',
    'NODE_OPTIONS',
    'NODE_PATH',
    'DOCKER_HOST',
    'DOCKER_CONFIG',
    'BASH_ENV',
    'ENV',
    'HOME',
    'TMPDIR',
    'lower_case',
    '1LEADING_DIGIT',
    'HAS-DASH',
    'HAS SPACE',
    '',
  ])('refuses the environment name %j', (name) => {
    expect(refused(request({ env: { [name]: 'x' } }))).toMatch(/environment name/);
  });

  it('refuses non-string and NUL environment values', () => {
    expect(refused(request({ env: { A: 1 } }))).toMatch(/plain string/);
    expect(refused(request({ env: { A: 'a\0b' } }))).toMatch(/plain string/);
    expect(refused(request({ env: ['A=1'] }))).toMatch(/map/);
  });

  it('refuses too many environment entries', () => {
    const env = Object.fromEntries(Array.from({ length: 513 }, (_, index) => [`V${index}`, 'x']));
    expect(refused(request({ env }))).toMatch(/too many/);
  });

  it('refuses a missing command, bad arguments and unknown fields', () => {
    expect(refused(request({ command: '' }))).toMatch(/command/);
    expect(refused(request({ command: 'a\0' }))).toMatch(/command/);
    expect(refused(request({ args: 'x' }))).toMatch(/arguments/);
    expect(refused(request({ args: [1] }))).toMatch(/arguments/);
    expect(refused(request({ image: 'evil' }))).toMatch(/unknown fields/);
    expect(refused(request({ user: '0' }))).toMatch(/unknown fields/);
    expect(refused(null)).toMatch(/object/);
  });

  it('refuses a malformed run id', () => {
    expect(refused(request(), '../x')).toMatch(/run id/);
  });
});
