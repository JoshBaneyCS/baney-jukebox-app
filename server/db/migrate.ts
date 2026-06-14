import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getPool } from './pool';

/**
 * Minimal forward-only SQL migration runner.
 *
 * - Migrations live in ./migrations as NNN_name.sql and run in filename order.
 * - A schema_migrations table records what has been applied.
 * - A pg advisory lock guarantees only one replica migrates at a time, so this
 *   is safe to run on every pod's boot (run-on-boot strategy).
 */

const ADVISORY_LOCK_KEY = 472_011; // arbitrary, app-specific
const MIGRATIONS_DIR = join(__dirname, 'migrations');

async function ensureMigrationsTable(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

function listMigrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

export async function runMigrations(log: (msg: string) => void = () => {}): Promise<void> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_KEY]);
    await ensureMigrationsTable();

    const applied = new Set<string>(
      (await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map(
        (r) => r.name,
      ),
    );

    for (const file of listMigrationFiles()) {
      if (applied.has(file)) continue;
      const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
      log(`applying migration ${file}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY]).catch(() => {});
    client.release();
  }
}

// CLI entrypoint: `node dist/db/migrate.js up`
if (require.main === module) {
  // Load .env when run standalone (dev / initContainer).
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('node:fs').accessSync('.env');
    for (const line of readFileSync('.env', 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
    }
  } catch {
    /* no .env — rely on real env */
  }
  runMigrations((m) => console.log(`[migrate] ${m}`))
    .then(() => {
      console.log('[migrate] done');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[migrate] failed:', err);
      process.exit(1);
    });
}
