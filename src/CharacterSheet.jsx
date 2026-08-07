import { useState, useEffect, useRef } from 'react';
import { SLOTS } from './gear/slots.js';
import EquipmentModal from './EquipmentModal.jsx';
import GearPicker from './gear/GearPicker.jsx';
import {
  abilityMod,
  withClassDisplay,
  totalLevel,
  computeAC,
  computeHP,
  normalizeProgression,
  splitFromProgression,
  ABILITY_KEYS,
  ALL_SKILLS,
  CLASSES,
  ACTS,
  activeAct,
  POINT_BUY_TOTAL,
  pointCost,
  progressionAbilityBonuses,
  gearAbilityOverrides,
  deriveScores,
  creationFromCurrent,
  abilityDetails,
  mirrorOfLossBonuses,
  maxPreparedSpells,
} from './party/derive.js';
import { grantsFor, subclassChoiceAt, autoFeatures, CLASS_DB, spellOptions, grantedSpells, learnAt, picksAt, subclassFeaturesAt, PREPARED_CASTERS } from './classes/index.js';

// Lazily pull html2canvas from a CDN the first time a screenshot is taken, so
// no build dependency is needed. Cached across calls.
let _h2cPromise = null;
function loadHtml2Canvas() {
  if (window.html2canvas) return Promise.resolve(window.html2canvas);
  if (_h2cPromise) return _h2cPromise;
  _h2cPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/html2canvas@1.4.1/dist/html2canvas.min.js';
    s.onload = () => resolve(window.html2canvas);
    s.onerror = () => {
      _h2cPromise = null;
      reject(new Error('Failed to load html2canvas'));
    };
    document.head.appendChild(s);
  });
  return _h2cPromise;
}

const TABS = [
  ['overview', 'Overview'],
  ['abilities', 'Abilities'],
  ['progression', 'Progression'],
  ['spells', 'Spells'],
  ['equipment', 'Equipment'],
];

/**
 * The single source of truth for how ANY character is displayed AND edited.
 * View mode reads `character`; edit mode (editing=true) calls onChange(patch)
 * with the changed fields, which the party store persists.
 */
export default function CharacterSheet({
  character,
  editing,
  onToggleEdit,
  onDelete,
  onExport,
  onChange,
  gear,
  gearById,
  loadouts,
  onAssign,
  mirrorData,
}) {
  const [tab, setTab] = useState('overview');
  const sheetRef = useRef(null);
  const [shot, setShot] = useState('idle');

  const copyScreenshot = async () => {
    const node = sheetRef.current;
    if (!node || shot === 'working') return;
    setShot('working');
    const iconbar = node.querySelector('.sheet-iconbar');

    // Render the sheet to a PNG blob. Kept as its own promise so we can hand it
    // straight to ClipboardItem below.
    const makeBlob = (async () => {
      const h2c = await loadHtml2Canvas();
      if (iconbar) iconbar.style.visibility = 'hidden';
      let canvas;
      try {
        canvas = await h2c(node, {
          backgroundColor: getComputedStyle(document.body).backgroundColor || '#fff',
          scale: Math.min(2, window.devicePixelRatio || 1) * 1.5,
          useCORS: true,
          logging: false,
        });
      } finally {
        if (iconbar) iconbar.style.visibility = '';
      }
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
      if (!blob) throw new Error('toBlob returned null');
      return blob;
    })();

    // Firefox (and Safari) only honour clipboard.write while the click's user
    // activation is still live, which our async render would outlast. Passing a
    // *Promise* of the blob into ClipboardItem lets us call write() right now,
    // inside the gesture, and resolve the image afterwards.
    const canClipboardImage =
      window.isSecureContext &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      typeof window.ClipboardItem === 'function';

    try {
      if (canClipboardImage) {
        try {
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': makeBlob }),
          ]);
          setShot('done');
        } catch (writeErr) {
          // Some Firefox builds reject a Promise-valued ClipboardItem; retry
          // once with the already-resolved blob before giving up.
          const blob = await makeBlob;
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': blob }),
          ]);
          setShot('done');
        }
      } else {
        // No image-clipboard support (insecure context / older browser):
        // download the PNG instead.
        const blob = await makeBlob;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = (character.name || 'character').replace(/\s+/g, '-').toLowerCase() + '.png';
        a.click();
        URL.revokeObjectURL(a.href);
        setShot('done');
      }
    } catch (err) {
      if (iconbar) iconbar.style.visibility = '';
      console.error('Screenshot failed', err);
      // Last-resort fallback: try a plain download so the user still gets the image.
      try {
        const blob = await makeBlob;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = (character.name || 'character').replace(/\s+/g, '-').toLowerCase() + '.png';
        a.click();
        URL.revokeObjectURL(a.href);
        setShot('done');
      } catch {
        setShot('error');
      }
    }
    setTimeout(() => setShot('idle'), 2000);
  };

  // Sidebar stats follow the highest act with gear equipped (3 > 2 > 1).
  const sidebarAct = activeAct(loadouts);
  const loadout = loadouts[sidebarAct];
  const [expanded, setExpanded] = useState({});

  useEffect(() => {
    setExpanded({});
  }, [character.id]);

  // Leaving edit mode from the Progression/Spells tabs is fine; nothing to reset.
  const toggle = (lvl) => setExpanded((e) => ({ ...e, [lvl]: !e[lvl] }));
  const classes = withClassDisplay(character.classSplit);
  const level = totalLevel(character.classSplit);

  // Progression is the single source of truth for classes & levels:
  // every progression edit also refreshes the sidebar class split.
  const patchProgression = (rows) => {
    const progression = normalizeProgression(rows);
    const patch = {
      progression,
      classSplit: splitFromProgression(progression, character.classSplit),
    };
    // Level-up ability increases feed the derived scores.
    if (character.creation) {
      const scores = deriveScores(character.creation, progression);
      patch.abilities = ABILITY_KEYS.map((k) => ({ k, s: scores[k] }));
    }
    onChange(patch);
  };

  return (
    <article ref={sheetRef} className={'sheet' + (editing ? ' editing' : '')}>
      <div className="sheet-iconbar">
        <button
          className={'icon-btn' + (editing ? ' active' : '')}
          onClick={onToggleEdit}
          title={editing ? 'Done editing' : 'Edit Character'}
          aria-label={editing ? 'Done editing' : 'Edit Character'}
        >
          {editing ? '✓' : '✎'}
        </button>
        <button
          className={'icon-btn' + (shot === 'done' ? ' active' : '')}
          onClick={copyScreenshot}
          disabled={shot === 'working'}
          title={
            shot === 'done'
              ? 'Copied to clipboard'
              : shot === 'error'
              ? 'Copy failed — try again'
              : 'Copy screenshot to clipboard'
          }
          aria-label="Copy screenshot of this character to clipboard"
        >
          {shot === 'working' ? '…' : shot === 'done' ? '✓' : shot === 'error' ? '⚠' : '📷'}
        </button>
        <button
          className="icon-btn"
          onClick={onExport}
          title="Export character as JSON"
          aria-label="Export character as JSON"
        >
          ⭳
        </button>
        <button
          className="icon-btn danger"
          onClick={onDelete}
          title="Delete character"
          aria-label="Delete character"
        >
          🗑
        </button>
      </div>
      <aside className="rail">
        {editing ? (
          <>
            <input
              className="edit-title serif"
              value={character.name}
              onChange={(e) => onChange({ name: e.target.value })}
              placeholder="Name"
            />
            <input
              className="edit-subtitle"
              value={character.subtitle}
              onChange={(e) => onChange({ subtitle: e.target.value })}
              placeholder="Build Name"
            />
            <AccentPicker value={character.accent} onChange={onChange} />
          </>
        ) : (
          <>
            <h1 className="serif">{character.name}</h1>
            <div className="subtitle">{character.subtitle}</div>
          </>
        )}

        <AbilityBlock character={character} loadout={loadout} gearById={gearById} />

        <DefenseBlock character={character} loadout={loadout} gearById={gearById} sidebarAct={sidebarAct} />

        <SavesCastBlock character={character} />

        <ClassBlock
          character={character}
          classes={classes}
          editing={editing}
          onChange={onChange}
        />
      </aside>

      <div className="main">
        <nav className="tabs">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              className={tab === id ? 'active' : ''}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="tab-body">
          {tab === 'overview' && (
            <Overview character={character} editing={editing} onChange={onChange} />
          )}
          {tab === 'abilities' && (
            <AbilitiesTab
              character={character}
              editing={editing}
              onChange={onChange}
              loadout={loadout}
              gearById={gearById}
              mirrorData={mirrorData}
            />
          )}
          {tab === 'progression' && (
            <Progression
              rows={character.progression}
              expanded={expanded}
              onToggle={toggle}
              editing={editing}
              onRows={patchProgression}
              classSplit={character.classSplit}
            />
          )}
          {tab === 'spells' && (
            <Spells
              character={character}
              note={character.smiteNote}
              editing={editing}
              onChange={onChange}
            />
          )}
          {tab === 'equipment' && (
            <Equipment gear={gear} gearById={gearById} loadouts={loadouts} onAssign={onAssign} editing={editing} />
          )}
        </div>
      </div>
    </article>
  );
}

