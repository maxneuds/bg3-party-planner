/**
 * CouchDB adapter — the "server" storage mode.
 *
 * CouchDB is a NoSQL document database that speaks plain HTTP and stores plain
 * JSON, which makes it a perfect fit here: the browser talks to it directly (no
 * backend of our own), every party is one document, and a full backup is a
 * single GET that returns valid JSON.
 *
 * Document layout
 *   party:<partyId>   { type: 'party',    name, characters: [...], order }
 *   app:settings      { type: 'settings', currentId }
 *
 * Only the reference data (gear, classes, feats…) stays out of the database —
 * that lives in public/data/*.json and ships with the repo.
 */

const SETTINGS_ID = 'app:settings';
const PARTY_PREFIX = 'party:';

// btoa() throws on non-Latin1 characters; encode to UTF-8 bytes first.
const b64 = (s) => btoa(Array.from(new TextEncoder().encode(s), (c) => String.fromCharCode(c)).join(''));

export function createCouchAdapter(cfg) {
  const base = String(cfg.url || '/db').replace(/\/+$/, '');
  const db = String(cfg.db || 'bg3_party_planner');
  const dbPath = '/' + encodeURIComponent(db);

  // _rev per document id, plus a snapshot of the last-written body so save()
  // only PUTs documents that actually changed.
  const revs = new Map();
  const snapshot = new Map();

  const headers = (extra) => {
    const h = { Accept: 'application/json', ...extra };
    if (cfg.user) h.Authorization = 'Basic ' + b64(cfg.user + ':' + (cfg.password || ''));
    return h;
  };

  const req = async (path, init = {}) => {
    let res;
    try {
      res = await fetch(base + path, { ...init, headers: headers(init.headers) });
    } catch (networkErr) {
      const e = new Error(
        `Cannot reach CouchDB at ${base}. Check the URL, that the container is running, and CORS.`
      );
      e.cause = networkErr;
      throw e;
    }
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { raw: text };
    }
    if (!res.ok) {
      const reason = (body && (body.reason || body.error)) || res.statusText;
      const e = new Error(`${res.status} ${reason}`);
      e.status = res.status;
      e.body = body;
      throw e;
    }
    return body;
  };

  const json = (method, body) => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const docPath = (id) => `${dbPath}/${encodeURIComponent(id)}`;

  const ensureDb = async () => {
    try {
      return await req(dbPath);
    } catch (e) {
      if (e.status !== 404) throw e;
      await req(dbPath, { method: 'PUT' });
      return req(dbPath);
    }
  };

  const putDoc = async (doc) => {
    const send = (rev) => req(docPath(doc._id), json('PUT', rev ? { ...doc, _rev: rev } : doc));
    try {
      const r = await send(revs.get(doc._id));
      revs.set(doc._id, r.rev);
      return r;
    } catch (e) {
      if (e.status !== 409) throw e;
      // Someone else (another tab/device) wrote first — take their rev and retry once.
      let current = null;
      try {
        current = await req(docPath(doc._id));
      } catch {
        /* document vanished — retry as a fresh create */
      }
      const r = await send(current && current._rev);
      revs.set(doc._id, r.rev);
      return r;
    }
  };

  return {
    id: 'couch',
    label: 'Server',
    describe: () => `CouchDB · ${base}${dbPath}`,

    async ping() {
      const info = await req(dbPath);
      return {
        ok: true,
        detail: `${info.doc_count} document${info.doc_count === 1 ? '' : 's'} in “${db}”`,
      };
    },

    async createDatabase() {
      const info = await ensureDb();
      return { ok: true, detail: `Database “${db}” ready (${info.doc_count} docs)` };
    },

    /** Returns the store, or null when the database is empty. */
    async load() {
      await ensureDb();
      const res = await req(`${dbPath}/_all_docs?include_docs=true`);
      revs.clear();
      snapshot.clear();

      const parties = [];
      let currentId = null;

      (res.rows || []).forEach((row) => {
        const d = row.doc;
        if (!d || d._id.startsWith('_design')) return;
        revs.set(d._id, d._rev);
        if (d._id === SETTINGS_ID) {
          currentId = d.currentId;
          snapshot.set(SETTINGS_ID, JSON.stringify({ currentId: d.currentId }));
          return;
        }
        if (d.type === 'party' || d._id.startsWith(PARTY_PREFIX)) {
          const id = d._id.slice(PARTY_PREFIX.length);
          const party = {
            id,
            name: d.name || 'Party',
            characters: Array.isArray(d.characters) ? d.characters : [],
          };
          const order = Number.isFinite(d.order) ? d.order : 1e6;
          parties.push({ party, order });
          snapshot.set(d._id, JSON.stringify({ name: party.name, characters: party.characters, order }));
        }
      });

      if (!parties.length) return null;
      parties.sort((a, b) => a.order - b.order || a.party.name.localeCompare(b.party.name));
      const list = parties.map((p) => p.party);
      return {
        currentId: list.some((p) => p.id === currentId) ? currentId : list[0].id,
        parties: list,
      };
    },

    /** Writes changed parties only; `force` rewrites everything (used by migrate). */
    async save(store, { force = false } = {}) {
      await ensureDb();
      const now = new Date().toISOString();
      const keep = new Set();

      for (let i = 0; i < store.parties.length; i++) {
        const p = store.parties[i];
        const _id = PARTY_PREFIX + p.id;
        keep.add(_id);
        const payload = { name: p.name, characters: p.characters, order: i };
        const body = JSON.stringify(payload);
        if (!force && snapshot.get(_id) === body) continue;
        await putDoc({ _id, type: 'party', ...payload, updatedAt: now });
        snapshot.set(_id, body);
      }

      // Parties deleted in the UI become deleted documents.
      for (const [_id, rev] of [...revs.entries()]) {
        if (!_id.startsWith(PARTY_PREFIX) || keep.has(_id)) continue;
        try {
          await req(`${docPath(_id)}?rev=${encodeURIComponent(rev)}`, { method: 'DELETE' });
        } catch (e) {
          if (e.status !== 404) throw e;
        }
        revs.delete(_id);
        snapshot.delete(_id);
      }

      const settingsBody = JSON.stringify({ currentId: store.currentId });
      if (force || snapshot.get(SETTINGS_ID) !== settingsBody) {
        await putDoc({ _id: SETTINGS_ID, type: 'settings', currentId: store.currentId, updatedAt: now });
        snapshot.set(SETTINGS_ID, settingsBody);
      }
    },

    async wipe() {
      await ensureDb();
      const res = await req(`${dbPath}/_all_docs`);
      const docs = (res.rows || [])
        .filter((r) => !r.id.startsWith('_design'))
        .map((r) => ({ _id: r.id, _rev: r.value.rev, _deleted: true }));
      if (docs.length) await req(`${dbPath}/_bulk_docs`, json('POST', { docs }));
      revs.clear();
      snapshot.clear();
    },

    /** Every document, as a plain JSON array — the same thing scripts/db-export.sh writes. */
    async exportRaw() {
      const res = await req(`${dbPath}/_all_docs?include_docs=true`);
      return (res.rows || []).map((r) => r.doc).filter((d) => d && !d._id.startsWith('_design'));
    },
  };
}
