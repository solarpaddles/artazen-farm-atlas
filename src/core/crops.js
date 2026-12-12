import { hashSeed } from './prng.js';

const CROP_ASSETS = {
  orchard: 'tree_apple',
  vegetable: 'bed_vegetable',
  pumpkin: 'patch_pumpkin',
  flower: 'bed_flowers',
  vineyard: 'trellis_vine',
  mushroom: 'bed_mushroom',
};
const patchesByParcel = new WeakMap();

export function cropPatches(parcel) {
  let patches = patchesByParcel.get(parcel);
  if (!patches) {
    const asset = CROP_ASSETS[parcel.primaryFarmId];
    patches = (parcel.objects || []).filter((obj) => asset && obj.assetId === asset);
    patchesByParcel.set(parcel, patches);
  }
  return patches;
}

// Farm hours, not animation frames. A picked patch keeps growing with the tab
// closed; a mature patch needs neither a timer nor a new database record.
function growthAt(cut, hours) {
  if (!cut || hours < cut.at || !(cut.duration > 0)) return 1;
  return Math.min(1, (hours - cut.at) / cut.duration);
}

export function cropAppearance(cuts, hours) {
  const result = {};
  for (const [id, cut] of Object.entries(cuts)) {
    const growth = growthAt(cut, hours);
    if (growth < 1) {
      result[id] = { growth: 0.22 + 0.78 * growth, fullness: Math.max(0, (growth - 0.25) / 0.75) };
    }
  }
  return result;
}

// Rotate through the ripe beds nearest the work station. The little stagger in
// regrowth is stable across devices and is affected by the weather at picking.
export function pickCrop(parcel, cuts, hours, yieldMult = 1, position = null) {
  const patches = cropPatches(parcel);
  if (!patches.length) return true; // dairy, or a farm without planted beds
  let chosen = null;
  let best = Infinity;
  for (const patch of patches) {
    const cut = cuts[patch.id];
    if (growthAt(cut, hours) < 1) continue;
    const distance = position ? Math.hypot(position[0] - patch.position[0], position[1] - patch.position[1]) : 0;
    const score = (cut?.at ?? -Infinity) + distance / 120;
    if (!chosen || score < best || (score === best && distance < chosen.distance)) {
      chosen = { id: patch.id, distance };
      best = score;
    }
  }
  if (!chosen) return false;
  const stagger = (hashSeed(`${parcel.seed}:${chosen.id}`) % 100) / 100;
  const duration = Math.min(1.25, patches.length * 0.1) * (0.75 + stagger * 0.5) / Math.max(0.5, yieldMult);
  cuts[chosen.id] = { at: hours, duration };
  return true;
}