/* ---------- rail blocks ---------- */

const ACCENTS = [
  '#8C3B2E', // oxblood
  '#96562B', // rust
  '#7D6427', // bronze
  '#D2B36A', // pastel gold
  '#4E6B3C', // forest
  '#2F6B5E', // pine
  '#3C6A66', // teal
  '#5B7B9A', // slate
  '#44598C', // indigo
  '#7A4470', // plum
  '#93424F', // mulberry
  '#6E675B', // stone
];

function AccentPicker({ value, onChange }) {
  return (
    <div className="accent-picker">
      <span className="accent-label">Accent</span>
      <div className="accent-swatches">
        {ACCENTS.map((c) => (
          <button
            key={c}
            className={'swatch' + (String(value).toLowerCase() === c.toLowerCase() ? ' active' : '')}
            style={{ background: c }}
            onClick={() => onChange({ accent: c })}
            title={c}
            aria-label={'Set accent color ' + c}
          />
        ))}
      </div>
    </div>
  );
}

function AbilityBlock({ character, loadout, gearById }) {
  // Read-only: scores are derived from the Abilities tab (point buy + bonuses),
  // the progression path's increases, and equipped gear overrides.
  const details = abilityDetails(character, loadout, gearById);
  return (
    <div className="ability-grid">
      {details.map((ab) => (
        <div
          className={'ability' + (ab.gear ? ' gear-set' : '')}
          key={ab.k}
          title={
            ab.k +
            ' ' +
            ab.final +
            (ab.bonus ? ' · +' + ab.bonus + ' from character creation' : '') +
            (ab.asi ? ' · +' + ab.asi + ' from level-ups' : '') +
            (ab.gear ? ' · set by equipped gear' : '') +
            (ab.mirror ? ' · +' + ab.mirror + ' from the Mirror of Loss' : '')
          }
        >
          <div className="k">{ab.k}</div>
          <div className="s">{ab.final}</div>
          <div className="m">{abilityMod(ab.final)}</div>
        </div>
      ))}
    </div>
  );
}

/* ---------- abilities tab (character-creation style) ---------- */

