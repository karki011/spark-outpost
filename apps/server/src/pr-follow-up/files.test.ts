import { describe, it, expect } from 'vitest';
import { readFilePages } from './files.ts';

describe('watched PR files', () => {
  it('reads beyond the first page and keeps unavailable counts distinct from zero', async () => {
    const paths: string[] = [];
    const result = await readFilePages(
      {
        async get(path, schema) {
          paths.push(path);
          return schema.parse(
            paths.length === 1
              ? Array.from({ length: 100 }, (_, i) => ({ filename: String(i), additions: 0 }))
              : [{ filename: 'last', deletions: null, patch: null }],
          );
        },
      },
      '/pulls/7',
    );
    expect(paths).toEqual([
      '/pulls/7/files?per_page=100&page=1',
      '/pulls/7/files?per_page=100&page=2',
    ]);
    expect(result.files[0]?.added).toBe(0);
    expect(result.files[100]).toEqual({ path: 'last', added: null, removed: null, patch: null });
    expect(result.more).toBe(false);
  });
  it('keeps paths for oversized patches and rejects malformed responses', async () => {
    const result = await readFilePages(
      {
        async get(_, schema) {
          return schema.parse([{ filename: 'big', patch: 'x'.repeat(50000) }]);
        },
      },
      '/pulls/7',
    );
    expect(result.files[0]?.patch).toBeNull();
    await expect(
      readFilePages(
        {
          async get(_, schema) {
            return schema.parse([null]);
          },
        },
        '/pulls/7',
      ),
    ).rejects.toThrow();
  });
});
