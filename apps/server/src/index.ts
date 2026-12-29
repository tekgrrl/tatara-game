import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { buildServer } from './app.js';

export * from './db.js';
export * from './llm-adapter.js';
export * from './orchestrator.js';
export * from './app.js';

async function main(): Promise<void> {
  const port = Number(process.env.PORT ?? 3001);
  const host = process.env.HOST ?? '127.0.0.1';
  const dbPath = process.env.TATARA_DB_PATH ?? resolve(process.cwd(), 'tatara.db');
  const schedulerIntervalMs = Number(process.env.TATARA_SWEEP_INTERVAL_MS ?? 300_000);

  const { app } = await buildServer({
    dbPath,
    logger: true,
    schedulerIntervalMs,
  });

  await app.listen({ port, host });
  console.log(`Tatara: Ages of Making server listening on http://${host}:${port} (DB: ${dbPath})`);
}

const isEntryPoint =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  main().catch((err) => {
    console.error('Failed to start Tatara server:', err);
    process.exit(1);
  });
}
