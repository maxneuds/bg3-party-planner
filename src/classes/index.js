// Class database: one JSON document per class, keyed by class name.
// Each file lists the subclasses, the level at which the subclass is chosen,
// and every feature/ability newly granted at each class level.
import { fetchJson } from '../data/loadJson.js';

const CLASS_FILES = [
  ['Barbarian', 'barbarian'],
  ['Bard', 'bard'],
  ['Cleric', 'cleric'],
  ['Druid', 'druid'],
  ['Fighter', 'fighter'],
  ['Monk', 'monk'],
  ['Paladin', 'paladin'],
  ['Ranger', 'ranger'],
  ['Rogue', 'rogue'],
  ['Sorcerer', 'sorcerer'],
  ['Warlock', 'warlock'],
  ['Wizard', 'wizard'],
];

let classDataPromise = null;

export const CLASS_DB = {};
export let FEATS = [];

export async function loadClassData() {
  if (classDataPromise) return classDataPromise;

  classDataPromise = Promise.all(
    [...CLASS_FILES.map(([, file]) => fetchJson(`/data/classes/${file}.json`)), fetchJson('/data/classes/feats.json')]
  ).then((responses) => {
    const classEntries = responses.slice(0, CLASS_FILES.length);
    const feats = responses[CLASS_FILES.length];

    CLASS_FILES.forEach(([name], index) => {
      CLASS_DB[name] = classEntries[index];
    });
    FEATS = feats;

    return { CLASS_DB, FEATS };
  });

  return classDataPromise;
}

// Variable grant options for one class level — ONLY the things the player
// chooses: the "FEAT" token expanded into the full feat list and the
// "Fighting Style" token expanded into that class's selectable styles.
// Fixed features (Second Wind, Action Surge…) come from autoFeatures and
// render as non-removable.
export function grantsFor(cls, clvl) {
  const db = CLASS_DB[cls];
  const raw = (db && db.levels && db.levels[String(clvl)]) || [];
  const out = [];
  raw.forEach((g) => {
    if (g === 'FEAT') out.push(...FEATS.map((f) => (f.startsWith('Ability') ? f : 'Feat: ' + f)));
    else if (g === 'Fighting Style' && db.fightingStyles)
      out.push(...db.fightingStyles.map((s) => 'Fighting Style: ' + s));
  });
  return out;
}

// Features auto-granted at a class level (FEAT and Fighting Style tokens
// excluded — both are picked individually from the grants dropdown).
export function autoFeatures(cls, clvl) {
  const db = CLASS_DB[cls];
  const raw = (db && db.levels && db.levels[String(clvl)]) || [];
  return raw.filter((g) => g !== 'FEAT' && !(g === 'Fighting Style' && db.fightingStyles));
}

// Does choosing this class at this class level require a subclass pick?
export function subclassChoiceAt(cls, clvl) {
  const db = CLASS_DB[cls];
  return db && db.subclassLevel === clvl ? db.subclasses : null;
}

/* ---------- spell knowledge ---------- */

// Prepared casters re-pick daily from their class list; every other caster's
// learned spells are always available (BG3 known casters + warlock).
export const PREPARED_CASTERS = ['Cleric', 'Druid', 'Wizard', 'Paladin'];

// Subclasses that borrow the Wizard list (spell levels 1-2, from subclass level 3).
const BORROWED_LISTS = {
  Fighter: { 'Eldritch Knight': { list: 'Wizard', tiers: { 3: 1, 7: 2 } } },
  Rogue: { 'Arcane Trickster': { list: 'Wizard', tiers: { 3: 1, 7: 2 } } },
};

// Classes whose `spells.subclass` lists EXPAND the picker (warlock patron
// lists) rather than granting always-prepared spells.
const OPTION_SUBCLASS = { Warlock: true };
// Classes whose `spells.subclass` entries are descriptive notes, not spells.
const NOTE_SUBCLASS = { Fighter: true, Rogue: true };

// Spells auto-granted (always prepared) by a subclass up to a class level.
export function grantedSpells(cls, sub, clvl) {
  if (!sub || NOTE_SUBCLASS[cls] || OPTION_SUBCLASS[cls]) return [];
  const g = CLASS_DB[cls]?.spells?.subclass?.[sub];
  if (!g) return [];
  const out = [];
  Object.entries(g).forEach(([lv, arr]) => {
    if (clvl >= Number(lv)) out.push(...arr);
  });
  return out;
}

