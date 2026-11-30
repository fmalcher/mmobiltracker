import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createApp } from './app.ts';
import { RevisionStore } from './revision-store.ts';

const dataDir = resolve(process.env['DATA_DIR'] ?? 'data');
const webRoot = process.env['WEB_ROOT'];
const port = Number(process.env['PORT'] ?? 3000);

mkdirSync(dataDir, { recursive: true });
const store = new RevisionStore(join(dataDir, 'mmobiltracker.sqlite'));
const app = createApp({ store, ...(webRoot ? { webRoot: resolve(webRoot) } : {}), logger: true });

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    await app.close();
    store.close();
    process.exit(0);
  });
}
await app.listen({ host: '0.0.0.0', port });
