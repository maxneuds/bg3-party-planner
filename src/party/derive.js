// Pure display helpers derived from raw character data.

/* ---------- per-act loadouts ---------- */
export const ACTS = [1, 2, 3];

// Highest act with any gear equipped drives the sidebar stats (3 > 2 > 1).
export function activeAct(loadouts) {
  for (const a of [3, 2, 1]) {
    if (loadouts && loadouts[a] && Object.values(loadouts[a]).some(Boolean)) return a;
  }
  return 1;
}

export function activeLoadout(loadouts) {
  return loadouts ? loadouts[activeAct(loadouts)] || {} : {};
}


export function abilityMod(score) {
  const m = Math.floor((Number(score) - 10) / 2);
  return (m >= 0 ? '+' : '') + m;
}

// Total character level across all class entries.
export function totalLevel(classSplit) {
  return classSplit.reduce((n, c) => n + (Number(c.level) || 0), 0);
}

// Add display fields (lvLabel, pct) to each class entry.
export function withClassDisplay(classSplit) {
  const total = totalLevel(classSplit) || 1;
  return classSplit.map((c) => ({
    ...c,
    lvLabel: 'Lv ' + (Number(c.level) || 0),
    pct: Math.round(((Number(c.level) || 0) / total) * 100) + '%',
  }));
}

export const ABILITY_KEYS = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];

export const ALL_SKILLS = [
  'Acrobatics', 'Animal Handling', 'Arcana', 'Athletics', 'Deception',
  'History', 'Insight', 'Intimidation', 'Investigation', 'Medicine',
  'Nature', 'Perception', 'Performance', 'Persuasion', 'Religion',
  'Sleight of Hand', 'Stealth', 'Survival',
];

export const CLASSES = [
  'Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk',
  'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard',
];

// Re-number progression rows 1..N and recompute each row's class level.
export function normalizeProgression(rows) {
  const counts = {};
  return (rows || []).map((r, i) => {
    counts[r.cls] = (counts[r.cls] || 0) + 1;
    return { ...r, lvl: i + 1, clvl: counts[r.cls] };
  });
}

// Derive the sidebar class split from the progression path.
// Subclass names come from the progression's subclass-pick rows (r.sub),
// falling back to the previous split by class name.
export function splitFromProgression(progression, prevSplit = []) {
  const subs = Object.fromEntries((prevSplit || []).map((c) => [c.cls, c.sub]));
  (progression || []).forEach((r) => {
    if (r.sub) subs[r.cls] = r.sub;
  });
  const order = [];
  const counts = {};
  (progression || []).forEach((r) => {
    if (!counts[r.cls]) {
      counts[r.cls] = 0;
      order.push(r.cls);
    }
    counts[r.cls] += 1;
  });
  return order.map((cls) => ({ cls, sub: subs[cls] || '', level: counts[cls] }));
}

/* ---------- character creation: point buy + racial bonuses ----------
 * `character.creation` = { base: {STR..CHA, 8–15}, bonus2, bonus1 }
 * Final scores are DERIVED: base + assigned +2/+1 + ability increases
 * parsed from the progression path, capped at 20; gear "Sets X to N"
 * overrides apply on top for display.
 */

export const POINT_BUY_TOTAL = 27;

// Cumulative point-buy cost from 8 up to `score` (14/15 cost 2 each).
export function pointCost(score) {
  let c = 0;
  for (let v = 9; v <= Number(score || 8); v++) c += v >= 14 ? 2 : 1;
  return c;
}

const ABIL_ALT =
  '(strength|dexterity|constitution|intelligence|wisdom|charisma|str|dex|con|int|wis|cha)';
const abilKey = (name) => name.slice(0, 3).toUpperCase();

// Parse ability increases out of the progression's free text:
// "CHA 16 → 18", "+2 CHA", "DEX +2", "+1 to Wisdom" …
export function progressionAbilityBonuses(progression) {
  const out = Object.fromEntries(ABILITY_KEYS.map((k) => [k, 0]));
  const scan = (text) => {
    if (!text) return;
    let m;
    const arrow = new RegExp(
      '\\b' + ABIL_ALT + '\\w*\\s*:?\\s*(\\d+)\\s*(?:\u2192|\u2794|->)\\s*(\\d+)',
      'gi'
    );
    while ((m = arrow.exec(text)) !== null) {
      out[abilKey(m[1])] += Math.max(0, Number(m[3]) - Number(m[2]));
    }
    const plusBefore = new RegExp('\\+\\s*(\\d)\\s*(?:to\\s+)?' + ABIL_ALT + '\\b', 'gi');
    while ((m = plusBefore.exec(text)) !== null) {
      out[abilKey(m[2])] += Number(m[1]);
    }
    const plusAfter = new RegExp('\\b' + ABIL_ALT + '\\b\\s*\\+\\s*(\\d)\\b', 'gi');
    while ((m = plusAfter.exec(text)) !== null) {
      out[abilKey(m[1])] += Number(m[2]);
    }
  };
  (progression || []).forEach((r) => {
    // The header title usually duplicates one of the choices — don't scan it
    // twice or an "Ability Improvement: STR +2" header double-counts.
    if (!(r.choices || []).includes(r.title)) scan(r.title);
    scan(r.pick);
    (r.choices || []).forEach(scan);
  });
  return out;
}

