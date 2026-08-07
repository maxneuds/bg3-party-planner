#!/usr/bin/env node
/**
 * Restore a JSON dump into CouchDB.
 *
 *   npm run db:import -- backups/bg3-2026-08-07.json
 *   npm run db:import -- backups/x.json --replace   (wipe the database first)
 *
 * Accepts either a plain array of documents (what db-export.mjs writes) or a
 * party file exported from the app ({ name, characters }).
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadEnvFile, couchFetch, config } from './_couch.mjs';

loadEnvFile();

const args = process.argv.slice(2);
const replace = args.includes('--replace');
const file = args.find((a) => !a.startsWith('--'));

if (!file) {
  console.error('Usage: npm run db:import -- <file.json> [--replace]');
  process.exit(1);
}

const { url, db, headers } = config();
const dbUrl = `${url}/${encodeURIComponent(db)}`;
const json = (method, body) => ({
  method,
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

// Make sure the database exists.
try {
  await couchFetch(dbUrl, { headers });
} catch (e) {
  if (e.status !== 404) throw e;
  await couchFetch(dbUrl, { method: 'PUT', headers });
  console.log(`· created database "${db}"`);
}

const raw = JSON.parse(await readFile(resolve(file), 'utf8'));

let docs;
if (Array.isArray(raw)) {
  docs = raw;
} else if (Array.isArray(raw.characters)) {
  const id = 'party:' + (raw.id || 'imported-' + Date.now().toString(36));
  docs = [{ _id: id, type: 'party', name: raw.name || 'Imported Party', characters: raw.characters, order: 0 }];
} else if (Array.isArray(raw.parties)) {
  docs = raw.parties.map((p, i) => ({
    _id: 'party:' + p.id,
    type: 'party',
    name: p.name,
    characters: p.characters || [],
    order: i,
  }));
  if (raw.currentId) docs.push({ _id: 'app:settings', type: 'settings', currentId: raw.currentId });
} else {
  console.error('Unrecognised file. Expected a document array, a party export, or a full store.');
  process.exit(1);
}

if (replace) {
  const all = await couchFetch(`${dbUrl}/_all_docs`, { headers });
  const dead = (all.rows || [])
    .filter((r) => !r.id.startsWith('_design'))
    .map((r) => ({ _id: r.id, _rev: r.value.rev, _deleted: true }));
  if (dead.length) await couchFetch(`${dbUrl}/_bulk_docs`, json('POST', { docs: dead }));
  console.log(`· wiped ${dead.length} existing documents`);
}

// Carry over the current _rev of anything already present, otherwise CouchDB
// rejects the write with a conflict.
const existing = await couchFetch(`${dbUrl}/_all_docs`, { headers });
const revs = Object.fromEntries((existing.rows || []).map((r) => [r.id, r.value.rev]));

const payload = docs.map((d) => {
  const { _rev, ...rest } = d;
  return revs[d._id] ? { ...rest, _rev: revs[d._id] } : rest;
});

const result = await couchFetch(`${dbUrl}/_bulk_docs`, json('POST', { docs: payload }));
const failed = result.filter((r) => r.error);
console.log(`✔ imported ${result.length - failed.length}/${result.length} documents into "${db}"`);
if (failed.length) {
  for (const f of failed) console.error(`  ✗ ${f.id}: ${f.error} — ${f.reason}`);
  process.exit(1);
}
