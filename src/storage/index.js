import { createLocalAdapter } from './localAdapter.js';
import { createCouchAdapter } from './couchAdapter.js';

export * from './config.js';
export { STORE_KEY, LEGACY_KEY, CHECKLIST_KEY } from './localAdapter.js';

export function createAdapter(mode, cfg) {
  return mode === 'couch' ? createCouchAdapter(cfg) : createLocalAdapter();
}

/**
 * Copy everything from one store to the other (Local → Server or back).
 * The destination is emptied first, so this is a replace, not a merge.
 */
export async function migrateStore(from, to) {
  const src = (await from.load()) || { currentId: null, parties: [] };
  await to.load(); // primes revs so the wipe/write below is well-formed
  await to.wipe();
  if (src.parties.length) await to.save(src, { force: true });
  return src;
}