// Final scores (before gear) from a creation block + progression path.
export function deriveScores(creation, progression) {
  const asi = progressionAbilityBonuses(progression);
  const out = {};
  ABILITY_KEYS.forEach((k) => {
    const base = Number(creation?.base?.[k] ?? 8);
    const bonus = (creation?.bonus2 === k ? 2 : 0) + (creation?.bonus1 === k ? 1 : 0);
    out[k] = Math.min(20, base + bonus + asi[k]);
  });
  return out;
}

// Permanent Mirror of Loss bonuses: +1 CHA (Patriar's Memory) and/or +2 to
// one chosen ability (Prayer to Shar), capped at 24 like the in-game item.
export function mirrorOfLossBonuses(character) {
  const out = Object.fromEntries(ABILITY_KEYS.map((k) => [k, 0]));
  const m = character && character.mirrorOfLoss;
  if (!m) return out;
  if (m.charisma) out.CHA += 1;
  if (m.ability && ABILITY_KEYS.includes(m.ability)) out[m.ability] += 2;
  return out;
}

// "Sets <Ability> to N" overrides from equipped gear.
export function gearAbilityOverrides(loadout, gearById) {
  const out = {};
  if (!loadout) return out;
  const names = {
    strength: 'STR', dexterity: 'DEX', constitution: 'CON',
    intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA',
  };
  Object.values(loadout).forEach((id) => {
    const it = id ? gearById[id] : null;
    if (!it) return;
    const re = /sets (?:your )?(strength|dexterity|constitution|intelligence|wisdom|charisma) to (\d+)/gi;
    let m;
    while ((m = re.exec(it.effect || '')) !== null) {
      out[names[m[1].toLowerCase()]] = Number(m[2]);
    }
  });
  return out;
}

// Seed a creation block for characters saved before this feature existed:
// current scores minus parsed level-up increases, clamped to point-buy range.
export function creationFromCurrent(character) {
  const asi = progressionAbilityBonuses(character.progression);
  const cur = Object.fromEntries((character.abilities || []).map((a) => [a.k, Number(a.s)]));
  const base = {};
  ABILITY_KEYS.forEach((k) => {
    base[k] = Math.max(8, Math.min(15, (cur[k] ?? 8) - asi[k]));
  });
  return { base, bonus2: null, bonus1: null };
}

// Everything the sidebar needs, per ability.
export function abilityDetails(character, loadout, gearById) {
  const asi = progressionAbilityBonuses(character.progression);
  const over = gearAbilityOverrides(loadout, gearById);
  const mirror = mirrorOfLossBonuses(character);
  const cr = character.creation;
  const cur = Object.fromEntries((character.abilities || []).map((a) => [a.k, Number(a.s)]));
  const scores = cr ? deriveScores(cr, character.progression) : null;
  return ABILITY_KEYS.map((k) => {
    const score = scores ? scores[k] : cur[k] ?? 10;
    const preMirror = over[k] != null ? over[k] : score;
    const final = mirror[k] ? Math.min(24, preMirror + mirror[k]) : preMirror;
    return {
      k,
      score,
      final,
      bonus: cr ? (cr.bonus2 === k ? 2 : cr.bonus1 === k ? 1 : 0) : 0,
      asi: asi[k],
      gear: over[k] != null,
      mirror: mirror[k] || 0,
    };
  });
}

/* ---------- spell preparation ----------
 * Prepared casters choose a subset of their class list each day. The cap is
 * class level + spellcasting modifier (Cleric/Druid/Wizard), or half level +
 * CHA modifier for Paladin, summed across every prepared-caster class in the
 * build. Minimum 1 per class.
 */
export function maxPreparedSpells(character) {
  const split = character.classSplit || [];
  const scores = Object.fromEntries(
    (character.abilities || []).map((a) => [a.k, Number(a.s)])
  );
  const HALF = { Paladin: true };
  const ABILITY = { Cleric: 'WIS', Druid: 'WIS', Wizard: 'INT', Paladin: 'CHA' };
  let total = 0;
  const per = [];
  split.forEach((c) => {
    const ability = ABILITY[c.cls];
    if (!ability) return;
    const lvl = Number(c.level) || 0;
    const mod = Math.floor(((scores[ability] ?? 10) - 10) / 2);
    const base = HALF[c.cls] ? Math.floor(lvl / 2) : lvl;
    const n = Math.max(1, base + mod);
    total += n;
    per.push({ cls: c.cls, ability, n });
  });
  return { total, per };
}

