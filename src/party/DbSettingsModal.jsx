import { useState } from 'react';
import { MODES, createAdapter, migrateStore, resetDbConfig } from '../storage/index.js';

const DOT = { local: '#5B7B9A', couch: '#4E6B3C' };

/** Compact storage indicator that lives in the top bar. */
export function StorageChip({ mode, status, onOpen }) {
  const colour =
    status.state === 'error' ? '#93424F' : status.state === 'ok' ? DOT[mode] : '#96562B';
  const label = MODES.find((m) => m.id === mode)?.label || mode;
  return (
    <button
      className="party-btn storage-chip"
      onClick={onOpen}
      title={`Storage: ${label} — ${status.message}`}
    >
      <span
        className={'storage-dot' + (status.state === 'loading' || status.state === 'saving' ? ' busy' : '')}
        style={{ background: colour }}
      />
      {label}
      {status.state === 'error' && <span className="storage-warn"> ⚠</span>}
    </button>
  );
}

const overlay = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(20,14,8,0.55)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 80,
  padding: 20,
};

const card = {
  background: 'var(--panel, #f6f1e7)',
  borderRadius: 10,
  padding: '20px 22px',
  width: 520,
  maxWidth: '100%',
  maxHeight: '90vh',
  overflowY: 'auto',
  boxShadow: '0 18px 50px rgba(0,0,0,0.35)',
  border: '1px solid rgba(0,0,0,0.15)',
};

const field = {
  display: 'block',
  width: '100%',
  boxSizing: 'border-box',
  font: 'inherit',
  fontSize: 13,
  padding: '7px 9px',
  marginTop: 3,
  border: '1px solid rgba(0,0,0,0.25)',
  borderRadius: 6,
  background: 'rgba(255,255,255,0.5)',
};

const labelStyle = {
  display: 'block',
  fontSize: 11,
  textTransform: 'uppercase',
  letterSpacing: '0.08em',
  opacity: 0.75,
  marginTop: 12,
};

/**
 * Storage settings: pick where parties and characters are persisted, point the
 * app at a CouchDB instance, and copy data between the two stores.
 */
