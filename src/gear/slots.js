// Canonical equipment slots shared by every character, in display order.
// `type` gates which catalog gear can occupy a slot (gear.type === slot.type).
export const SLOTS = [
  { id: 'mainhand', label: 'Main Hand', type: 'weapon' },
  { id: 'offhand', label: 'Off-hand', type: 'offhand' },
  { id: 'ranged', label: 'Ranged Weapon', type: 'ranged' },
  { id: 'helmet', label: 'Helmet', type: 'helmet' },
  { id: 'armour', label: 'Armour', type: 'armour' },
  { id: 'cloak', label: 'Cloak', type: 'cloak' },
  { id: 'gloves', label: 'Gloves', type: 'gloves' },
  { id: 'boots', label: 'Boots', type: 'boots' },
  { id: 'amulet', label: 'Amulet', type: 'amulet' },
  { id: 'ring1', label: 'Ring', type: 'ring' },
  { id: 'ring2', label: 'Ring', type: 'ring' },
  { id: 'instrument', label: 'Instrument', type: 'instrument' },
];

export const SLOT_BY_ID = Object.fromEntries(SLOTS.map((s) => [s.id, s]));
