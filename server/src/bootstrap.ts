import { pgPool } from './config/db.js';
import { runMigrations } from './db/migrate.js';

async function main() {
  if (process.env.RUN_MIGRATIONS_ON_START === 'true') {
    const result = await runMigrations(pgPool);
    console.log(
      `📦 [Bootstrap] Migraciones SQL listas (aplicadas: ${result.applied.length}, omitidas: ${result.skipped.length}).`
    );
  }

  await import('./server.js');
}

main().catch((err) => {
  console.error('❌ [Bootstrap] Error fatal al iniciar el servidor:', err);
  process.exit(1);
});