/* ---------- derived combat stats (AC & HP) ----------
 * These are CALCULATED from the equipped gear + ability scores at the
 * character's total level — they are not free-text fields. The gear catalog
 * only stores prose, so we read what the effect text states explicitly
 * ("AC 21", "+1 AC", "Sets Constitution to 23") and fall back to standard
 * BG3 / 5e armour-category and hit-die rules for everything else.
 */

const HIT_DIE = {
  Barbarian: 12,
  Fighter: 10, Paladin: 10, Ranger: 10,
  Bard: 8, Cleric: 8, Druid: 8, Monk: 8, Rogue: 8, Warlock: 8,
  Sorcerer: 6, Wizard: 6,
};

const modNum = (score) => Math.floor((Number(score) - 10) / 2);

// List the actual gear items equipped in a loadout.
function equippedItems(loadout, gearById) {
  if (!loadout) return [];
  return Object.values(loadout)
    .map((id) => (id ? gearById[id] : null))
    .filter(Boolean);
}

// Ability scores after any "Sets <Ability> to N" gear overrides, plus
// permanent Mirror of Loss bonuses on top.
function effectiveAbilities(character, items) {
  const map = {};
  (character.abilities || []).forEach((a) => (map[a.k] = Number(a.s)));
  ABILITY_KEYS.forEach((k) => (map[k] ??= 10));
  const names = {
    strength: 'STR', dexterity: 'DEX', constitution: 'CON',
    intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA',
  };
  items.forEach((it) => {
    const re = /sets (?:your )?(strength|dexterity|constitution|intelligence|wisdom|charisma) to (\d+)/gi;
    let m;
    while ((m = re.exec(it.effect || '')) !== null) {
      map[names[m[1].toLowerCase()]] = Number(m[2]);
    }
  });
  const mirror = mirrorOfLossBonuses(character);
  ABILITY_KEYS.forEach((k) => {
    if (mirror[k]) map[k] = Math.min(24, map[k] + mirror[k]);
  });
  return map;
}

const armourCategory = (item) => {
  const r = (item?.rarity || '') + ' ' + (item?.effect || '');
  if (/heavy armour/i.test(r)) return 'heavy';
  if (/medium armour/i.test(r)) return 'medium';
  if (/light armour/i.test(r)) return 'light';
  return 'heavy'; // an armour-slot item with no stated class defaults to heavy
};

// Compute Armour Class from the equipped armour, shield, accessories + DEX.
export function computeAC(character, loadout, gearById) {
  const items = equippedItems(loadout, gearById);
  const ab = effectiveAbilities(character, items);
  const dex = modNum(ab.DEX);
  const classes = (character.classSplit || []).map((c) => c.cls);

  const armour = loadout ? gearById[loadout.armour] : null;
  const offhand = loadout ? gearById[loadout.offhand] : null;

  let base;
  let dexBonus;
  if (armour) {
    const cat = armourCategory(armour);
    const stated = /ac\s+(\d+)/i.exec(armour.effect || '');
    base = stated ? Number(stated[1]) : cat === 'heavy' ? 18 : cat === 'medium' ? 15 : 12;
    dexBonus = cat === 'heavy' ? 0 : cat === 'medium' ? Math.min(dex, 2) : dex;
  } else if (classes.includes('Monk')) {
    base = 10; dexBonus = dex + modNum(ab.WIS); // Unarmoured Defence (WIS)
  } else if (classes.includes('Barbarian')) {
    base = 10; dexBonus = dex + modNum(ab.CON); // Unarmoured Defence (CON)
  } else {
    base = 10; dexBonus = dex;
  }

  // Shield (only counts without a Monk/Barbarian unarmoured build using it).
  let shield = 0;
  if (offhand && /shield/i.test((offhand.rarity || '') + ' ' + (offhand.name || ''))) {
    const m = /\+(\d+)\s*ac/i.exec(offhand.effect || '');
    shield = m ? Number(m[1]) : 2;
  }

  // Flat "+N AC" bonuses from every other equipped item.
  let misc = 0;
  items.forEach((it) => {
    if (it === armour || it === offhand) return;
    const m = /\+(\d+)\s*ac/i.exec(it.effect || '');
    if (m) misc += Number(m[1]);
  });

  return base + dexBonus + shield + misc;
}

// Compute maximum Hit Points from class hit dice + CON at the build's level.
export function computeHP(character, loadout, gearById) {
  const items = equippedItems(loadout, gearById);
  const ab = effectiveAbilities(character, items);
  const con = modNum(ab.CON);
  const split = character.classSplit || [];

  let hp = 0;
  let levels = 0;
  let first = true;
  split.forEach((entry) => {
    const die = HIT_DIE[entry.cls] || 8;
    for (let i = 0; i < (Number(entry.level) || 0); i++) {
      hp += first ? die : Math.floor(die / 2) + 1; // max on level 1, average after
      first = false;
      levels += 1;
    }
  });
  hp += con * levels;
  return hp;
}
