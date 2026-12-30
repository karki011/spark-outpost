import { describe, expect, it } from 'vitest';
import {
  checkPlaceForms,
  countPlaceForms,
  onlyLowered,
  placeFormLines,
  placeFormTotals,
} from './place-forms.ts';

const FILE = 'apps/web/src/tasks/TaskList.tsx';

const OLD = [
  "import { api, queryKeys } from '../api/client.ts';",
  "import { useRemoteClient } from '../phone/use-remote-client.ts';",
  'const { remote } = useRemoteClient();',
  "const source = new EventSource('/api/events');",
  'const href = `/api${path}`;',
  'const client = new QueryClient();',
  '',
].join('\n');

describe('placeFormLines', () => {
  it('finds each form that assumes this computer', () => {
    expect(placeFormLines(FILE, OLD)).toEqual({
      'local-api': [1],
      'same-origin-path': [4, 5],
      'own-stream': [4],
      'page-remote': [3],
      'unplaced-cache': [6],
    });
  });

  it('finds every binding that reaches only this computer, one count per import', () => {
    const lines = (text: string) => placeFormLines(FILE, text)['local-api'];
    expect(lines("import { request } from '../api/client.ts';\n")).toEqual([1]);
    expect(lines("import { request } from './client.ts';\n")).toEqual([1]);
    expect(
      lines("import {\n  type Api,\n  api as chatApi,\n} from '../../api/client.ts';\n"),
    ).toEqual([1]);
    expect(lines("import { taskApi, taskKeys } from './task-api.ts';\n")).toEqual([1]);
    expect(lines("import { LOCAL_CONNECTION } from '../places/place-connection.ts';\n")).toEqual([
      1,
    ]);
    expect(
      lines(
        "import { api } from '../api/client.ts';\nimport { phoneApi } from './phone-api.ts';\n",
      ),
    ).toEqual([1, 2]);
  });

  it('accepts the place-aware forms', () => {
    const text = [
      "import { ApiError, apiOf, queryKeys, useApi, type Api } from '../api/client.ts';",
      "import { usePaneRemote } from '../phone/use-pane-remote.ts';",
      "import { createTaskApi, taskKeys, useTaskApi, type TaskApi } from './task-api.ts';",
      "import { someApi } from 'some-package';",
      'const api = useApi();',
      "const stream = connection.openStream('/events');",
      "const docs = '/apidocs';",
      '',
    ].join('\n');
    expect(placeFormLines(FILE, text)).toEqual({});
  });

  it('looks only at web app source outside the places folder and tests', () => {
    expect(placeFormLines('apps/web/src/places/place-connection.ts', OLD)).toEqual({});
    expect(placeFormLines('apps/web/src/tasks/TaskList.test.tsx', OLD)).toEqual({});
    expect(placeFormLines('apps/web/src/memory/memory-test-support.tsx', OLD)).toEqual({});
    expect(placeFormLines('apps/web/src/phone/use-remote-client.ts', OLD)).toEqual({});
    expect(placeFormLines('apps/server/src/app.ts', OLD)).toEqual({});
    expect(placeFormLines('tests/browser/chat.spec.ts', OLD)).toEqual({});
  });
});

describe('checkPlaceForms', () => {
  const baseline = countPlaceForms(new Map([[FILE, OLD]]));

  it('passes while every count matches the baseline', () => {
    expect(baseline).toEqual({
      [FILE]: {
        'local-api': 1,
        'same-origin-path': 2,
        'own-stream': 1,
        'page-remote': 1,
        'unplaced-cache': 1,
      },
    });
    expect(checkPlaceForms(new Map([[FILE, OLD]]), baseline)).toEqual([]);
  });

  it('fails on the first use beyond the baseline, in a listed file or a new one', () => {
    const more = `${OLD}const again = useRemoteClient();\n`;
    expect(checkPlaceForms(new Map([[FILE, more]]), baseline)).toEqual([
      {
        file: FILE,
        line: 7,
        message:
          'useRemoteClient() answers for the whole page; use usePaneRemote() (2 here, 1 allowed); see docs/architecture/PLACE_SCOPED_CLIENT.md',
      },
    ]);
    const fresh = new Map([
      [FILE, OLD],
      ['apps/web/src/tasks/New.tsx', "\nimport { api } from '../api/client.ts';\n"],
    ]);
    expect(checkPlaceForms(fresh, baseline).map(({ file, line }) => [file, line])).toEqual([
      ['apps/web/src/tasks/New.tsx', 2],
    ]);
  });

  it('asks for the baseline to come down when a file is converted or removed', () => {
    const converted = OLD.replace('const { remote } = useRemoteClient();\n', '');
    expect(checkPlaceForms(new Map([[FILE, converted]]), baseline)).toEqual([
      {
        file: FILE,
        line: 1,
        message: 'page-remote is down to 0 from 1; run pnpm check:source --lower-places',
      },
    ]);
    expect(checkPlaceForms(new Map(), baseline)).toEqual([
      {
        file: FILE,
        line: 1,
        message: 'Listed in the place baseline but gone; run pnpm check:source --lower-places',
      },
    ]);
  });

  it('lets the baseline move down and never up', () => {
    const converted = countPlaceForms(new Map([[FILE, "const docs = '/api/docs';\n"]]));
    expect(onlyLowered(converted, baseline)).toBe(true);
    expect(onlyLowered({}, baseline)).toBe(true);
    expect(onlyLowered(baseline, converted)).toBe(false);
    expect(onlyLowered({ 'apps/web/src/tasks/New.tsx': { 'own-stream': 1 } }, baseline)).toBe(
      false,
    );
  });

  it('adds up what is left per form', () => {
    expect(placeFormTotals(baseline)).toEqual({
      'local-api': 1,
      'same-origin-path': 2,
      'own-stream': 1,
      'page-remote': 1,
      'unplaced-cache': 1,
    });
    expect(placeFormTotals({})['local-api']).toBe(0);
  });
});