export default function DbSettingsModal({
  mode,
  setMode,
  dbConfig,
  setDbConfig,
  status,
  adapter,
  reload,
  onClose,
}) {
  const [draft, setDraft] = useState(dbConfig);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState(null); // { ok, text }

  const set = (k) => (e) => setDraft({ ...draft, [k]: e.target.value });

  const run = async (job, label) => {
    setBusy(label);
    setNote(null);
    try {
      const text = await job();
      setNote({ ok: true, text: text || 'Done.' });
    } catch (err) {
      setNote({ ok: false, text: err.message });
    } finally {
      setBusy('');
    }
  };

  const testConnection = () =>
    run(async () => {
      const probe = createAdapter('couch', draft);
      const res = await probe.ping();
      return 'Connected — ' + res.detail;
    }, 'test');

  const createDatabase = () =>
    run(async () => {
      const probe = createAdapter('couch', draft);
      const res = await probe.createDatabase();
      return res.detail;
    }, 'create');

  const applyConnection = () =>
    run(async () => {
      setDbConfig(draft);
      return 'Connection saved. Switch to Server mode to use it.';
    }, 'save');

  const copyTo = (target) =>
    run(async () => {
      const from = createAdapter(target === 'couch' ? 'local' : 'couch', draft);
      const to = createAdapter(target, draft);
      const src = await migrateStore(from, to);
      if (mode === target) await reload();
      const n = src.parties.length;
      return `Copied ${n} part${n === 1 ? 'y' : 'ies'} to ${target === 'couch' ? 'the server' : 'this browser'}.`;
    }, 'copy-' + target);

  const downloadBackup = () =>
    run(async () => {
      const raw = await adapter.exportRaw();
      const blob = new Blob([JSON.stringify(raw, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `bg3-${mode}-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      return 'Backup downloaded.';
    }, 'backup');

  const btn = (label, onClick, key, extra) => (
    <button
      className="add-row"
      style={{ margin: 0, opacity: busy && busy !== key ? 0.5 : 1, ...extra }}
      disabled={!!busy}
      onClick={onClick}
    >
      {busy === key ? '…' : label}
    </button>
  );

  return (
    <div style={overlay} onClick={onClose}>
      <div style={card} onClick={(e) => e.stopPropagation()}>
        <div className="serif" style={{ fontSize: 20, marginBottom: 2 }}>
          Where parties are saved
        </div>
        <div className="equip-hint" style={{ margin: '0 0 14px' }}>
          Gear, class and feat data always come from the JSON files in the repo. Only your parties
          and characters are stored here.
        </div>

        <div style={{ display: 'grid', gap: 8 }}>
          {MODES.map((m) => (
            <button
              key={m.id}
              onClick={() => setMode(m.id)}
              style={{
                display: 'flex',
                gap: 10,
                alignItems: 'baseline',
                textAlign: 'left',
                font: 'inherit',
                cursor: 'pointer',
                padding: '10px 12px',
                borderRadius: 8,
                border:
                  mode === m.id
                    ? '2px solid var(--accent, #8C3B2E)'
                    : '1px solid rgba(0,0,0,0.2)',
                background: mode === m.id ? 'rgba(140,59,46,0.10)' : 'transparent',
              }}
            >
              <b style={{ minWidth: 58 }}>{m.label}</b>
              <span style={{ fontSize: 12, opacity: 0.75 }}>{m.hint}</span>
            </button>
          ))}
        </div>

        <div
          style={{
            marginTop: 12,
            fontSize: 12,
            padding: '8px 10px',
            borderRadius: 6,
            background: status.state === 'error' ? 'rgba(147,66,79,0.14)' : 'rgba(0,0,0,0.05)',
          }}
        >
          <b>{status.state === 'error' ? 'Not connected' : 'Active'}:</b> {status.message}
        </div>

        <div className="serif" style={{ fontSize: 16, marginTop: 20 }}>
          CouchDB connection
        </div>

        <label style={labelStyle}>
          Server URL
          <input style={field} value={draft.url} onChange={set('url')} placeholder="/db" />
        </label>
        <div className="equip-hint" style={{ margin: '4px 0 0' }}>
          Leave as <code>/db</code> to use the Vite dev proxy (no CORS setup needed). In production
          use the full address, e.g. <code>http://tower.local:5984</code>.
        </div>

        <label style={labelStyle}>
          Database name
          <input style={field} value={draft.db} onChange={set('db')} />
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label style={labelStyle}>
            Username
            <input style={field} value={draft.user} onChange={set('user')} autoComplete="off" />
          </label>
          <label style={labelStyle}>
            Password
            <input
              style={field}
              type="password"
              value={draft.password}
              onChange={set('password')}
              autoComplete="new-password"
            />
          </label>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
          {btn('Test connection', testConnection, 'test')}
          {btn('Create database', createDatabase, 'create')}
          {btn('Save connection', applyConnection, 'save')}
          {btn(
            'Reset to .env',
            () => {
              setDraft(resetDbConfig());
              setNote({ ok: true, text: 'Reverted to the values in .env.' });
            },
            'reset'
          )}
        </div>

        <div className="serif" style={{ fontSize: 16, marginTop: 22 }}>
          Move data
        </div>
        <div className="equip-hint" style={{ margin: '2px 0 10px' }}>
          Copying <b>replaces</b> everything in the destination store.
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {btn('Local → Server', () => copyTo('couch'), 'copy-couch')}
          {btn('Server → Local', () => copyTo('local'), 'copy-local')}
          {btn('Download raw backup', downloadBackup, 'backup')}
        </div>

        {note && (
          <div
            style={{
              marginTop: 14,
              fontSize: 13,
              padding: '9px 11px',
              borderRadius: 6,
              background: note.ok ? 'rgba(78,107,60,0.16)' : 'rgba(147,66,79,0.16)',
            }}
          >
            {note.text}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
          <button className="add-row" style={{ margin: 0 }} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
