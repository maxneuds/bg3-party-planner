/** Shared helpers for the db:export / db:import scripts. No dependencies. */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** Minimal .env reader — enough for KEY=value lines with optional quotes. */
export function loadEnvFile(path = '.env') {
  const file = resolve(process.cwd(), path);
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}

export function config() {
  const url = (process.env.COUCH_URL || process.env.COUCH_TARGET || 'http://127.0.0.1:5984').replace(
    /\/+$/,
    ''
  );
  const db = process.env.COUCH_DB || process.env.VITE_COUCH_DB || 'bg3_party_planner';
  const user = process.env.COUCH_USER || process.env.VITE_COUCH_USER || '';
  const password = process.env.COUCH_PASSWORD || process.env.VITE_COUCH_PASSWORD || '';
  const headers = { Accept: 'application/json' };
  if (user) headers.Authorization = 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64');
  return { url, db, user, headers };
}

export async function couchFetch(url, init = {}) {
  let res;
  try {
    res = await fetch(url, init);
  } catch (err) {
    console.error(`\nCannot reach CouchDB at ${url}`);
    console.error('Check COUCH_URL in .env and that the container is running.\n');
    throw err;
  }
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  if (!res.ok) {
    const e = new Error(`${res.status} ${(body && (body.reason || body.error)) || res.statusText}`);
    e.status = res.status;
    throw e;
  }
  return body;
}
