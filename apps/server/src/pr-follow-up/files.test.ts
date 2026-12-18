import { describe, it, expect } from 'vitest';
import { readFilePages, readSnapshot } from './files.ts';

describe('watched PR files', () => {
  it('redacts added and removed assignments without losing diff markers', async () => {
    const result = await readFilePages(
      {
        async get(_, schema) {
          return schema.parse([
            {
              filename: 'config.txt',
              patch: '+API_TOKEN=syntheticValue123456\n-API_TOKEN=syntheticValue123456\n+ok',
            },
          ]);
        },
      },
      '/pulls/7',
    );
    expect(result.files[0]?.patch).not.toContain('syntheticValue');
    expect(result.files[0]?.patch).toMatch(/^\+API_TOKEN=.*\n-API_TOKEN=.*\n\+ok$/);
  });

  it('keeps the first 500 files when the extra page cannot be checked', async () => {
    let n = 0;
    const result = await readFilePages(
      {
        async get(_, schema) {
          if (n === 500) throw new Error('probe failed');
          return schema.parse(Array.from({ length: 100 }, () => ({ filename: String(n++) })));
        },
      },
      '/pulls/7',
    );
    expect(result.files).toHaveLength(500);
    expect(result.more).toBe(true);
  });

  it('rejects mixed revisions', async () => {
    let n = 0;
    await expect(
      readSnapshot(
        {
          async get(path, schema) {
            return schema.parse(
              path.includes('/files')
                ? []
                : { head: { sha: String(n++) }, base: { sha: 'main' }, changed_files: 0 },
            );
          },
        },
        '/pulls/7',
      ),
    ).rejects.toThrow('changed while loading');
  });

  it('withholds patches for secret paths, including renamed secrets', async () => {
    const result = await readFilePages(
      {
        async get(_, schema) {
          return schema.parse([
            { filename: 'app/.env', patch: '+private' },
            { filename: 'notes.txt', previous_filename: '.env', patch: '-private' },
            { filename: 'code.ts', patch: '+ordinary' },
          ]);
        },
      },
      '/pulls/7',
    );
    expect(result.files.map((file) => file.patch)).toEqual([null, null, '+ordinary']);
  });

  it.each([500, 501])('reports overflow correctly for %i files', async (total) => {
    const result = await readFilePages(
      {
        async get(path, schema) {
          const params = new URL(path, 'https://example.com').searchParams;
          const size = Number(params.get('per_page'));
          const offset = (Number(params.get('page')) - 1) * size;
          return schema.parse(
            Array.from({ length: Math.min(size, total - offset) }, (_, i) => ({
              filename: String(offset + i),
            })),
          );
        },
      },
      '/pulls/7',
    );
    expect(result.files).toHaveLength(500);
    expect(result.more).toBe(total > 500);
  });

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
