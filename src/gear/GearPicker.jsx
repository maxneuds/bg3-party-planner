import { useState, useEffect, useMemo, useRef } from 'react';

/**
 * Searchable gear lookup for a single slot. Shows only gear whose type
 * matches the slot; picking one calls onPick(gearId). onPick(null) unequips.
 */
export default function GearPicker({ slot, gear, currentId, onPick, onClose }) {
  const [q, setQ] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const results = useMemo(() => {
    const pool = gear.filter((g) => g.type === slot.type);
    const term = q.trim().toLowerCase();
    if (!term) return pool;
    return pool.filter((g) =>
      (g.name + ' ' + g.rarity + ' ' + g.effect + ' ' + g.location)
        .toLowerCase()
        .includes(term)
    );
  }, [gear, slot.type, q]);

  return (
    <div className="overlay" onClick={onClose}>
      <div
        className="picker"
        role="dialog"
        aria-modal="true"
        aria-label={'Choose ' + slot.label}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="picker-head">
          <div>
            <div className="modal-slot">{slot.label}</div>
            <div className="picker-title serif">Choose gear</div>
          </div>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <input
          ref={inputRef}
          className="picker-search"
          type="text"
          placeholder={'Search ' + slot.label.toLowerCase() + ' gear…'}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />

        <div className="picker-list">
          {currentId && (
            <button className="picker-unequip" onClick={() => onPick(null)}>
              ✕ Unequip current
            </button>
          )}
          {results.map((g) => (
            <button
              key={g.id}
              className={'picker-item' + (g.id === currentId ? ' current' : '')}
              onClick={() => onPick(g.id)}
            >
              <div className="picker-item-top">
                <span className="picker-item-name">{g.name}</span>
                <span className="picker-item-rarity">{g.rarity}</span>
              </div>
              <div className="picker-item-effect">{g.effect}</div>
              <div className="picker-item-loc">{g.location}</div>
            </button>
          ))}
          {results.length === 0 && (
            <div className="picker-empty">No matching gear.</div>
          )}
        </div>
      </div>
    </div>
  );
}
