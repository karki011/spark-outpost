import { it } from 'vitest';
import { createTestDb } from './support.ts';
import { localClient, createTestApp } from './app-support.ts';
it('reads only the latest Mac control switch for local voice actions', async () => {
  const t = await createTestDb();
  try {
    const app = localClient(createTestApp(t));
    await app.get('/api/setup/mac-control').expect(200, { macControl: false });
    for (const macControl of [true, false]) {
      await app.send('patch', '/api/profile', { macControl }).expect(200);
      await app
        .get('/api/setup/mac-control')
        .expect('Cache-Control', 'no-store')
        .expect(200, { macControl });
    }
  } finally {
    await t.cleanup();
  }
});