function AbilitiesTab({ character, editing, onChange, loadout, gearById, mirrorData }) {
  const creation = character.creation || creationFromCurrent(character);
  const asi = progressionAbilityBonuses(character.progression);
  const over = gearAbilityOverrides(loadout, gearById);
  const mirror = mirrorOfLossBonuses(character);
  const base = Object.fromEntries(
    ABILITY_KEYS.map((k) => [k, Number(creation.base?.[k] ?? 8)])
  );
  const used = ABILITY_KEYS.reduce((n, k) => n + pointCost(base[k]), 0);
  const remaining = POINT_BUY_TOTAL - used;
  // Characters saved before this planner existed have no creation block:
  // show their STORED scores as Final (matching the sidebar) until the
  // first edit here re-derives everything from point buy + bonuses.
  const hasCreation = !!character.creation;
  const stored = Object.fromEntries(
    (character.abilities || []).map((a) => [a.k, Number(a.s)])
  );

  const commit = (next) => {
    const scores = deriveScores(next, character.progression);
    onChange({
      creation: next,
      abilities: ABILITY_KEYS.map((k) => ({ k, s: scores[k] })),
    });
  };

  const setBase = (k, v) => {
    const s = Math.max(8, Math.min(15, v));
    if (s > base[k] && pointCost(s) - pointCost(base[k]) > remaining) return;
    commit({ ...creation, base: { ...base, [k]: s } });
  };

  // +2 and +1 can each be assigned once, to two different abilities.
  const setBonus = (slot, k) => {
    const next = { ...creation, base };
    if (next[slot] === k) {
      next[slot] = null;
    } else {
      next[slot] = k;
      const other = slot === 'bonus2' ? 'bonus1' : 'bonus2';
      if (next[other] === k) next[other] = null;
    }
    commit(next);
  };

  const profs = character.proficiencies || [];
  const toggleSkill = (s) =>
    onChange({
      proficiencies: profs.includes(s)
        ? profs.filter((x) => x !== s)
        : [...profs, s],
    });

  const mol = character.mirrorOfLoss || { charisma: false, ability: null };
  const setMol = (next) => onChange({ mirrorOfLoss: next });
  const molAbilityName = mirrorData?.abilityBonus?.options?.find(
    (o) => o.ability === mol.ability
  )?.name;

  return (
    <div>
      <div className="abil-toolbar">
        <div>
          <div className="section-title serif" style={{ marginBottom: 2 }}>
            Ability Points
          </div>
          <div className="abil-note">
            {editing
              ? 'Point buy (8–15) plus the +2 / +1 from character creation — each assignable once.'
              : 'Use ✎ to edit the distribution. Level-up increases come from the Progression tab.'}
            {!hasCreation && editing && (
              <>
                {' '}
                This build predates the planner — the first change here re-derives
                all scores from the point buy below.
              </>
            )}
          </div>
        </div>
        {editing && (
          <div className={'abil-points' + (remaining === 0 ? ' spent' : '')}>
            <span className="serif">{remaining}</span> points left
          </div>
        )}
      </div>

      <div className="abil-table">
        <div className="abil-row head">
          <span>Ability</span>
          <span>Base</span>
          <span>Bonus</span>
          <span>Level-ups</span>
          <span>Final</span>
        </div>
        {ABILITY_KEYS.map((k) => {
          const bonus = (creation.bonus2 === k ? 2 : 0) + (creation.bonus1 === k ? 1 : 0);
          const score = hasCreation
            ? Math.min(20, base[k] + bonus + asi[k])
            : stored[k] ?? 10;
          const preMirror = over[k] != null ? over[k] : score;
          const final = mirror[k] ? Math.min(24, preMirror + mirror[k]) : preMirror;
          return (
            <div className="abil-row" key={k}>
              <span className="abil-name">{k}</span>
              <span className="abil-base">
                {editing ? (
                  <span className="ability-stepper">
                    <button onClick={() => setBase(k, base[k] - 1)} aria-label={'Lower ' + k}>
                      −
                    </button>
                    <span className="base-s">{base[k]}</span>
                    <button onClick={() => setBase(k, base[k] + 1)} aria-label={'Raise ' + k}>
                      +
                    </button>
                  </span>
                ) : (
                  base[k]
                )}
              </span>
              <span className="abil-bonus">
                {editing ? (
                  <>
                    <button
                      className={'bonus-btn' + (creation.bonus2 === k ? ' on' : '')}
                      onClick={() => setBonus('bonus2', k)}
                      title="Assign the +2 bonus"
                    >
                      +2
                    </button>
                    <button
                      className={'bonus-btn' + (creation.bonus1 === k ? ' on' : '')}
                      onClick={() => setBonus('bonus1', k)}
                      title="Assign the +1 bonus"
                    >
                      +1
                    </button>
                  </>
                ) : bonus > 0 ? (
                  <span className="bonus-pill">+{bonus}</span>
                ) : (
                  <span className="faint">—</span>
                )}
              </span>
              <span className="abil-asi">
                {asi[k] > 0 ? '+' + asi[k] : <span className="faint">—</span>}
              </span>
              <span className="abil-final">
                <b className="serif">{final}</b>
                <span className="abil-mod">{abilityMod(final)}</span>
                {over[k] != null && (
                  <span
                    className="abil-gear"
                    title={'Set to ' + over[k] + ' by equipped gear'}
                  >
                    ⚙
                  </span>
                )}
                {mirror[k] > 0 && (
                  <span
                    className="abil-gear"
                    title={'+' + mirror[k] + ' from the Mirror of Loss'}
                  >
                    ✦
                  </span>
                )}
              </span>
            </div>
          );
        })}
      </div>

      <div className="section-title serif" style={{ marginTop: 28 }}>
        Skill Proficiencies
      </div>
      <div className="abil-note" style={{ marginBottom: 10 }}>
        {editing
          ? 'Toggle the skills this build is proficient in.'
          : profs.length + ' selected'}
      </div>
      <div className="skill-grid">
        {ALL_SKILLS.map((s) => (
          <button
            key={s}
            className={
              'skill-toggle' + (profs.includes(s) ? ' on' : '') + (editing ? '' : ' static')
            }
            onClick={() => editing && toggleSkill(s)}
            aria-pressed={profs.includes(s)}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="section-title serif" style={{ marginTop: 28 }}>
        Mirror of Loss
      </div>
      <div className="abil-note" style={{ marginBottom: 10 }}>
        {mirrorData?.location}
        {mirrorData?.link && (
          <>
            {' '}
            <a href={mirrorData.link} target="_blank" rel="noreferrer">wiki ↗</a>
          </>
        )}
      </div>

      <div className="mirror-charisma">
        <button
          className={
            'skill-toggle' + (mol.charisma ? ' on' : '') + (editing ? '' : ' static')
          }
          onClick={() => editing && setMol({ ...mol, charisma: !mol.charisma })}
          aria-pressed={mol.charisma}
        >
          {mirrorData?.charisma?.label || "Patriar's Memory"} (+{mirrorData?.charisma?.amount ?? 1} CHA)
        </button>
      </div>

      <div className="skill-grid" style={{ marginTop: 10 }}>
        {ABILITY_KEYS.map((k) => (
          <button
            key={k}
            className={
              'skill-toggle' + (mol.ability === k ? ' on' : '') + (editing ? '' : ' static')
            }
            onClick={() => editing && setMol({ ...mol, ability: mol.ability === k ? null : k })}
            aria-pressed={mol.ability === k}
            title={mirrorData?.abilityBonus?.options?.find((o) => o.ability === k)?.name}
          >
            +2 {k}
          </button>
        ))}
      </div>

      {(mol.charisma || mol.ability) && (
        <div className="mirror-howto">
          <div className="mirror-howto-title">
            How to get {mol.charisma && mol.ability ? 'these bonuses' : 'this bonus'}
          </div>
          {mol.charisma && (
            <p>
              <b>{mirrorData?.charisma?.label || "Patriar's Memory"}:</b>{' '}
              {mirrorData?.charisma?.description}
            </p>
          )}
          {mol.ability && (
            <p>
              <b>
                {molAbilityName ? molAbilityName + ' ' : ''}(+2 {mol.ability}):
              </b>{' '}
              {mirrorData?.abilityBonus?.description}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- derived combat stats ---------- */

function DefenseBlock({ character, loadout, gearById, sidebarAct }) {
  const ac = computeAC(character, loadout, gearById);
  const hp = computeHP(character, loadout, gearById);
  const level = totalLevel(character.classSplit);
  return (
    <div
      className="derived-stats"
      title={`Calculated from Act ${sidebarAct} equipment & abilities at Lv ${level}`}
    >
      <div className="dstat">
        <div className="dstat-v serif">{ac}</div>
        <div className="dstat-k">Armour Class</div>
      </div>
      <div className="dstat">
        <div className="dstat-v serif">{hp}</div>
        <div className="dstat-k">Hit Points</div>
      </div>
      <div className="dstat-note">Calculated · Lv {level}</div>
    </div>
  );
}

function shortProf(p) {
  // Armour only: "Light armour" → "Light", "Shields" → "Shield". Preserves
  // qualifiers like "(non-metal)".
  return p
    .replace(/\s*\barmour\b/i, '')
    .replace(/^Shields\b/i, 'Shield')
    .trim();
}

// "Simple weapons" / "Martial weapons" are umbrella proficiencies; expand them
// into the actual BG3 weapon categories so the sheet lists what you can wield.
const SIMPLE_WEAPONS = [
  'Clubs', 'Daggers', 'Greatclubs', 'Handaxes', 'Javelins', 'Light Hammers',
  'Maces', 'Quarterstaves', 'Sickles', 'Spears', 'Light Crossbows', 'Darts', 'Slings',
];
const MARTIAL_WEAPONS = [
  'Battleaxes', 'Flails', 'Glaives', 'Greataxes', 'Greatswords', 'Halberds',
  'Longswords', 'Mauls', 'Morningstars', 'Pikes', 'Rapiers', 'Scimitars',
  'Shortswords', 'Tridents', 'War Picks', 'Warhammers', 'Hand Crossbows',
  'Heavy Crossbows', 'Longbows', 'Shortbows',
];
function expandWeapons(list) {
  const out = [];
  (list || []).forEach((w) => {
    if (/^simple weapons$/i.test(w)) out.push(...SIMPLE_WEAPONS);
    else if (/^martial weapons$/i.test(w)) out.push(...MARTIAL_WEAPONS);
    else out.push(w);
  });
  return out;
}

function ProficiencyBlock({ character }) {
  // Derived from the level progression: union armour + weapon proficiencies
  // across every class in the build (BG3 multiclass rules).
  const split = character.classSplit || [];
  if (!split.length) return null;
  const armour = [];
  const weapons = [];
  const pushUniq = (arr, vals) => (vals || []).forEach((v) => {
    if (!arr.some((x) => x.toLowerCase() === v.toLowerCase())) arr.push(v);
  });
  split.forEach((c) => {
    pushUniq(armour, CLASS_DB[c.cls]?.armourProficiencies);
    pushUniq(weapons, expandWeapons(CLASS_DB[c.cls]?.weaponProficiencies));
  });
  // Bucket weapons into Simple / Martial / Ranged for display.
  const RANGED = new Set(
    ['Light Crossbows', 'Darts', 'Slings', 'Hand Crossbows', 'Heavy Crossbows', 'Longbows', 'Shortbows']
      .map((w) => w.toLowerCase())
  );
  const simpleSet = new Set(SIMPLE_WEAPONS.map((w) => w.toLowerCase()));
  const simple = [];
  const martial = [];
  const ranged = [];
  weapons.forEach((w) => {
    if (RANGED.has(w.toLowerCase())) ranged.push(w);
    else if (simpleSet.has(w.toLowerCase())) simple.push(w);
    else martial.push(w);
  });
  const row = (k, items) => (
    <div style={{ display: 'flex', gap: 16, alignItems: 'baseline', padding: '6px 0' }}>
      <span style={{ flex: '0 0 84px', fontSize: 12, letterSpacing: '0.06em', textTransform: 'uppercase', fontWeight: 600 }}>{k}</span>
      {items.length ? (
        <div className="chips" style={{ flex: 1 }}>
          {items.map((it) => <span className="chip" key={it}>{it}</span>)}
        </div>
      ) : (
        <span className="faint" style={{ flex: 1 }}>—</span>
      )}
    </div>
  );
  return (
    <>
      <div className="section-title serif" style={{ marginTop: 24 }}>Proficiencies</div>
      <div>
        {row('Armour', armour.map(shortProf))}
        {row('Simple', simple)}
        {row('Martial', martial)}
        {row('Ranged', ranged)}
      </div>
    </>
  );
}

function SavesCastBlock({ character }) {
  // Derived, not editable: BG3 multiclass rules — saving throw proficiencies
  // come from the FIRST class taken. Spellcasting is listed per class: the
  // class's own ability, or the subclass's (Eldritch Knight, Arcane Trickster…).
  const prog = character.progression || [];
  const split = character.classSplit || [];
  const firstCls = prog[0]?.cls || split[0]?.cls;
  if (!firstCls) return null;

  const saves = CLASS_DB[firstCls]?.savingThrows || [];
  const casters = split
    .map((c) => {
      const db = CLASS_DB[c.cls];
      const cast =
        (db?.subclassSpellcasting && db.subclassSpellcasting[c.sub || '']) ||
        db?.spellcasting ||
        null;
      return cast ? { cls: c.cls, cast } : null;
    })
    .filter(Boolean);

  return (
    <div className="rail-block">
      <div className="fact">
        <span className="k">Saves</span>
        <span className="v" title={'Saving throw proficiencies from first class: ' + firstCls}>
          {saves.length ? saves.join(' & ') : '—'}
        </span>
      </div>
      {casters.length === 0 && (
        <div className="fact">
          <span className="k">Spellcasting</span>
          <span className="v">None</span>
        </div>
      )}
      {casters.map((c, i) => (
        <div className="fact" key={c.cls}>
          <span className="k">{i === 0 ? 'Spellcasting' : ''}</span>
          <span className="v" title={'Spellcasting ability for ' + c.cls}>
            {c.cls}: {c.cast}
          </span>
        </div>
      ))}
    </div>
  );
}

function ClassBlock({ character, classes }) {
  // Fully derived from the progression path — classes, levels AND subclass.
  return (
    <div className="rail-block">
      {classes.map((c) => (
        <div className="split" key={c.cls}>
          <div className="split-head">
            <span className="cls">{c.cls}</span>
            <span className="lvl">{c.lvLabel}</span>
          </div>
          {c.sub && <div className="split-sub">{c.sub}</div>}
          <div className="bar">
            <span style={{ width: c.pct }} />
          </div>
        </div>
      ))}
      {classes.length === 0 && (
        <div className="faint" style={{ fontSize: 12 }}>
          No levels yet — add them in the Progression tab.
        </div>
      )}
    </div>
  );
}

/* ---------- tabs ---------- */

function Overview({ character, editing, onChange }) {
  return (
    <div>
      <div className="section-title serif">Role</div>
      {editing ? (
        <textarea
          className="edit-role"
          value={character.role}
          placeholder="Describe this build's role in the party…"
          onChange={(e) => onChange({ role: e.target.value })}
        />
      ) : (
        <p className="role-text">{character.role || <span className="faint">No role described.</span>}</p>
      )}

      <ProficiencyBlock character={character} />

      {(editing || (character.features && character.features.length > 0)) && (
        <FeatureBlock character={character} editing={editing} onChange={onChange} />
      )}
    </div>
  );
}

function FeatureBlock({ character, editing, onChange }) {
  const features = character.features || [];
  const setFeat = (i, patch) =>
    onChange({ features: features.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const addFeat = () =>
    onChange({ features: [...features, { name: 'New feature', desc: '' }] });
  const removeFeat = (i) =>
    onChange({ features: features.filter((_, j) => j !== i) });

  return (
    <>
      <div className="section-title serif" style={{ marginTop: 24 }}>
        Signature Features
      </div>
      <div className="feature-grid">
        {features.map((ft, i) =>
          editing ? (
            <div className="feature editing" key={i}>
              <div className="feature-edit-head">
                <input
                  className="feature-name-input"
                  value={ft.name}
                  onChange={(e) => setFeat(i, { name: e.target.value })}
                />
                <button className="mini-x" onClick={() => removeFeat(i)} aria-label="Remove feature">
                  ×
                </button>
              </div>
              <textarea
                className="feature-desc-input"
                value={ft.desc}
                placeholder="What it does…"
                onChange={(e) => setFeat(i, { desc: e.target.value })}
              />
            </div>
          ) : (
            <div className="feature" key={i}>
              <div className="name">{ft.name}</div>
              <div className="desc">{ft.desc}</div>
            </div>
          )
        )}
      </div>
      {editing && (
        <button className="add-row" onClick={addFeat}>
          + Add feature
        </button>
      )}
    </>
  );
}

// Popup for assigning an Ability Improvement: +2 to one ability or +1 to two.
function AsiPopup({ initial, onConfirm, onCancel }) {
  const [picks, setPicks] = useState(initial || {});
  const total = Object.values(picks).reduce((a, b) => a + b, 0);
  const toggle = (k) => {
    const next = { ...picks };
    if (next[k]) {
      delete next[k];
      // a lone remaining ability goes back to +2
      const rest = Object.keys(next);
      if (rest.length === 1) next[rest[0]] = 2;
    } else {
      const others = Object.keys(next);
      if (others.length >= 2) return; // already two abilities picked
      next[k] = 2;
      // two abilities selected → split into +1 / +1
      if (others.length === 1) Object.keys(next).forEach((a) => (next[a] = 1));
    }
    setPicks(next);
  };
  const setSolo2 = (k) => setPicks({ [k]: 2 });
  const valid = total === 2;
  const overlay = {
    position: 'fixed', inset: 0, background: 'rgba(20,14,8,0.55)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60,
  };
  const card = {
    background: 'var(--paper, #f6efe2)', color: 'inherit', borderRadius: 10,
    padding: '18px 20px', width: 380, maxWidth: '92vw',
    boxShadow: '0 18px 50px rgba(0,0,0,0.35)', border: '1px solid rgba(0,0,0,0.15)',
  };
  return (
    <div style={overlay} onClick={onCancel}>
      <div style={card} onClick={(e) => e.stopPropagation()}>
        <div className="serif" style={{ fontSize: 18, marginBottom: 4 }}>Ability Improvement</div>
        <div className="equip-hint" style={{ margin: '0 0 12px' }}>
          Assign +2 to one ability, or +1 to each of two abilities. Click once
          for +2, pick a second ability to split into +1 / +1.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          {ABILITY_KEYS.map((k) => {
            const v = picks[k];
            return (
              <button
                key={k}
                onClick={() => toggle(k)}
                onDoubleClick={() => setSolo2(k)}
                style={{
                  padding: '10px 0', borderRadius: 8, cursor: 'pointer',
                  border: v ? '2px solid var(--accent, #8C3B2E)' : '1px solid rgba(0,0,0,0.25)',
                  background: v ? 'rgba(140,59,46,0.12)' : 'transparent',
                  font: 'inherit', fontWeight: 600,
                }}
              >
                {k}
                <div style={{ fontSize: 12, fontWeight: 400, opacity: 0.75, marginTop: 2 }}>
                  {v ? '+' + v : '\u00a0'}
                </div>
              </button>
            );
          })}
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
          <button className="add-row" style={{ margin: 0 }} onClick={onCancel}>Cancel</button>
          <button
            className="add-row"
            style={{ margin: 0, opacity: valid ? 1 : 0.45, cursor: valid ? 'pointer' : 'not-allowed' }}
            disabled={!valid}
            onClick={() =>
              onConfirm(
                'Ability Improvement: ' +
                  Object.entries(picks)
                    .map(([k, v]) => k + ' +' + v)
                    .join(', ')
              )
            }
          >
            Confirm
          </button>
        </div>
      </div>
    </div>
  );
}

const isAsiChoice = (g) => g.startsWith('Ability Improvement');

// Parse "Ability Improvement: STR +2" back into { STR: 2 } for re-editing.
function parseAsi(label) {
  const out = {};
  const re = /\b(STR|DEX|CON|INT|WIS|CHA)\s*\+\s*(\d)/g;
  let m;
  while ((m = re.exec(label)) !== null) out[m[1]] = Number(m[2]);
  return out;
}

function Progression({ rows, expanded, onToggle, editing, onRows, classSplit }) {
  const list = rows || [];
  // { row, replaceIndex? } while the ASI assignment popup is open.
  const [asiFor, setAsiFor] = useState(null);
  // Draft text per row index for the custom-option input.
  const [customText, setCustomText] = useState({});

  if (editing) {
    const setRow = (i, patch) =>
      onRows(list.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    const removeRow = (i) => onRows(list.filter((_, j) => j !== i));

    // Class level this row would have if its class were `cls`.
    const clvlAt = (i, cls) => {
      let n = 1;
      for (let j = 0; j < i; j++) if (list[j].cls === cls) n++;
      return n;
    };

    // Changing the class resets the row — fixed features are derived, so
    // choices start empty and the header defaults to the first fixed feature.
    const applyClass = (i, cls) => {
      const feats = autoFeatures(cls, clvlAt(i, cls));
      setRow(i, { cls, sub: '', choices: [], spells: [], picks: {}, title: feats[0] || '' });
    };

    const addRow = () => {
      const cls = list.length ? list[list.length - 1].cls : 'Fighter';
      const feats = autoFeatures(cls, clvlAt(list.length, cls));
      onRows([
        ...list,
        {
          lvl: list.length + 1,
          cls,
          clvl: 1, // recomputed by normalizeProgression
          title: feats[0] || '',
          choices: [],
        },
      ]);
    };

    return (
      <div className="prog-edit">
        <p className="equip-hint" style={{ marginTop: 0 }}>
          Pick a class for each level — granted features fill in automatically,
          and the highlighted header is the subclass (when chosen) or the feature you select.
        </p>
        {list.map((r, i) => {
          const subclasses = subclassChoiceAt(r.cls, r.clvl);
          const choices = r.choices || [];
          // Exclusive picks: only ONE Fighting Style per level, and only one
          // feat/ASI per FEAT slot in the level's raw grant list.
          const rawGrants = (CLASS_DB[r.cls]?.levels?.[String(r.clvl)]) || [];
          const featSlots = rawGrants.filter((g) => g === 'FEAT').length;
          const styleSlots = rawGrants.filter((g) => g === 'Fighting Style').length;
          const isFeatPick = (g) => g.startsWith('Feat: ') || g.startsWith('Ability');
          const isStylePick = (g) => g.startsWith('Fighting Style: ');
          // Resolve the stored subclass to a DB option, tolerating older
          // spellings ("Circle of Stars" → "Circle of the Stars").
          const storedSub =
            r.sub || (classSplit || []).find((c) => c.cls === r.cls)?.sub || '';
          const subValue = subclasses
            ? subclasses.find((s) => {
                const a = s.toLowerCase().replace(/\bthe\b/g, '').replace(/[^a-z]/g, '');
                const b = storedSub.toLowerCase().replace(/\bthe\b/g, '').replace(/[^a-z]/g, '');
                return b && (a.includes(b) || b.includes(a));
              }) || ''
            : '';
          // Fixed benefits at this level — class features (Second Wind, Action
          // Surge…) plus subclass features. Derived, shown non-removable.
          const fixedFeats = [
            ...autoFeatures(r.cls, r.clvl),
            ...subclassFeaturesAt(r.cls, r.clvl, subValue || storedSub),
          ];
          // Stored choices minus anything that duplicates a fixed feature or a
          // legacy "Subclass feature" placeholder — those are the VARIABLE picks.
          const varChoices = choices.filter(
            (ch) => !fixedFeats.includes(ch) && !/^subclass feature/i.test(ch)
          );
          // Free-text options the user typed in, tracked separately from
          // derived/granted choices so they can render under their own heading.
          const customOpts = r.custom || [];
          const addCustom = () => {
            const v = (customText[i] || '').trim();
            if (!v || customOpts.includes(v)) return;
            setRow(i, { custom: [...customOpts, v] });
            setCustomText((s) => ({ ...s, [i]: '' }));
          };
          const removeCustom = (v) =>
            setRow(i, {
              custom: customOpts.filter((c) => c !== v),
              title: r.title === v ? fixedFeats[0] || varChoices[0] || '' : r.title,
            });
          // Header options: fixed features + current variable choices + custom
          // entries, plus a legacy title not in any of those (placeholders excluded).
          const headerBase = [...fixedFeats, ...varChoices, ...customOpts];
          const headerOptions =
            r.title && !headerBase.includes(r.title) && !/^subclass feature/i.test(r.title)
              ? [r.title, ...headerBase]
              : headerBase;
          // Spell learning for this row: options from the class list at this
          // class level, minus spells already picked in other rows of the class.
          const spellOpts = spellOptions(r.cls, r.clvl, subValue || storedSub);
          const pickedForClass = list
            .filter((x) => x.cls === r.cls)
            .flatMap((x) => x.spells || []);
          // Cantrips are global: one learned anywhere (any class) never shows
          // up as an option again.
          const pickedAnywhere = list.flatMap((x) => x.spells || []);
          const rowSpells = r.spells || [];
          // What this level lets you learn (counts from the class database).
          const learn = learnAt(r.cls, r.clvl, subValue || storedSub);
          // Named choice groups this level requires (Metamagic, Arcane Shots…).
          const rowPicks = r.picks || {};
          const pickGroups = picksAt(r.cls, r.clvl, subValue || storedSub);
          const featsPicked = varChoices.filter(isFeatPick).length;
          const stylesPicked = varChoices.filter(isStylePick).length;
          // A style already chosen at ANOTHER level of this class also blocks
          // re-picking it here (you never learn the same style twice).
          const stylesForClass = list
            .filter((x) => x.cls === r.cls)
            .flatMap((x) => (x.choices || []).filter(isStylePick));
          const grants = grantsFor(r.cls, r.clvl).filter((g) => {
            if (varChoices.includes(g)) return false;
            if (isStylePick(g))
              return stylesPicked < styleSlots && !stylesForClass.includes(g);
            if (isFeatPick(g)) return featsPicked < featSlots;
            return true;
          });
          // Options already taken in the same group at ANY level of this class
          // (you never learn the same manoeuvre/metamagic/aspect twice).
          const takenInGroup = (name) =>
            list
              .filter((x) => x.cls === r.cls)
              .flatMap((x) => (x.picks && x.picks[name]) || []);
          const cantripPool = (learn && learn.cantripOptions) || (spellOpts ? spellOpts.cantrips : []);
          const rowCantrips = rowSpells.filter((s) => cantripPool.includes(s));
          const rowLeveled = rowSpells.filter((s) => !cantripPool.includes(s));
          const removeSpell = (sp) => setRow(i, { spells: rowSpells.filter((s) => s !== sp) });
          const spellChip = (sp) => (
            <span className="chip removable" key={sp}>
              {sp}
              <button className="chip-x" onClick={() => removeSpell(sp)} aria-label={'Remove ' + sp}>
                ×
              </button>
            </span>
          );
          const learnLabel = {
            fontSize: 11,
            textTransform: 'uppercase',
            letterSpacing: '0.08em',
            opacity: 0.7,
            margin: '8px 0 2px',
          };
          return (
            <div className="prog-edit-row" key={i}>
              <div className="prog-edit-head">
                <span className="prog-lvl serif">{r.lvl}</span>
                <select value={r.cls} onChange={(e) => applyClass(i, e.target.value)}>
                  {CLASSES.map((cl) => (
                    <option key={cl} value={cl}>{cl}</option>
                  ))}
                </select>
                <span className="prog-clvl">{r.cls} {r.clvl}</span>
                {subclasses ? (
                  <select
                    className="prog-smart-select"
                    value={subValue}
                    onChange={(e) => setRow(i, { sub: e.target.value, title: e.target.value })}
                    title="Subclass — always the header for this level"
                  >
                    <option value="" disabled>Choose subclass…</option>
                    {subclasses.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                ) : (
                  <select
                    className="prog-smart-select"
                    value={r.title || ''}
                    onChange={(e) => setRow(i, { title: e.target.value })}
                    title="Which feature headlines this level"
                  >
                    <option value="" disabled>
                      {headerOptions.length ? 'Choose header feature…' : 'No features yet'}
                    </option>
                    {headerOptions.map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                )}
                <button className="mini-x" onClick={() => removeRow(i)} aria-label="Remove level">
                  ×
                </button>
              </div>
              {(varChoices.length > 0 || fixedFeats.length > 0) && (
                <div className="chips">
                  {fixedFeats.map((ft) => (
                    <span
                      className="chip"
                      key={'fix-' + ft}
                      title={'Granted automatically at ' + r.cls + ' ' + r.clvl}
                    >
                      {ft}
                    </span>
                  ))}
                  {varChoices.map((ch) => (
                    <span
                      className="chip removable"
                      key={ch}
                      style={isAsiChoice(ch) ? { cursor: 'pointer' } : undefined}
                      title={isAsiChoice(ch) ? 'Click to reassign the ability points' : undefined}
                      onClick={
                        isAsiChoice(ch)
                          ? () => setAsiFor({ row: i, replaceIndex: choices.indexOf(ch) })
                          : undefined
                      }
                    >
                      {ch}
                      <button
                        className="chip-x"
                        onClick={(e) => {
                          e.stopPropagation();
                          const next = choices.filter((c) => c !== ch);
                          setRow(i, {
                            choices: next,
                            // header falls back to a fixed feature if its
                            // variable choice is removed
                            title:
                              !subclasses && r.title === ch
                                ? fixedFeats[0] || next[0] || ''
                                : r.title,
                          });
                        }}
                        aria-label={'Remove ' + ch}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {grants.length > 0 && (
                <select
                  className="prog-grant-select"
                  value=""
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!v) return;
                    if (isAsiChoice(v)) {
                      // Ask which abilities get the points before adding.
                      setAsiFor({ row: i });
                      return;
                    }
                    setRow(i, {
                      choices: [...choices, v],
                      title: r.title || (subclasses ? r.title : v),
                    });
                  }}
                >
                  <option value="" disabled>+ Add feat or fighting style…</option>
                  {grants.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              )}
              {learn && learn.note && (
                <div className="equip-hint" style={{ margin: '6px 0 0' }}>{learn.note}</div>
              )}
              {((learn && learn.cantrips > 0) || rowCantrips.length > 0) && (
                <div>
                  <div style={learnLabel}>
                    Cantrips
                    {learn && learn.cantrips > 0 && (
                      <> · {rowCantrips.length} of {learn.cantrips} chosen</>
                    )}
                  </div>
                  {rowCantrips.length > 0 && <div className="chips">{rowCantrips.map(spellChip)}</div>}
                  {cantripPool.length > 0 &&
                    (!learn || !learn.cantrips || rowCantrips.length < learn.cantrips) && (
                      <select
                        className="prog-grant-select"
                        value=""
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v) setRow(i, { spells: [...rowSpells, v] });
                        }}
                      >
                        <option value="" disabled>+ Choose a cantrip…</option>
                        {cantripPool
                          .filter((s) => !pickedAnywhere.includes(s))
                          .map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                      </select>
                    )}
                </div>
              )}
              {((learn && learn.spells > 0) || rowLeveled.length > 0) && (
                <div>
                  <div style={learnLabel}>
                    Spells
                    {learn && learn.spells > 0 && (
                      <> · {rowLeveled.length} of {learn.spells} chosen</>
                    )}
                  </div>
                  {rowLeveled.length > 0 && <div className="chips">{rowLeveled.map(spellChip)}</div>}
                  {spellOpts &&
                    spellOpts.groups.length > 0 &&
                    (!learn || !learn.spells || rowLeveled.length < learn.spells) && (
                      <select
                        className="prog-grant-select"
                        value=""
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v) setRow(i, { spells: [...rowSpells, v] });
                        }}
                      >
                        <option value="" disabled>+ Choose a spell…</option>
                        {spellOpts.groups.map((g) => (
                          <optgroup label={g.label} key={g.label}>
                            {g.spells
                              .filter((s) => !pickedForClass.includes(s))
                              .map((s) => (
                                <option key={s} value={s}>{s}</option>
                              ))}
                          </optgroup>
                        ))}
                      </select>
                    )}
                </div>
              )}
              {pickGroups.map((g) => {
                const chosen = rowPicks[g.name] || [];
                const taken = takenInGroup(g.name);
                const remaining = g.options.filter((o) => !taken.includes(o));
                return (
                  <div key={g.name}>
                    <div style={learnLabel}>
                      {g.name} · {chosen.length} of {g.count} chosen
                    </div>
                    {chosen.length > 0 && (
                      <div className="chips">
                        {chosen.map((o) => (
                          <span className="chip removable" key={o}>
                            {o}
                            <button
                              className="chip-x"
                              onClick={() =>
                                setRow(i, {
                                  picks: { ...rowPicks, [g.name]: chosen.filter((x) => x !== o) },
                                })
                              }
                              aria-label={'Remove ' + o}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    {chosen.length < g.count && remaining.length > 0 && (
                      <select
                        className="prog-grant-select"
                        value=""
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v)
                            setRow(i, {
                              picks: { ...rowPicks, [g.name]: [...chosen, v] },
                            });
                        }}
                      >
                        <option value="" disabled>+ Choose {g.name.toLowerCase()}…</option>
                        {remaining.map((o) => (
                          <option key={o} value={o}>{o}</option>
                        ))}
                      </select>
                    )}
                  </div>
                );
              })}
              <div>
                <div style={learnLabel}>Custom Choices</div>
                {customOpts.length > 0 && (
                  <div className="chips">
                    {customOpts.map((c) => (
                      <span className="chip removable" key={c}>
                        {c}
                        <button
                          className="chip-x"
                          onClick={() => removeCustom(c)}
                          aria-label={'Remove ' + c}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <input
                  type="text"
                  className="prog-title-input"
                  style={{ display: 'block', width: '100%', marginTop: 4, boxSizing: 'border-box' }}
                  value={customText[i] || ''}
                  onChange={(e) => setCustomText((s) => ({ ...s, [i]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustom();
                    }
                  }}
                  placeholder="Add a custom feature or note…"
                />
                <button className="add-row" style={{ marginTop: 6 }} onClick={addCustom}>
                  Add
                </button>
              </div>
            </div>
          );
        })}
        {list.length < 12 && (
          <button className="add-row" onClick={addRow}>
            + Add level {list.length + 1}
          </button>
        )}
        {list.length >= 12 && (
          <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>
            All 12 levels planned.
          </div>
        )}
        {asiFor && (
          <AsiPopup
            initial={
              asiFor.replaceIndex != null
                ? parseAsi((list[asiFor.row].choices || [])[asiFor.replaceIndex] || '')
                : null
            }
            onCancel={() => setAsiFor(null)}
            onConfirm={(label) => {
              const row = list[asiFor.row];
              const cur = row.choices || [];
              const next =
                asiFor.replaceIndex != null
                  ? cur.map((c, j) => (j === asiFor.replaceIndex ? label : c))
                  : [...cur, label];
              const isSub = subclassChoiceAt(row.cls, row.clvl);
              setRow(asiFor.row, {
                choices: next,
                title: row.title || (isSub ? row.title : label),
              });
              setAsiFor(null);
            }}
          />
        )}
      </div>
    );
  }

  if (list.length === 0) {
    return <div className="empty-tab">No progression path recorded for this build yet.</div>;
  }
  return (
    <div className="prog-list">
      {list.map((r) => {
        const open = !!expanded[r.lvl];
        return (
          <div className="prog-row" key={r.lvl}>
            <button onClick={() => onToggle(r.lvl)} aria-expanded={open}>
              <span className="prog-lvl serif">{r.lvl}</span>
              <span className="prog-cls">
                {r.cls} {r.clvl}
              </span>
              <span className="prog-title">
                {/^subclass feature/i.test(r.title || '')
                  ? r.sub ||
                    (classSplit || []).find((c) => c.cls === r.cls)?.sub ||
                    autoFeatures(r.cls, r.clvl)[0] ||
                    r.title
                  : r.title}
              </span>
              <span className="prog-chev">{open ? '\u2212' : '+'}</span>
            </button>
            {open && (
              <div className="prog-detail">
                {(() => {
                  const sub =
                    r.sub || (classSplit || []).find((c) => c.cls === r.cls)?.sub || '';
                  const fixed = [
                    ...autoFeatures(r.cls, r.clvl),
                    ...subclassFeaturesAt(r.cls, r.clvl, sub),
                  ];
                  const varChoices = (r.choices || []).filter(
                    (ch) => !fixed.includes(ch) && !/^subclass feature/i.test(ch)
                  );
                  return (
                    <>
                      {fixed.map((ft) => (
                        <div
                          className="choice"
                          key={'fix-' + ft}
                          title={'Granted automatically at ' + r.cls + ' ' + r.clvl}
                        >
                          — {ft}
                        </div>
                      ))}
                      {varChoices.map((ch, i) => (
                        <div className="choice" key={i}>
                          — {ch}
                        </div>
                      ))}
                    </>
                  );
                })()}
                {(r.spells || []).length > 0 && (() => {
                  const sub =
                    r.sub || (classSplit || []).find((c) => c.cls === r.cls)?.sub || '';
                  const learn = learnAt(r.cls, r.clvl, sub);
                  const opts = spellOptions(r.cls, r.clvl, sub);
                  const pool = (learn && learn.cantripOptions) || (opts ? opts.cantrips : []);
                  const cans = r.spells.filter((s) => pool.includes(s));
                  const sps = r.spells.filter((s) => !pool.includes(s));
                  return (
                    <>
                      {cans.length > 0 && (
                        <div className="pick">Cantrips learned: {cans.join(', ')}</div>
                      )}
                      {sps.length > 0 && (
                        <div className="pick">Spells learned: {sps.join(', ')}</div>
                      )}
                    </>
                  );
                })()}
                {r.picks &&
                  Object.entries(r.picks)
                    .filter(([, v]) => v && v.length > 0)
                    .map(([name, v]) => (
                      <div className="pick" key={name}>
                        {name}: {v.join(', ')}
                      </div>
                    ))}
                {r.pick && <div className="pick">{r.pick}</div>}
                {(r.custom || []).length > 0 && (
                  <div className="pick">Custom Choices: {r.custom.join(', ')}</div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Spells live in `character.spellbook`:
 *   { always: [name], known: [{ name, prepared }] }
 * `always` = spells granted by progression (subclass/oath/racial) — always
 * prepared. `known` = the prepareable pool; `prepared` marks today's picks.
 * Legacy `character.spells` tier-groups migrate on first render: tiers
 * matching /always/ feed `always`, everything else becomes known+prepared.
 */
function migrateSpellbook(character) {
  if (character.spellbook) return character.spellbook;
  const always = [];
  const known = [];
  (character.spells || []).forEach((g) => {
    const isAlways = /always/i.test(g.tier || '');
    (g.items || []).forEach((sp) => {
      if (isAlways) always.push(sp);
      else known.push({ name: sp, prepared: true });
    });
  });
  return { always, known };
}

/**
 * Spells the progression path yields: subclass-granted spells (always
 * prepared) plus every spell picked on a level row — picks by prepared
 * casters land in the prepareable pool, everything else is always available.
 */
function spellsFromProgression(character) {
  const rows = character.progression || [];
  const split = character.classSplit || [];
  const subOf = {};
  const maxClvl = {};
  rows.forEach((r) => {
    maxClvl[r.cls] = Math.max(maxClvl[r.cls] || 0, r.clvl);
    if (r.sub) subOf[r.cls] = r.sub;
  });
  split.forEach((c) => {
    if (c.sub && !subOf[c.cls]) subOf[c.cls] = c.sub;
  });
  const always = [];
  const known = [];
  Object.keys(maxClvl).forEach((cls) => {
    always.push(...grantedSpells(cls, subOf[cls], maxClvl[cls]));
  });
  rows.forEach((r) => {
    const opts = spellOptions(r.cls, r.clvl, r.sub || subOf[r.cls]);
    (r.spells || []).forEach((name) => {
      const isCantrip = opts ? opts.cantrips.includes(name) : false;
      if (!isCantrip && PREPARED_CASTERS.includes(r.cls)) known.push(name);
      else always.push(name);
    });
  });
  return { always: [...new Set(always)], known: [...new Set(known)] };
}

// Class actions & passives the progression grants — the fixed subclass
// features plus the named picks (Metamagic, Manoeuvres, Channel Divinity…).
// Cantrips and leveled spells are handled separately.
function classFeaturesFromProgression(character) {
  const rows = character.progression || [];
  const split = character.classSplit || [];
  const subOf = {};
  split.forEach((c) => { if (c.sub) subOf[c.cls] = c.sub; });
  rows.forEach((r) => { if (r.sub) subOf[r.cls] = r.sub; });
  const feats = [];
  const seen = new Set();
  const add = (name) => {
    if (name && !seen.has(name)) { seen.add(name); feats.push(name); }
  };
  rows.forEach((r) => {
    subclassFeaturesAt(r.cls, r.clvl, r.sub || subOf[r.cls]).forEach(add);
    (r.choices || []).forEach((ch) => {
      // skip feats/ASI/fighting styles (those live on the progression tab)
      if (/^(feat:|ability improvement|fighting style:)/i.test(ch)) return;
      if (/^subclass feature/i.test(ch)) return;
      add(ch);
    });
    Object.values(r.picks || {}).forEach((arr) => (arr || []).forEach(add));
  });
  return feats;
}

function Spells({ character, note, editing, onChange }) {
  const book = migrateSpellbook(character);
  const derived = spellsFromProgression(character);
  const split = character.classSplit || [];

  // Every cantrip name the build can know (to split cantrips out of `always`).
  const cantripSet = new Set();
  (character.progression || []).forEach((r) => {
    const sub = r.sub || split.find((c) => c.cls === r.cls)?.sub || '';
    const learn = learnAt(r.cls, r.clvl, sub);
    const opts = spellOptions(r.cls, r.clvl, sub);
    const pool = (learn && learn.cantripOptions) || (opts ? opts.cantrips : []);
    pool.forEach((s) => cantripSet.add(s));
  });

  const manual = book.always || [];
  const autoAlways = derived.always.filter((s) => !manual.includes(s));
  const allAlways = [...autoAlways, ...manual];
  const cantrips = allAlways.filter((s) => cantripSet.has(s));
  const alwaysSpells = allAlways.filter((s) => !cantripSet.has(s));
  const classFeatures = classFeaturesFromProgression(character);

  // Prepareable pool (prepared casters only): stored known + progression picks.
  const knownManual = book.known || [];
  const knownNames = knownManual.map((s) => s.name);
  const autoKnown = derived.known
    .filter((n) => !knownNames.includes(n))
    .map((n) => ({ name: n, prepared: false, auto: true }));
  const known = [...knownManual, ...autoKnown];
  const prep = maxPreparedSpells(character);
  const isPreparedCaster = prep.total > 0;
  const preparedCount = known.filter((s) => s.prepared).length;
  const atCap = preparedCount >= prep.total;
  const patch = (next) => onChange({ spellbook: { ...book, ...next } });

  // Prepareable universe grouped by spell level. Includes every spell the
  // prepared-caster classes can prepare (class lists), plus anything already
  // in the known pool. Shown in and out of edit mode; prepared ones are solid,
  // the rest greyed.
  const spellLevelOf = {};
  if (isPreparedCaster) {
    split
      .filter((c) => PREPARED_CASTERS.includes(c.cls))
      .forEach((c) => {
        const opts = spellOptions(c.cls, c.level, c.sub);
        if (!opts) return;
        opts.groups.forEach((g) => {
          if (!g.spellLevel) return;
          g.spells.forEach((s) => {
            if (cantripSet.has(s) || allAlways.includes(s)) return;
            spellLevelOf[s] = Math.min(spellLevelOf[s] ?? 9, g.spellLevel);
          });
        });
      });
  }
  const preparedByName = Object.fromEntries(known.map((s) => [s.name, s.prepared]));
  const universe = new Set([...Object.keys(spellLevelOf), ...known.map((s) => s.name)]);
  // group name -> [{ name, prepared }]
  const byLevel = {};
  universe.forEach((name) => {
    const lvl = spellLevelOf[name] ?? 1;
    (byLevel[lvl] = byLevel[lvl] || []).push({ name, prepared: !!preparedByName[name] });
  });
  const spellLevels = Object.keys(byLevel)
    .map(Number)
    .sort((a, b) => a - b);
  Object.values(byLevel).forEach((arr) => arr.sort((a, b) => a.name.localeCompare(b.name)));

  const togglePrepared = (name) => {
    const cur = known.find((s) => s.name === name);
    const isPrepared = cur ? cur.prepared : false;
    if (!isPrepared && atCap) return; // cannot exceed the daily cap
    // Materialise into stored known (progression/available spells aren't there yet).
    const base = knownManual.some((s) => s.name === name)
      ? knownManual
      : [...knownManual, { name, prepared: false }];
    patch({ known: base.map((s) => (s.name === name ? { ...s, prepared: !isPrepared } : s)) });
  };

  const empty =
    cantrips.length === 0 && alwaysSpells.length === 0 && known.length === 0 &&
    classFeatures.length === 0 && universe.size === 0;
  if (empty && !editing) {
    return <div className="empty-tab">No spells or abilities listed for this build yet.</div>;
  }

  const sectionHead = (label, right) => (
    <div className="spell-tier serif" style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
      <span>{label}</span>
      {right != null && (
        <span className="faint" style={{ fontSize: 12, fontFamily: 'inherit' }}>{right}</span>
      )}
    </div>
  );

  const prepared = known.filter((s) => s.prepared);
  const unprepared = known.filter((s) => !s.prepared);

  return (
    <div className="spell-groups">
      {cantrips.length > 0 && (
        <div>
          {sectionHead('Cantrips', cantrips.length + ' known · always available')}
          <div className="chips">
            {cantrips.map((sp) => (
              <span className="chip" key={sp} title="Cantrip — always available, never uses a slot">
                {sp}
              </span>
            ))}
          </div>
        </div>
      )}

      {classFeatures.length > 0 && !isPreparedCaster && (
        <div>
          {sectionHead('Class Actions & Passives')}
          <div className="chips">
            {classFeatures.map((ft) => (
              <span className="chip" key={ft} title="Granted by class progression">
                {ft}
              </span>
            ))}
          </div>
        </div>
      )}

      {alwaysSpells.length > 0 && (
        <div>
          {sectionHead('Always Prepared', 'from subclass, oath or race — no slot')}
          <div className="chips">
            {alwaysSpells.map((sp) => (
              <span className="chip" key={sp} title="Always prepared — does not count toward your prepared limit">
                {sp}
              </span>
            ))}
          </div>
        </div>
      )}

      {isPreparedCaster ? (
        <div>
          {sectionHead(
            'Prepared Spells',
            preparedCount + ' / ' + prep.total + ' prepared' +
              (prep.per.length > 1
                ? ' (' + prep.per.map((p) => p.cls + ' ' + p.n).join(' + ') + ')'
                : '')
          )}
          {editing && (
            <div className="equip-hint" style={{ marginTop: 2 }}>
              Click a spell to prepare it (up to {prep.total}); click a prepared
              spell to free the slot. Greyed spells are not prepared.
            </div>
          )}
          {universe.size > 0 ? (
            spellLevels.map((lvl) => (
              <div key={lvl} style={{ marginTop: 10 }}>
                <div
                  className="faint"
                  style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4 }}
                >
                  Level {lvl}
                </div>
                <div className="chips">
                  {byLevel[lvl].map((sp) => {
                    const disabled = editing && !sp.prepared && atCap;
                    return (
                      <span
                        className="chip"
                        key={sp.name}
                        onClick={editing && !disabled ? () => togglePrepared(sp.name) : undefined}
                        style={{
                          cursor: editing ? (disabled ? 'not-allowed' : 'pointer') : 'default',
                          opacity: sp.prepared ? 1 : disabled ? 0.25 : 0.45,
                        }}
                      >
                        {sp.name}
                      </span>
                    );
                  })}
                </div>
              </div>
            ))
          ) : (
            <div className="faint" style={{ fontSize: 12 }}>
              No prepareable spells available yet — add them on the Progression tab.
            </div>
          )}
        </div>
      ) : (
        known.length > 0 && (
          <div>
            {sectionHead('Known Spells', known.length + ' known · always available')}
            <div className="chips">
              {known.map((sp) => (
                <span className="chip" key={sp.name}>{sp.name}</span>
              ))}
            </div>
          </div>
        )
      )}

      {classFeatures.length > 0 && isPreparedCaster && (
        <div>
          {sectionHead('Class Actions & Passives')}
          <div className="chips">
            {classFeatures.map((ft) => (
              <span className="chip" key={ft} title="Granted by class progression">
                {ft}
              </span>
            ))}
          </div>
        </div>
      )}

      {editing ? (
        <textarea
          className="edit-role"
          style={{ marginTop: 14 }}
          value={note || ''}
          placeholder="Casting note (e.g. how smites interact with slots)…"
          onChange={(e) => onChange({ smiteNote: e.target.value })}
        />
      ) : (
        note && <div className="note">{note}</div>
      )}
    </div>
  );
}

function Equipment({ gear, gearById, loadouts, onAssign, editing }) {
  const [detail, setDetail] = useState(null);
  const [picking, setPicking] = useState(null);
  const [act, setAct] = useState(() => activeAct(loadouts));
  const loadout = loadouts[act];

  return (
    <div>
      <div className="subtabs">
        {ACTS.map((a) => {
          const count = Object.values(loadouts[a]).filter(Boolean).length;
          return (
            <button
              key={a}
              className={'subtab' + (act === a ? ' active' : '')}
              onClick={() => setAct(a)}
            >
              Act {a}
              {count > 0 && <span className="subtab-count">{count}</span>}
            </button>
          );
        })}
      </div>

      <div className="equip-hint">
        {editing
          ? 'Edit mode — click any row to change its gear.'
          : 'Click an item for details · empty slots open the gear picker · turn on ✎ edit mode to swap gear.'}
      </div>

      {SLOTS.map((slot) => {
        const item = gearById[loadout[slot.id]];
        // Whole-row click: in edit mode (or on an empty slot) open the picker;
        // otherwise show item details.
        const openPicker = () => setPicking(slot);
        const rowClick = editing || !item ? openPicker : () => setDetail(item);
        return (
          <div
            className={'equip-row clickable' + (editing ? ' editing' : '')}
            key={slot.id}
            role="button"
            tabIndex={0}
            onClick={rowClick}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                rowClick();
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              openPicker();
            }}
          >
            <span className="equip-slot">{slot.label}</span>
            {item ? (
              <>
                <span className="equip-name-btn">{item.name}</span>
                <span className="equip-note">{item.effect}</span>
              </>
            ) : (
              <>
                <span className="equip-name-btn empty">Empty</span>
                <span className="equip-note faint">— click to equip —</span>
              </>
            )}
            {editing && <span className="equip-edit" aria-hidden="true">✎</span>}
          </div>
        );
      })}

      {detail && <EquipmentModal item={detail} onClose={() => setDetail(null)} />}
      {picking && (
        <GearPicker
          slot={picking}
          gear={gear}
          currentId={loadout[picking.id]}
          onPick={(gearId) => {
            onAssign(act, picking.id, gearId);
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  );
}
