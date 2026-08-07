#!/usr/bin/env node
/**
 * Dump every document in the CouchDB database to a single JSON file.
 *
 *   npm run db:export                      → backups/bg3-<date>.json
 *   npm run db:export -- backups/mine.json → that path
 *
 * The output is a plain array of documents (with _id/_rev), which is exactly
 * what db-import.mjs expects and what CouchDB's Fauxton UI shows you.
 * Configuration comes from .env: COUCH_URL, COUCH_DB, COUCH_USER, COUCH_PASSWORD.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { loadEnvFile, couchFetch, config } from './_couch.mjs';

loadEnvFile();

const { url, db, headers } = config();
const out =
  process.argv[2] ||
  `backups/${db}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;

const res = await couchFetch(`${url}/${encodeURIComponent(db)}/_all_docs?include_docs=true`, {
  headers,
});
const docs = (res.rows || []).map((r) => r.doc).filter((d) => d && !d._id.startsWith('_design'));

await mkdir(dirname(resolve(out)), { recursive: true });
await writeFile(resolve(out), JSON.stringify(docs, null, 2) + '\n', 'utf8');

const parties = docs.filter((d) => d.type === 'party');
console.log(`✔ ${docs.length} documents (${parties.length} parties) → ${out}`);
for (const p of parties) {
  console.log(`    · ${p.name} — ${(p.characters || []).length} characters`);
}
