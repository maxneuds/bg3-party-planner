import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { loadSeedCharacters } from '../data/partyData.js';
import { SLOTS, SLOT_BY_ID } from '../gear/slots.js';
import { ACTS } from './derive.js';
import {
  createAdapter,
  getMode,
  saveMode,
  getDbConfig,
  saveDbConfig,
} from '../storage/index.js';

/**
 * Multi-party store, backed by a swappable storage adapter.
 *
 *   { currentId, parties: [{ id, name, characters: [...] }] }
 *
 * In 'local' mode the whole thing is one localStorage blob; in 'couch' mode
 * each party is its own CouchDB document. Everything above the adapter — the
 * shape, the normalisation, the operations — is identical either way, so the
 * UI never has to care which mode is active.
 *
 * A party's JSON file (export/import) is exactly one entry of `parties`: it
 * carries the party name and every character incl. abilities, facts,
 * progression, spells and equipped loadouts.
 */

const emptyLoadout = () => Object.fromEntries(SLOTS.map((s) => [s.id, null]));

// Gear ids that were renamed/removed from the gear data — remap on read so
// saved loadouts keep pointing at a real item. Never clear stored state.
const LEGACY_GEAR_IDS = {
  'spellmight-ring': 'killers-sweetheart',
};

const remapGearId = (gid) => (gid && LEGACY_GEAR_IDS[gid]) || gid;

const normalizeLoadout = (lo) => {
  const merged = { ...emptyLoadout(), ...(lo || {}) };
  Object.keys(merged).forEach((k) => {
    merged[k] = remapGearId(merged[k]);
  });
  return merged;
};

// Per-act loadouts: { 1: {slot: gearId}, 2: {...}, 3: {...} }.
// A pre-acts save has a single `loadout` — treat it as the Act 3 (final) build.
const normalizeLoadouts = (c) => {
  const src = c.loadouts || (c.loadout ? { 3: c.loadout } : {});
  return Object.fromEntries(ACTS.map((a) => [a, normalizeLoadout(src[a])]));
};

function structuredCloneSafe(obj) {
  try {
    return structuredClone(obj);
  } catch {
    return JSON.parse(JSON.stringify(obj));
  }
}

const normalizeCharacters = (list) =>
  (Array.isArray(list) ? list : []).map((c) => {
    const { loadout, ...rest } = c;
    return { ...rest, loadouts: normalizeLoadouts(c) };
  });

function seedChars(list = []) {
  return normalizeCharacters(list.map(structuredCloneSafe));
}

const uid = (base) => (base || 'id') + '-' + Math.random().toString(36).slice(2, 8);

function defaultStore() {
  const id = uid('party');
  return {
    currentId: id,
    parties: [{ id, name: 'Main Group', characters: [] }],
  };
}

function normalizeStore(raw) {
  if (!raw || !Array.isArray(raw.parties) || !raw.parties.length) return defaultStore();
  const parties = raw.parties.map((p) => ({
    id: p.id || uid('party'),
    name: p.name || 'Party',
    characters: normalizeCharacters(p.characters),
  }));
  const currentId = parties.some((p) => p.id === raw.currentId) ? raw.currentId : parties[0].id;
  return { currentId, parties };
}

// Accepts an exported party file ({name, characters}) or a bare character array.
export function parsePartyFile(text) {
  const data = JSON.parse(text);
  const chars = Array.isArray(data) ? data : data.characters;
  if (!Array.isArray(chars) || !chars.length) {
    throw new Error('No characters found in file');
  }
  chars.forEach((c) => {
    if (!c || typeof c !== 'object' || !c.name) {
      throw new Error('Malformed character entry');
    }
  });
  return {
    name: (!Array.isArray(data) && data.name) || 'Imported Party',
    characters: normalizeCharacters(chars.map(structuredCloneSafe)),
  };
}

const SAVE_DEBOUNCE_MS = 500;

