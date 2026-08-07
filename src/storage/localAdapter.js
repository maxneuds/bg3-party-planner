/**
 * Local (browser) storage adapter — the zero-setup mode.
 *
 * The whole store lives under one key as a single JSON blob, which is exactly
 * the shape the Export button writes to disk. Nothing leaves the device.
 */

export const STORE_KEY = 'bg3-parties-v1';
export const LEGACY_KEY = 'bg3-party-v2';
export const CHECKLIST_KEY = 'bg3-gear-checklist-v1';

const uid = (base) => (base || 'id') + '-' + Math.random().toString(36).slice(2, 8);

export function createLocalAdapter() {
  return {
    id: 'local',
    label: 'Local',
    describe: () => `Browser localStorage · key “${STORE_KEY}”`,

    async ping() {
      const probe = '__bg3_probe__';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      const raw = localStorage.getItem(STORE_KEY) || '';
      return {
        ok: true,
        detail: raw ? `${(raw.length / 1024).toFixed(1)} KB stored` : 'No data saved yet',
      };
    },

    /** Returns the raw store, or null when nothing has been saved yet. */
    async load() {
      try {
        const saved = JSON.parse(localStorage.getItem(STORE_KEY));
        if (saved && Array.isArray(saved.parties) && saved.parties.length) return saved;
      } catch {
        /* fall through to the legacy check */
      }
      // Migrate the pre-multi-party save format (a bare character array).
      try {
        const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY));
        if (Array.isArray(legacy) && legacy.length) {
          const id = uid('party');
          return { currentId: id, parties: [{ id, name: 'Main Group', characters: legacy }] };
        }
      } catch {
        /* ignore */
      }
      return null;
    },

    async save(store) {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
    },

    /** Removes this app's data only — connection settings survive. */
    async wipe() {
      [STORE_KEY, LEGACY_KEY, CHECKLIST_KEY].forEach((k) => localStorage.removeItem(k));
    },

    async exportRaw() {
      return JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    },
  };
}
