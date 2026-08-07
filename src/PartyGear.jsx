import { useState, useMemo, useRef, useEffect } from 'react';
import { SLOTS } from './gear/slots.js';
import { ACTS, activeAct } from './party/derive.js';
import EquipmentModal from './EquipmentModal.jsx';

/**
 * Whole-party gear board. Search the catalog on the left and drag gear onto a
 * character's slot; drag gear between slots to move or swap it; drag a slot's
 * gear back onto the catalog to unequip. Click any gear tile (without
 * dragging) to inspect its stats, description and location.
 */

// Which act an item can first be acquired in (from its data).
function itemAct(item) {
  return item.act || 3;
}

const CHECKLIST_KEY = 'bg3-gear-checklist-v1';

export default function PartyGear({ characters, gear, gearById, loadouts, assign, clearSlot, move, reset }) {
  const [q, setQ] = useState('');
  const [act, setAct] = useState(1); // which act's loadouts the board edits
  const [drag, setDrag] = useState(null); // { src, type, gearId, charId?, slotId? }
  const [inspect, setInspect] = useState(null); // gear item shown in the popup
  const didDrag = useRef(false); // suppress the click that follows a drag

  // ----- acquisition checklist state (persisted) -----
  const [checked, setChecked] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(CHECKLIST_KEY)) || {};
    } catch {
      return {};
    }
  });
  useEffect(() => {
    localStorage.setItem(CHECKLIST_KEY, JSON.stringify(checked));
  }, [checked]);
  const toggleChecked = (id) => setChecked((c) => ({ ...c, [id]: !c[id] }));

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = term
      ? gear.filter((g) =>
          (g.name + ' ' + g.slot + ' ' + g.rarity + ' ' + g.effect + ' ' + g.location)
            .toLowerCase()
            .includes(term)
        )
      : gear;
    return list;
  }, [gear, q]);

  // gearId -> characters using it IN THE SELECTED ACT (duplicate detection).
  const usage = useMemo(() => {
    const map = {};
    characters.forEach((c) => {
      Object.values((loadouts[c.id] || {})[act] || {}).forEach((gid) => {
        if (!gid) return;
        (map[gid] ??= []).push(c);
      });
    });
    return map;
  }, [characters, loadouts, act]);

  // gearId -> characters using it in ANY act (for the checklist).
  const usageAll = useMemo(() => {
    const map = {};
    characters.forEach((c) => {
      const seen = new Set();
      ACTS.forEach((a) => {
        Object.values((loadouts[c.id] || {})[a] || {}).forEach((gid) => {
          if (!gid || seen.has(gid)) return;
          seen.add(gid);
          (map[gid] ??= []).push(c);
        });
      });
    });
    return map;
  }, [characters, loadouts]);

  // Items in use (any act), grouped by the act they can be acquired in.
  const actGroups = useMemo(() => {
    const groups = { 1: [], 2: [], 3: [] };
    Object.keys(usageAll).forEach((gid) => {
      const item = gearById[gid];
      if (item) groups[itemAct(item)].push(item);
    });
    Object.values(groups).forEach((list) => list.sort((a, b) => a.name.localeCompare(b.name)));
    return groups;
  }, [usageAll, gearById]);

  const compatible = (slot) => drag && drag.type === slot.type;

  const dropOnSlot = (charId, slot) => {
    if (!drag) return;
    if (drag.type !== slot.type) return;
    if (drag.src === 'catalog') assign(charId, act, slot.id, drag.gearId);
    else move(act, { charId: drag.charId, slotId: drag.slotId }, { charId, slotId: slot.id });
    setDrag(null);
  };

  const startDrag = (payload) => {
    didDrag.current = true;
    setDrag(payload);
  };
  const endDrag = () => {
    setDrag(null);
    // let the trailing click (if any) be ignored, then re-arm
    setTimeout(() => (didDrag.current = false), 0);
  };
  const clickInspect = (item) => {
    if (didDrag.current) return;
    setInspect(item);
  };

  return (
    <div className="party-wrap">
      <div className="party">
        <aside className="catalog">
          <div className="catalog-head">
            <div className="section-title serif" style={{ marginBottom: 4 }}>Gear catalog</div>
            <button className="ghost-btn" onClick={reset} title="Restore starting loadouts">Reset</button>
          </div>
          <input
            className="picker-search"
            type="text"
            placeholder="Search all gear…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div
            className={'catalog-list' + (drag && drag.src === 'slot' ? ' unequip-target' : '')}
            onDragOver={(e) => {
              if (drag && drag.src === 'slot') e.preventDefault();
            }}
            onDrop={() => {
              if (drag && drag.src === 'slot') {
                clearSlot(drag.charId, act, drag.slotId);
                setDrag(null);
              }
            }}
          >
            {drag && drag.src === 'slot' && (
              <div className="unequip-hint">Drop here to unequip</div>
            )}
            {results.map((g) => (
              <div
                key={g.id}
                className="catalog-item"
                draggable
                onDragStart={() => startDrag({ src: 'catalog', type: g.type, gearId: g.id })}
                onDragEnd={endDrag}
                onClick={() => clickInspect(g)}
                title="Click for details — drag to equip"
              >
                <div className="catalog-item-top">
                  <span className="catalog-item-name">{g.name}</span>
                  <span className="catalog-item-slot">{g.slot}</span>
                </div>
                <div className="catalog-item-rarity">{g.rarity}</div>
              </div>
            ))}
            {results.length === 0 && <div className="picker-empty">No matching gear.</div>}
          </div>
        </aside>

        <div className="board-wrap">
          <div className="subtabs board-subtabs">
            {ACTS.map((a) => (
              <button
                key={a}
                className={'subtab' + (act === a ? ' active' : '')}
                onClick={() => setAct(a)}
              >
                Act {a} gear
              </button>
            ))}
          </div>
          <div className="board" style={{ gridTemplateColumns: `120px repeat(${characters.length}, 1fr)` }}>
            <div className="board-corner" />
            {characters.map((c) => (
              <div className="board-charhead" key={c.id} style={{ '--accent': c.accent }}>
                <div className="board-charname">{c.name}</div>
                <div className="board-chartag">{c.subtitle || c.short}</div>
              </div>
            ))}

            {SLOTS.map((slot) => (
              <div className="board-row" key={slot.id} style={{ display: 'contents' }}>
                <div className="board-slotlabel">{slot.label}</div>
                {characters.map((c) => {
                  const item = gearById[loadouts[c.id][act][slot.id]];
                  const conflict = item && (usage[item.id] || []).length > 1;
                  const isSource =
                    drag && drag.src === 'slot' && drag.charId === c.id && drag.slotId === slot.id;
                  return (
                    <div
                      key={c.id + slot.id}
                      className={
                        'cell' +
                        (compatible(slot) ? ' drop-ok' : '') +
                        (isSource ? ' dragging' : '')
                      }
                      onDragOver={(e) => {
                        if (compatible(slot)) e.preventDefault();
                      }}
                      onDrop={() => dropOnSlot(c.id, slot)}
                    >
                      {item ? (
                        <div
                          className={'cell-gear' + (conflict ? ' conflict' : '')}
                          style={{ '--accent': c.accent }}
                          draggable
                          onDragStart={() =>
                            startDrag({ src: 'slot', type: slot.type, gearId: item.id, charId: c.id, slotId: slot.id })
                          }
                          onDragEnd={endDrag}
                          onClick={() => clickInspect(item)}
                          title={
                            conflict
                              ? 'Equipped by more than one character — only one copy exists in the game'
                              : 'Click for details — drag to move'
                          }
                        >
                          <span className="cell-gear-name">{item.name}</span>
                          <span className="cell-gear-rarity">{item.rarity}</span>
                          {conflict && <span className="cell-gear-conflict">⚠ duplicate</span>}
                        </div>
                      ) : (
                        <div className="cell-empty">—</div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      <section className="checklist">
        <div className="section-title serif">Acquisition checklist</div>
        <p className="checklist-sub">
          Every item equipped in any act’s loadout across the party, grouped by the act in which you can get it.
        </p>
        <div className="checklist-acts">
          {[1, 2, 3].map((act) => (
            <div className="checklist-act" key={act}>
              <div className="checklist-act-head">
                <span className="checklist-act-name">Act {act}</span>
                <span className="checklist-act-count">
                  {actGroups[act].filter((i) => checked[i.id]).length}/{actGroups[act].length}
                </span>
              </div>
              {actGroups[act].length === 0 && (
                <div className="checklist-empty">Nothing needed in this act.</div>
              )}
              {actGroups[act].map((item) => (
                <label
                  className={'checklist-item' + (checked[item.id] ? ' done' : '')}
                  key={item.id}
                >
                  <input
                    type="checkbox"
                    checked={!!checked[item.id]}
                    onChange={() => toggleChecked(item.id)}
                  />
                  <span className="checklist-item-body">
                    <span className="checklist-item-top">
                      <button
                        type="button"
                        className="checklist-item-name"
                        onClick={(e) => {
                          e.preventDefault();
                          setInspect(item);
                        }}
                        title="Show item details"
                      >
                        {item.name}
                      </button>
                      <span className="checklist-item-users">
                        {(usageAll[item.id] || []).map((c) => (
                          <span className="checklist-user" key={c.id} style={{ '--accent': c.accent }}>
                            {c.name}
                          </span>
                        ))}
                      </span>
                    </span>
                    <span className="checklist-item-where">
                      <strong>{item.location}</strong> — {item.where}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          ))}
        </div>
      </section>

      {inspect && <EquipmentModal item={inspect} onClose={() => setInspect(null)} />}
    </div>
  );
}
