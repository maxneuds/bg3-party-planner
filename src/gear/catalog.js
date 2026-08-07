// Aggregated equipment catalog. Source data lives in public/data/gear/, split by
// category into one JSON file per equipment page on bg3.wiki; this module
// concatenates every equippable slot into a single array.
//
// light.json is intentionally NOT merged here — light sources are part of the
// database for completeness but have no equip slot in the UI yet. Load it
// directly if/when a slot is added.
import { fetchJson } from '../data/loadJson.js';

const GEAR_FILES = ['weapon', 'shields', 'amulets', 'armour', 'cloaks', 'footwear', 'handwear', 'headwear', 'rings', 'instruments'];

let gearCache = null;
let gearPromise = null;

export async function loadGear() {
  if (gearCache) return gearCache;
  if (!gearPromise) {
    gearPromise = Promise.all(GEAR_FILES.map((name) => fetchJson(`/data/gear/${name}.json`))).then((parts) => {
      const gear = parts.flat().sort((a, b) => a.name.localeCompare(b.name));
      gearCache = gear;
      return gear;
    });
  }
  return gearPromise;
}

export default [];