// Named choice groups a level-up requires (Metamagic, Manoeuvres, Arcane
// Shots, Expertise…): [{ name, count, options }] merged from the class's
// `picks` table and the subclass's `subclassPicks` entry.
export function picksAt(cls, clvl, sub) {
  const db = CLASS_DB[cls];
  if (!db) return [];
  const out = [];
  const base = db.picks && db.picks[String(clvl)];
  if (base) out.push(...base);
  const extra = sub && db.subclassPicks && db.subclassPicks[sub] && db.subclassPicks[sub][String(clvl)];
  if (extra) out.push(...extra);
  return out;
}

// Fixed features a subclass grants at a class level (Arcane Arrows charges,
// Channel Divinity options, school savants…). Derived, never stored — they
// render as locked, non-removable entries in the progression UI.
export function subclassFeaturesAt(cls, clvl, sub) {
  const db = CLASS_DB[cls];
  const bySub = sub && db && db.subclassFeatures && db.subclassFeatures[sub];
  return (bySub && bySub[String(clvl)]) || [];
}

// What levelling up in `cls` at class level `clvl` lets you LEARN:
// { cantrips, spells, cantripOptions, note } — merged from the class's
// `learning` table and the subclass's `subclassLearning` entry. Null when
// the level offers no cantrip/spell choice.
export function learnAt(cls, clvl, sub) {
  const db = CLASS_DB[cls];
  if (!db) return null;
  const base = (db.learning && db.learning[String(clvl)]) || null;
  const extra =
    (sub && db.subclassLearning && db.subclassLearning[sub] && db.subclassLearning[sub][String(clvl)]) || null;
  if (!base && !extra) return null;
  const merged = {
    cantrips: (base?.cantrips || 0) + (extra?.cantrips || 0),
    spells: (base?.spells || 0) + (extra?.spells || 0),
    cantripOptions: extra?.cantripOptions || base?.cantripOptions || null,
    note: [base?.note, extra?.note].filter(Boolean).join(' · ') || null,
  };
  return merged.cantrips || merged.spells || merged.note ? merged : null;
}

// Everything `cls` can pick as a learned spell at class level `clvl`
// (cumulative): { cantrips: [...], groups: [{ label, spells }] }.
// Spell level (1–6) a class unlocks at a given CLASS level. Full casters gain
// a new spell tier every odd level; half casters (Paladin, Ranger) at 2/5/9/13.
const HALF_CASTERS = { Paladin: true, Ranger: true };
export function unlockSpellLevel(cls, unlockClvl) {
  const n = Number(unlockClvl);
  return HALF_CASTERS[cls] ? Math.floor((n + 3) / 4) : Math.ceil(n / 2);
}

// Returns null for non-casters (and pre-subclass EK/AT levels).
export function spellOptions(cls, clvl, sub) {
  const db = CLASS_DB[cls];
  const src = db && db.spells;
  if (!src) return null;
  const hasOwn =
    (src.cantrips || []).length > 0 || Object.keys(src.unlocks || {}).length > 0;

  if (!hasOwn) {
    // EK / AT: borrow the Wizard list once the subclass is taken.
    const borrowed = BORROWED_LISTS[cls] && BORROWED_LISTS[cls][sub];
    if (!borrowed || clvl < 3) return null;
    const wiz = CLASS_DB[borrowed.list].spells;
    let tier = 0;
    Object.entries(borrowed.tiers).forEach(([lv, t]) => {
      if (clvl >= Number(lv)) tier = Math.max(tier, t);
    });
    const groups = [];
    Object.entries(wiz.unlocks).forEach(([lv, arr]) => {
      const t = (Number(lv) + 1) / 2; // wizard unlock level 2k-1 → spell tier k
      if (t <= tier) groups.push({ label: 'Level ' + t, spellLevel: t, spells: arr });
    });
    return { cantrips: wiz.cantrips || [], groups };
  }

  const groups = [];
  Object.entries(src.unlocks).forEach(([lv, arr]) => {
    if (clvl >= Number(lv)) {
      const sl = unlockSpellLevel(cls, lv);
      groups.push({ label: 'Level ' + sl, spellLevel: sl, spells: arr });
    }
  });
  if (OPTION_SUBCLASS[cls] && sub && src.subclass && src.subclass[sub]) {
    const extra = [];
    Object.entries(src.subclass[sub]).forEach(([lv, arr]) => {
      if (clvl >= Number(lv)) extra.push(...arr);
    });
    if (extra.length) groups.push({ label: sub + ' · expanded list', spells: extra });
  }
  return { cantrips: src.cantrips || [], groups };
}
