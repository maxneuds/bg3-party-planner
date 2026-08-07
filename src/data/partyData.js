import { fetchJson } from './loadJson.js';

let originsPromise = null;
let seedCharactersPromise = null;

export function loadOrigins() {
  if (!originsPromise) {
    originsPromise = fetchJson('/data/party/origins.json');
  }
  return originsPromise;
}

export function loadSeedCharacters() {
  if (!seedCharactersPromise) {
    seedCharactersPromise = fetchJson('/data/party/characters.json');
  }
  return seedCharactersPromise;
}

let mirrorOfLossPromise = null;
export function loadMirrorOfLoss() {
  if (!mirrorOfLossPromise) {
    mirrorOfLossPromise = fetchJson('/data/mirrorOfLoss.json');
  }
  return mirrorOfLossPromise;
}