export function useParty() {
  const [mode, setModeState] = useState(getMode);
  const [dbConfig, setDbConfigState] = useState(getDbConfig);
  const [store, setStore] = useState(null);
  const [ready, setReady] = useState(false);
  // { state: 'loading' | 'ok' | 'saving' | 'error', message }
  const [status, setStatus] = useState({ state: 'loading', message: 'Opening store…' });
  const [seedCharacterData, setSeedCharacterData] = useState([]);
  const lastSaved = useRef('');

  const adapter = useMemo(() => createAdapter(mode, dbConfig), [mode, dbConfig]);

  const setMode = useCallback((next) => {
    saveMode(next);
    setModeState(next);
  }, []);

  const setDbConfig = useCallback((next) => {
    saveDbConfig(next);
    setDbConfigState(next);
  }, []);

  // Reference data used by "Reset to seed party" — ships in public/data.
  useEffect(() => {
    let active = true;
    loadSeedCharacters()
      .then((data) => active && setSeedCharacterData(Array.isArray(data) ? data : []))
      .catch(() => active && setSeedCharacterData([]));
    return () => {
      active = false;
    };
  }, []);

  // Load whenever the adapter changes (mode switch or connection change).
  useEffect(() => {
    let active = true;
    setReady(false);
    setStatus({ state: 'loading', message: 'Opening store…' });
    adapter
      .load()
      .then((raw) => {
        if (!active) return;
        const next = normalizeStore(raw);
        lastSaved.current = JSON.stringify(next);
        setStore(next);
        setReady(true);
        setStatus({ state: 'ok', message: adapter.describe() });
      })
      .catch((err) => {
        if (!active) return;
        console.error('[storage] load failed', err);
        const next = defaultStore();
        // Do NOT mark this as saved: a failed connection must never overwrite
        // the server with an empty store on the next edit.
        lastSaved.current = '__unloaded__';
        setStore(next);
        setReady(true);
        setStatus({ state: 'error', message: err.message });
      });
    return () => {
      active = false;
    };
  }, [adapter]);

  // Debounced write-back.
  useEffect(() => {
    if (!ready || !store) return;
    const json = JSON.stringify(store);
    if (json === lastSaved.current) return;
    const t = setTimeout(() => {
      setStatus((s) => (s.state === 'error' ? s : { state: 'saving', message: 'Saving…' }));
      adapter
        .save(store)
        .then(() => {
          lastSaved.current = json;
          setStatus({ state: 'ok', message: adapter.describe() });
        })
        .catch((err) => {
          console.error('[storage] save failed', err);
          setStatus({ state: 'error', message: err.message });
        });
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [store, ready, adapter]);

  const party = store?.parties.find((p) => p.id === store.currentId) || store?.parties[0] || null;
  const characters = party?.characters || [];

  // Update the characters array of the CURRENT party.
  const setCharacters = useCallback((updater) => {
    setStore((s) => {
      if (!s) return s;
      return {
        ...s,
        parties: s.parties.map((p) =>
          p.id === s.currentId
            ? { ...p, characters: typeof updater === 'function' ? updater(p.characters) : updater }
            : p
        ),
      };
    });
  }, []);

  /* ---------- party-level operations ---------- */

  const selectParty = useCallback((id) => {
    setStore((s) => (s ? { ...s, currentId: id } : s));
  }, []);

  const createParty = useCallback((name, chars) => {
    const id = uid('party');
    setStore((s) => ({
      currentId: id,
      parties: [...(s?.parties || []), { id, name: name || 'New Party', characters: chars || [] }],
    }));
    return id;
  }, []);

  const renameParty = useCallback((name) => {
    setStore((s) =>
      s ? { ...s, parties: s.parties.map((p) => (p.id === s.currentId ? { ...p, name } : p)) } : s
    );
  }, []);

  const deleteParty = useCallback(() => {
    setStore((s) => {
      if (!s) return s;
      const rest = s.parties.filter((p) => p.id !== s.currentId);
      if (!rest.length) return defaultStore();
      return { currentId: rest[0].id, parties: rest };
    });
  }, []);

  /**
   * Wipe every party/character in the ACTIVE store (local blob or CouchDB
   * database) and start over with a blank "Main Group". Connection settings
   * are deliberately kept so you are not locked out of the server.
   */
  const wipeAllData = useCallback(async () => {
    setStatus({ state: 'saving', message: 'Wiping…' });
    try {
      await adapter.wipe();
      const next = defaultStore();
      lastSaved.current = JSON.stringify(next);
      await adapter.save(next, { force: true });
      setStore(next);
      setStatus({ state: 'ok', message: adapter.describe() });
    } catch (err) {
      console.error('[storage] wipe failed', err);
      setStatus({ state: 'error', message: err.message });
    }
  }, [adapter]);

  // Export the current party as a downloadable JSON file.
  const exportParty = useCallback(() => {
    if (!party) return;
    const data = { name: party.name, characters: party.characters };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download =
      party.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }, [party]);

  // Import a party file's text; becomes a new saved party and selects it.
  const importParty = useCallback(
    (text) => {
      const parsed = parsePartyFile(text); // throws on bad input
      return createParty(parsed.name, parsed.characters);
    },
    [createParty]
  );

  /* ---------- character operations (current party) ---------- */

  const addCharacter = useCallback(
    (template) => {
      const id = uid(template.id);
      const c = {
        short: 'New Hero',
        tag: 'Custom',
        name: 'New Hero',
        subtitle: '',
        accent: '#2F6B5E',
        role: '',
        facts: [],
        abilities: [],
        classSplit: [],
        proficiencies: [],
        features: [],
        progression: [],
        spells: [],
        smiteNote: '',
        ...structuredCloneSafe(template),
        id,
        loadouts: normalizeLoadouts(template),
      };
      delete c.label;
      delete c.loadout;
      setCharacters((list) => [...list, c]);
      return id;
    },
    [setCharacters]
  );

  const updateCharacter = useCallback(
    (id, patch) => {
      setCharacters((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    },
    [setCharacters]
  );

  const removeCharacter = useCallback(
    (id) => {
      setCharacters((list) => list.filter((c) => c.id !== id));
    },
    [setCharacters]
  );

  const resetParty = useCallback(
    () => setCharacters(seedChars(seedCharacterData)),
    [seedCharacterData, setCharacters]
  );

  // Export one character as a downloadable JSON file.
  const exportCharacter = useCallback(
    (id) => {
      const c = characters.find((x) => x.id === id);
      if (!c) return;
      const blob = new Blob([JSON.stringify({ type: 'bg3-character', character: c }, null, 2)], {
        type: 'application/json',
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download =
        (c.name || 'character').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() +
        '.json';
      a.click();
      URL.revokeObjectURL(a.href);
    },
    [characters]
  );

  // Import a single character file into the current party.
  const importCharacter = useCallback(
    (text) => {
      const data = JSON.parse(text);
      const c = data && data.character ? data.character : data;
      if (!c || typeof c !== 'object' || Array.isArray(c) || !c.name) {
        throw new Error('Not a character file');
      }
      return addCharacter(structuredCloneSafe(c));
    },
    [addCharacter]
  );

  /* ---------- loadout operations (per act) ---------- */

  const assign = useCallback(
    (charId, act, slotId, gearId) => {
      setCharacters((list) =>
        list.map((c) =>
          c.id === charId
            ? { ...c, loadouts: { ...c.loadouts, [act]: { ...c.loadouts[act], [slotId]: gearId } } }
            : c
        )
      );
    },
    [setCharacters]
  );

  const clearSlot = useCallback(
    (charId, act, slotId) => assign(charId, act, slotId, null),
    [assign]
  );

  const move = useCallback(
    (act, from, to) => {
      if (from.charId === to.charId && from.slotId === to.slotId) return;
      if (SLOT_BY_ID[from.slotId].type !== SLOT_BY_ID[to.slotId].type) return;
      setCharacters((list) => {
        const byId = Object.fromEntries(list.map((c) => [c.id, c]));
        const moving = byId[from.charId].loadouts[act][from.slotId];
        const displaced = byId[to.charId].loadouts[act][to.slotId] || null;
        const patch = (c, lo) => ({ ...c, loadouts: { ...c.loadouts, [act]: lo } });
        return list.map((c) => {
          if (c.id === to.charId && c.id === from.charId) {
            return patch(c, {
              ...c.loadouts[act],
              [to.slotId]: moving,
              [from.slotId]: displaced,
            });
          }
          if (c.id === to.charId) return patch(c, { ...c.loadouts[act], [to.slotId]: moving });
          if (c.id === from.charId) return patch(c, { ...c.loadouts[act], [from.slotId]: displaced });
          return c;
        });
      });
    },
    [setCharacters]
  );

  const loadouts = useMemo(
    () => Object.fromEntries(characters.map((c) => [c.id, c.loadouts])),
    [characters]
  );

  // Force a re-read from the active store (after a migration, or to pick up
  // changes another device wrote to CouchDB).
  const reload = useCallback(async () => {
    setStatus({ state: 'loading', message: 'Reloading…' });
    try {
      const next = normalizeStore(await adapter.load());
      lastSaved.current = JSON.stringify(next);
      setStore(next);
      setStatus({ state: 'ok', message: adapter.describe() });
    } catch (err) {
      setStatus({ state: 'error', message: err.message });
      throw err;
    }
  }, [adapter]);

  return {
    // storage
    mode,
    setMode,
    dbConfig,
    setDbConfig,
    adapter,
    status,
    ready,
    reload,
    // party level
    party,
    parties: store?.parties || [],
    selectParty,
    createParty,
    renameParty,
    deleteParty,
    wipeAllData,
    exportParty,
    importParty,
    // characters
    characters,
    addCharacter,
    updateCharacter,
    removeCharacter,
    resetParty,
    exportCharacter,
    importCharacter,
    // loadouts
    loadouts,
    assign,
    clearSlot,
    move,
  };
}
