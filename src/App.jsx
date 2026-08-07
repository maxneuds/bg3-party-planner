import { useState, useMemo, useEffect, useRef } from 'react';
import { loadGear } from './gear/catalog.js';
import { loadOrigins, loadMirrorOfLoss } from './data/partyData.js';
import { useParty } from './party/useParty.js';
import { loadClassData } from './classes/index.js';
import CharacterSheet from './CharacterSheet.jsx';
import PartyGear from './PartyGear.jsx';
import NewBuildModal from './party/NewBuildModal.jsx';
import DbSettingsModal, { StorageChip } from './party/DbSettingsModal.jsx';

export default function App() {
  const [view, setView] = useState('sheets'); // 'sheets' | 'party'
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [dbOpen, setDbOpen] = useState(false);
  const [gear, setGear] = useState([]);
  const [origins, setOrigins] = useState([]);
  const [mirrorData, setMirrorData] = useState(null);
  const [dataReady, setDataReady] = useState(false);

  const {
    mode,
    setMode,
    dbConfig,
    setDbConfig,
    adapter,
    status,
    ready: storeReady,
    reload,
    party,
    parties,
    selectParty,
    createParty,
    renameParty,
    deleteParty,
    wipeAllData,
    exportParty,
    importParty,
    characters,
    addCharacter,
    updateCharacter,
    removeCharacter,
    exportCharacter,
    importCharacter,
    loadouts,
    assign,
    clearSlot,
    move,
    resetParty,
  } = useParty();

  const [currentId, setCurrentId] = useState(characters[0]?.id);
  const fileRef = useRef(null);
  const charFileRef = useRef(null);

  useEffect(() => {
    let active = true;

    Promise.all([loadGear(), loadOrigins(), loadClassData(), loadMirrorOfLoss()])
      .then(([loadedGear, loadedOrigins, , loadedMirror]) => {
        if (!active) return;
        setGear(loadedGear);
        setOrigins(loadedOrigins);
        setMirrorData(loadedMirror);
        setDataReady(true);
      })
      .catch((err) => {
        console.error(err);
        if (active) {
          setGear([]);
          setOrigins([]);
          setDataReady(true);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // Keep the selection valid as characters are added/removed or party changes.
  useEffect(() => {
    if (!characters.find((c) => c.id === currentId)) {
      setCurrentId(characters[0]?.id);
      setEditing(false);
    }
  }, [characters, currentId]);

  const character = characters.find((c) => c.id === currentId) || characters[0];

  const gearById = useMemo(() => Object.fromEntries(gear.map((g) => [g.id, g])), [gear]);

  const accent = view === 'sheets' && character ? character.accent : '#6E675B';

  const handleCreate = (template) => {
    const id = addCharacter(template);
    setCreating(false);
    setView('sheets');
    setCurrentId(id);
    setEditing(true); // drop straight into editing a fresh build
  };

  const handleDelete = () => {
    if (!character) return;
    if (window.confirm(`Remove ${character.name} from the party?`)) {
      removeCharacter(character.id);
    }
  };

  const handleImportFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        importParty(String(reader.result));
      } catch (err) {
        window.alert('Could not import party: ' + err.message);
      }
    };
    reader.readAsText(file);
  };

  const handleImportCharFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const id = importCharacter(String(reader.result));
        setView('sheets');
        setCurrentId(id);
      } catch (err) {
        window.alert('Could not import character: ' + err.message);
      }
    };
    reader.readAsText(file);
  };

  const handleNewParty = () => {
    const name = window.prompt('Name for the new party:', 'New Party');
    if (name !== null) createParty(name.trim() || 'New Party');
  };

  const handleRenameParty = () => {
    const name = window.prompt('Rename party:', party.name);
    if (name !== null && name.trim()) renameParty(name.trim());
  };

  const handleDeleteParty = () => {
    if (window.confirm(`Delete the party “${party.name}” and all its builds?`)) {
      deleteParty();
    }
  };

  const handleWipeAllData = () => {
    const where =
      mode === 'couch'
        ? `the “${dbConfig.db}” database on ${dbConfig.url}`
        : 'this browser';
    if (
      window.confirm(
        `Wipe every party, character and gear loadout stored in ${where}? This cannot be undone.`
      )
    ) {
      wipeAllData();
    }
  };

  if (!dataReady || !storeReady || !party) {
    return (
      <div className="page" style={{ '--accent': accent }}>
        <header className="topbar">
          <div className="topbar-title serif" style={{ fontFamily: 'Lora' }}>
            Loading data…
          </div>
        </header>
      </div>
    );
  }

  return (
    <div className="page" style={{ '--accent': accent }}>
      <header className="topbar">
        <div className="topbar-title serif" style={{ fontFamily: 'Lora' }}>
          Baldur&apos;s Gate 3 Party Planner
        </div>

        <div className="partybar">
          <select
            className="party-select"
            value={party.id}
            onChange={(e) => selectParty(e.target.value)}
            title="Switch party"
          >
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button className="party-btn" onClick={handleNewParty} title="Create a new party">
            ＋
          </button>
          <button className="party-btn" onClick={handleRenameParty} title="Rename this party">
            ✎
          </button>
          <button className="party-btn" onClick={exportParty} title="Export party as JSON">
            ⭳ Export
          </button>
          <button
            className="party-btn"
            onClick={() => fileRef.current?.click()}
            title="Import party from JSON"
          >
            ⭱ Import
          </button>
          <button className="party-btn danger" onClick={handleDeleteParty} title="Delete this party">
            🗑
          </button>
          <button
            className="party-btn danger"
            onClick={handleWipeAllData}
            title="Wipe every party in the active store"
          >
            ⚠ Wipe Data
          </button>
          <StorageChip mode={mode} status={status} onOpen={() => setDbOpen(true)} />
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={handleImportFile}
          />
        </div>

        <div className="viewswitch">
          <button className={view === 'sheets' ? 'active' : ''} onClick={() => setView('sheets')}>
            Character Sheets
          </button>
          <button className={view === 'party' ? 'active' : ''} onClick={() => setView('party')}>
            Party Gear
          </button>
        </div>
      </header>

      {status.state === 'error' && (
        <div className="storage-banner">
          Storage error — changes are not being saved. {status.message}{' '}
          <button onClick={() => setDbOpen(true)}>Open storage settings</button>
        </div>
      )}

      {view === 'sheets' ? (
        <>
          <nav className="roster">
            {characters.map((c) => (
              <button
                key={c.id}
                className={c.id === currentId ? 'active' : ''}
                style={c.id === currentId ? { '--accent': c.accent } : undefined}
                onClick={() => {
                  setCurrentId(c.id);
                  setEditing(false);
                }}
              >
                <span className="name">{c.name}</span>{' '}
                <span className="tag">{c.subtitle || c.short}</span>
              </button>
            ))}
            <button
              className="roster-add"
              onClick={() => setCreating(true)}
              title="Create a new character"
            >
              + New Character
            </button>
            <button
              className="roster-add"
              onClick={() => charFileRef.current?.click()}
              title="Import a character from JSON"
            >
              ⭱ Import
            </button>
            <input
              ref={charFileRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={handleImportCharFile}
            />
          </nav>

          {character && (
            /* One template renders (and edits) whichever character is selected. */
            <CharacterSheet
              character={character}
              editing={editing}
              onToggleEdit={() => setEditing((e) => !e)}
              onDelete={handleDelete}
              onExport={() => exportCharacter(character.id)}
              onChange={(patch) => updateCharacter(character.id, patch)}
              gear={gear}
              gearById={gearById}
              loadouts={loadouts[character.id]}
              onAssign={(act, slotId, gearId) => assign(character.id, act, slotId, gearId)}
              mirrorData={mirrorData}
            />
          )}
        </>
      ) : (
        <PartyGear
          characters={characters}
          gear={gear}
          gearById={gearById}
          loadouts={loadouts}
          assign={assign}
          clearSlot={clearSlot}
          move={move}
          reset={resetParty}
        />
      )}

      {creating && (
        <NewBuildModal
          origins={origins}
          onCreate={handleCreate}
          onClose={() => setCreating(false)}
        />
      )}

      {dbOpen && (
        <DbSettingsModal
          mode={mode}
          setMode={setMode}
          dbConfig={dbConfig}
          setDbConfig={setDbConfig}
          status={status}
          adapter={adapter}
          reload={reload}
          onClose={() => setDbOpen(false)}
        />
      )}
    </div>
  );
}
