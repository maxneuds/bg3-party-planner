import { useEffect } from 'react';

export default function EquipmentModal({ item, onClose }) {
  // Close on Escape.
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="overlay" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={item.name}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div className="modal-slot">{item.slot}</div>
          <div className="modal-name serif">{item.name}</div>
          <div className="modal-rarity">{item.rarity}</div>
        </div>
        <div className="modal-body">
          <p className="modal-effect">{item.effect}</p>
          <div className="modal-label">Where to find it</div>
          <p className="modal-where">
            <strong>{item.location}</strong> — {item.where}
          </p>
          <a
            className="modal-link"
            href={item.link}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open wiki page ↗
          </a>
        </div>
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
    </div>
  );
}
