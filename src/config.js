import fs from 'node:fs';
import { DUTIES } from './duties.js';

/**
 * Builds the runtime config from config.json + environment variables.
 * `overrides` lets tests and the simulator inject values without env vars.
 */
export function loadConfig(env = process.env, overrides = {}) {
  const base = JSON.parse(fs.readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
  const cfg = { ...base, ...overrides };

  if (env.START_MONDAY) cfg.startMonday = env.START_MONDAY;
  if (env.DMART_START_MONTH) cfg.dmartStartMonth = env.DMART_START_MONTH;

  if (!cfg.members) cfg.members = parseMembers(env.MEMBERS);
  const adminName = (overrides.admin ?? env.ADMIN ?? cfg.members[0]?.name ?? '').toLowerCase();
  for (const m of cfg.members) m.admin = m.name.toLowerCase() === adminName || m.id === adminName;

  validate(cfg);
  return cfg;
}

export function parseMembers(raw) {
  if (!raw) throw new Error('MEMBERS is not set. Example: MEMBERS=Pruthvi,Harsh,Harshal,Yash');
  return raw.split(',').map((part) => {
    const name = part.split(':')[0].trim(); // "Name" (older "Name:phone" also accepted)
    if (!name) throw new Error(`Bad MEMBERS entry "${part}"`);
    return { id: name.toLowerCase().replace(/\s+/g, ''), name };
  });
}

function validate(cfg) {
  const n = cfg.members.length;
  if (cfg.roles.length !== n) {
    throw new Error(`config.json has ${cfg.roles.length} roles but there are ${n} members. They must match.`);
  }
  for (const role of cfg.roles) for (const d of role) if (!DUTIES[d]) throw new Error(`Unknown duty "${d}" in roles`);
  for (const pair of cfg.dmartPairs) for (const i of pair) if (i >= n) throw new Error('dmartPairs refers to a member that does not exist');
  if ([...cfg.kitchenOrder].sort().join() !== [...Array(n).keys()].join()) throw new Error('kitchenOrder must list every member index exactly once');
  if (cfg.hallShift % n === 0) throw new Error('hallShift must not be a multiple of the member count (same person would get kitchen and hall)');
  if (new Date(`${cfg.startMonday}T00:00:00Z`).getUTCDay() !== 1) throw new Error(`startMonday ${cfg.startMonday} is not a Monday`);
  const ids = new Set(cfg.members.map((m) => m.id));
  if (ids.size !== n) throw new Error('Two members have the same name');
}
