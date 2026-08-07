/**
 * Storage configuration.
 *
 * Two persistence modes ship with the app:
 *   'local' — the browser's localStorage. Zero setup, per-device, and the JSON
 *             import/export buttons are the way data leaves the machine.
 *   'couch' — a CouchDB document database (one JSON document per party) that
 *             you can host anywhere, e.g. Docker on unRAID.
 *
 * Defaults come from Vite env vars (`.env`), and can be overridden at runtime
 * from the in-app Database dialog — the override is stored in localStorage so a
 * production build can be re-pointed at a different server without rebuilding.
 */

const CONFIG_KEY = 'bg3-db-config-v1';
const MODE_KEY = 'bg3-storage-mode-v1';

export const MODES = [
  { id: 'local', label: 'Local', hint: 'Saved in this browser only' },
  { id: 'couch', label: 'Server', hint: 'CouchDB document database' },
];

export function envDefaults() {
  return {
    url: import.meta.env.VITE_COUCH_URL || '/db',
    db: import.meta.env.VITE_COUCH_DB || 'bg3_party_planner',
    user: import.meta.env.VITE_COUCH_USER || '',
    password: import.meta.env.VITE_COUCH_PASSWORD || '',
  };
}

export function getDbConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(CONFIG_KEY));
    if (saved && typeof saved === 'object') return { ...envDefaults(), ...saved };
  } catch {
    /* ignore malformed config */
  }
  return envDefaults();
}

export function saveDbConfig(cfg) {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    /* storage unavailable — config stays in memory for this session */
  }
}

export function resetDbConfig() {
  try {
    localStorage.removeItem(CONFIG_KEY);
  } catch {
    /* ignore */
  }
  return envDefaults();
}

export function getMode() {
  try {
    const m = localStorage.getItem(MODE_KEY);
    if (m === 'local' || m === 'couch') return m;
  } catch {
    /* ignore */
  }
  return import.meta.env.VITE_DEFAULT_STORAGE === 'couch' ? 'couch' : 'local';
}

export function saveMode(mode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* ignore */
  }
}
