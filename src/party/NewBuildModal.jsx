import { useEffect } from 'react';

/** Modal for creating a new build from an origin or a custom template. */
export default function NewBuildModal({ origins, onCreate, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const companions = origins.filter((o) => o.id !== 'custom' && o.id !== 'durge');
  const specials = origins.filter((o) => o.id === 'durge' || o.id === 'custom');

  const Card = (o) => (
    <button key={o.id} className="build-card" onClick={() => onCreate(o)} style={{ '--accent': o.accent }}>
      <span className="build-card-dot" />
      <span className="build-card-body">
        <span className="build-card-name">{o.label}</span>
        <span className="build-card-sub">{o.subtitle}</span>
      </span>
    </button>
  );

  return (
    <div className="overlay" onClick={onClose}>
      <div
        className="picker"
        role="dialog"
        aria-modal="true"
        aria-label="New build"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="picker-head">
          <div>
            <div className="modal-slot">Add to party</div>
            <div className="picker-title serif">New build</div>
          </div>
          <button className="modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>

        <div className="picker-list">
          <div className="build-group-label">Origin companions</div>
          <div className="build-grid">{companions.map(Card)}</div>
          <div className="build-group-label">Custom</div>
          <div className="build-grid">{specials.map(Card)}</div>
        </div>
      </div>
    </div>
  );
}
