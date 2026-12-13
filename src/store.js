import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Where the bot's state lives.
 *  - DATABASE_URL set  -> Postgres (Neon free tier). Needed on Render, whose disk is wiped on every restart.
 *  - otherwise         -> a JSON file (fine for local runs).
 */
export async function makeStore(env = process.env) {
  if (env.DATABASE_URL) return pgStore(env.DATABASE_URL);
  return fileStore(env.STATE_FILE || path.resolve('data/state.json'));
}

export function memoryStore(initial = null) {
  let state = initial;
  return {
    kind: 'memory',
    async load() { return state ? structuredClone(state) : null; },
    async save(s) { state = structuredClone(s); },
  };
}

export function fileStore(file) {
  return {
    kind: `file (${file})`,
    async load() {
      try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (err) {
        if (err.code === 'ENOENT') return null;
        throw err;
      }
    },
    async save(s) {
      await fs.mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(s, null, 2));
      await fs.rename(tmp, file);
    },
  };
}

async function pgStore(url) {
  const { default: pg } = await import('pg');
  const local = /localhost|127\.0\.0\.1/.test(url);
  const pool = new pg.Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 2 });
  await pool.query(`create table if not exists bot_state (
    id int primary key,
    data jsonb not null,
    updated_at timestamptz not null default now()
  )`);
  return {
    kind: 'postgres',
    async load() {
      const r = await pool.query('select data from bot_state where id = 1');
      return r.rows[0]?.data ?? null;
    },
    async save(s) {
      await pool.query(
        `insert into bot_state (id, data) values (1, $1)
         on conflict (id) do update set data = excluded.data, updated_at = now()`,
        [JSON.stringify(s)],
      );
    },
  };
}
