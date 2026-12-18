import { createRng } from '../core/prng.js';
import { dist2, pointInConvexPoly, pointToPolylineDist, sampleSmoothPath } from '../core/geometry.js';
import { resolveConnection2D } from '../catalog/assets.js';
import { creekAtX, creekAtY, isPointInPond, isPointInWater } from './validate.js';

const NAMES = {
  clearing: 'Hidden Clearing',
  oak: 'Old Oak',
  morels: 'Mushroom Hollow',
  fireflies: 'Firefly Grove',
  lookout: 'Lookout',
  camp: 'Woodland Campsite',
  log: 'Fallen Log',
  bend: 'Secret Fishing Bend',
};

const distanceSq = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

// Grow a forest of paths out from the existing lanes on the *dry* portion
// of the pet grid. No bridge shortcuts, new obstacles or changes to chore costs.
function laneForest(parcel, points, edges, open) {
  const parent = new Int32Array(points.length).fill(-1);
  const queue = [];
  const laneDistance = [];
  const usable = points.map(open);
  for (let i = 0; i < points.length; i++) {
    if (!usable[i]) continue;
    let nearest = Infinity;
    for (const lane of parcel.paths) {
      let squared = Infinity;
      for (const sample of lane.samples) squared = Math.min(squared, distanceSq(points[i], sample));
      nearest = Math.min(nearest, Math.sqrt(squared) - lane.width / 2);
    }
    laneDistance[i] = nearest;
    if (nearest <= 0) {
      parent[i] = i;
      queue.push(i);
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q];
    for (const [j] of edges[i]) {
      if (!usable[j] || parent[j] !== -1) continue;
      parent[j] = i;
      queue.push(j);
    }
  }
  return { parent, laneDistance, queue };
}

// Trees that would hide an entire visit are poor backdrops. Prefer a window
// between canopies, with an existing mature oak behind the Old Oak stop.
function surroundings(pos, trees) {
  let oak;
  let cover = 0;
  for (const tree of trees) {
    const dx = tree.position[0] - pos[0], dy = tree.position[1] - pos[1];
    const r2 = dx * dx + dy * dy;
    if (r2 > 64) continue;
    const across = dx * 0.866 - dy * 0.5;
    const front = dx * 0.5 + dy * 0.866;
    if (front > 0.5 && front < 4.2 * tree.scale && Math.abs(across) < 1.6 * tree.scale) cover -= 4;
    else cover += r2 < 30 ? 1.6 : 0.8;
    if (tree.assetId === 'tree_oak' && front < -0.8 && r2 < 14 && tree.scale >= 0.95 &&
      (!oak || tree.scale > oak.scale)) oak = tree;
  }
  return { oak, cover: Math.min(12, cover) };
}

// Return the lane-to-site spine in world metres, independent of the renderer.
// The graph checks each original edge at 25cm intervals; check the rounded
// cut across bends as well, falling back to the original walk in tight gaps.
function makeTrail(i, points, parent, clear) {
  const chain = [points[i]];
  while (parent[i] !== i) {
    i = parent[i];
    chain.push(points[i]);
  }
  chain.reverse();
  // A smooth spatial offset keeps shared forks together while breaking up
  // ruler-straight runs of grid diagonals.
  const bends = chain.map(([x, y], j) => {
    if (!j || j === chain.length - 1) return chain[j];
    const p = [x + 0.38 * Math.sin(y * 0.85), y + 0.38 * Math.cos(x * 0.76)];
    return clear(p) ? p : chain[j];
  });
  const smooth = sampleSmoothPath(bends, 0.36);
  if (smooth.every(clear)) return smooth;
  const fallback = sampleSmoothPath(chain, 0.36);
  return fallback.every(clear) ? fallback : chain;
}

export function buildWoodland(parcel, { nodes, edges, dryCount, groundClear }) {
  const rng = createRng(`${parcel.seed}::woodland`);
  const { creek, pond, objects, farmSquare } = parcel;
  // The graph and its collision test predate the final parcel reflection.
  const reflect = ([x, y]) => [parcel.mirrored ? -x : x, y];
  const points = nodes.slice(0, dryCount).map(reflect);
  const open = (p) => !isPointInPond(pond, p, 1) &&
    !parcel.farmAreas.some((a) => pointInConvexPoly(p, a.outline));
  const clear = (p) => open(p) && groundClear(reflect(p), 0.85);
  const { parent, laneDistance, queue } = laneForest(parcel, points, edges, open);
  const trees = objects.filter((o) => o.assetId.startsWith('tree_'));
  const door = resolveConnection2D(objects.find((o) => o.assetId === 'cottage_timber'), 'doorway');
  const horizontal = creek.orientation === 'ew';
  const bank = ([x, y]) => {
    const row = horizontal ? creekAtX(creek, x) : creekAtY(creek, y);
    return horizontal ? y - row.y : x - row.x;
  };
  const buildings = objects.filter((o) =>
    ['cottage_timber', 'barn_timber', 'greenhouse_glass', 'greenhouse_large', 'watermill_stone', 'farmstand_timber'].includes(o.assetId)
  );
  const homeSide = Math.sign(bank(door));
  const candidates = [];
  for (const i of queue) {
    const pos = points[i];
    const [x, y] = pos;
    if (laneDistance[i] < 4.0 || distanceSq(pos, door) < 256 ||
      buildings.some((b) => distanceSq(pos, b.position) < 56) ||
      (farmSquare && dist2(pos, farmSquare.center) < farmSquare.radius + 3.5)) continue;
    // Reserve the whole pair of visitors, including diagonal offsets.
    if (!clear([x - 0.48, y - 0.48]) || !clear([x + 0.48, y + 0.48]) ||
        !clear([x + 0.48, y - 0.48]) || !clear([x - 0.48, y + 0.48])) continue;
    const { oak, cover } = surroundings(pos, trees);
    const nearHome = Math.sign(bank(pos)) === homeSide;
    const alongBank = horizontal ? x : y;
    const byBend = isPointInWater(creek, pos, 2.6) &&
      Math.abs(alongBank - parcel.bridge.position[horizontal ? 0 : 1]) > 7.5;
    const { minX, maxX, minY, maxY } = parcel.bounds;
    const edgeGap = Math.min(x - minX, maxX - x, y - minY, maxY - y);
    const fromHome = Math.sqrt(distanceSq(pos, door));
    const deepWoods = Math.min(fromHome, 36) * 0.42 + Math.max(0, 9 - edgeGap) * 0.9;
    const score = (nearHome ? 4 : 0) + deepWoods +
      Math.min(laneDistance[i], 15) * 0.5 + cover * 1.5 + rng.range(0, 2.5);
    candidates.push({ i, pos, oak, byBend, score });
  }

  const sites = [];
  const count = rng.int(4, 6);
  const ids = Object.keys(NAMES).map((id) => ({ id, rank: rng() })).sort((a, b) => a.rank - b.rank);
  // Give the geographically constrained stops first choice of ground.
  const priority = (id) => id === 'oak' || id === 'bend' ? 1 : 0;
  const wanted = ids.slice(0, count).sort((a, b) => priority(b.id) - priority(a.id));
  const routes = [...parcel.farmers, ...parcel.fauna.pets].map((f) => f.waypoints);
  for (const { id } of [...wanted, ...ids.slice(count)]) {
    if (sites.length === count) break;
    const options = [];
    for (const c of candidates) {
      if ((id === 'oak' && !c.oak) || (id === 'bend' && !c.byBend)) continue;
      if (sites.some((s) => distanceSq(s.pos, c.pos) < 36)) continue;
      const score = c.score + (id === 'lookout' ? Math.abs(c.pos[1]) * 0.24 : 0);
      options.push({ ...c, score });
    }
    options.sort((a, b) => b.score - a.score);
    for (const { i, pos, oak } of options) {
      const trail = makeTrail(i, points, parent, clear);
      if (sites.some((s) => pointToPolylineDist(s.feature, trail) < 1.1 ||
        (s.firePos && pointToPolylineDist(s.firePos, trail) < 0.85))) continue;
      const site = { id, name: NAMES[id], pos, trail };
      if (id === 'oak') {
        site.feature = oak.position.slice(0, 2);
        site.treeId = oak.id;
      } else {
        // Keep solid props beside the walk, not across its approach or an
        // existing farm loop. Walkable flowers and sedges need less room.
        const large = id === 'camp' || id === 'log';
        const offsets = [[-1.55, -0.45], [0.9, -1.4], [-0.4, -1.55], [1.6, 0.15], [-1.3, 1.05]];
        const start = rng.int(0, 2);
        for (let k = 0; k < offsets.length; k++) {
          const [dx, dy] = offsets[(start + k) % offsets.length];
          const p = [pos[0] + dx, pos[1] + dy];
          if (!clear(p) || pointToPolylineDist(p, trail) < (large ? 1.25 : 0.8) ||
            sites.some((s) => pointToPolylineDist(p, s.trail) < 1.2)) continue;
          if (large && (!clear([p[0] + 0.85, p[1]]) || !clear([p[0] - 0.85, p[1]]) ||
            routes.some((line) => pointToPolylineDist(p, line) < 1.25))) continue;
          if (id === 'camp') {
            const ring = offsets.map(([u, v]) => [pos[0] + u * 0.8, pos[1] + v * 0.8])
              .find((q) => distanceSq(q, p) > 3.4 && clear(q) && pointToPolylineDist(q, trail) > 0.85 &&
                !sites.some((s) => pointToPolylineDist(q, s.trail) < 0.85) &&
                !routes.some((line) => pointToPolylineDist(q, line) < 0.85));
            if (!ring) continue;
            site.firePos = ring;
          }
          site.feature = p;
          break;
        }
        if (!site.feature) continue;
      }
      if (id === 'bend') {
        const [x, y] = pos;
        const row = horizontal ? creekAtX(creek, x) : creekAtY(creek, y);
        site.bobberPt = [row.x, row.y, -0.34];
      }
      sites.push(site);
      break;
    }
  }

  // Well-known spots keep a worn trail; secret ones are found by wandering.
  const known = (id) => !['clearing', 'morels', 'fireflies'].includes(id);
  const byLength = [...sites].sort((a, b) => a.trail.length - b.trail.length);
  const marked = new Set(byLength.filter((s) => known(s.id)).slice(0, 2));
  if (!marked.size) marked.add(byLength[0]);
  for (const s of sites) s.marked = marked.has(s);

  return { sites, grove: plantGroves(parcel, sites, routes) };
}

// Render-only trees closing in behind each stop. They keep clear of every
// walk, lane, prop and visitor standing ring, so nothing passes through them.
function plantGroves(parcel, sites, routes) {
  const rng = createRng(`${parcel.seed}::woodland-grove`);
  const { creek, pond, objects, paths, bounds } = parcel;
  const solids = objects.filter((o) => o.assetId !== 'wildflowers');
  const grove = [];
  const fits = (p) => {
    const [x, y] = p;
    if (x < bounds.minX - 1 || x > bounds.maxX + 1 || y < bounds.minY - 1 || y > bounds.maxY + 1) return false;
    if (isPointInWater(creek, p, 1.6) || isPointInPond(pond, p, 1.6)) return false;
    if (parcel.farmAreas.some((a) => pointInConvexPoly(p, a.outline))) return false;
    if (solids.some((o) => distanceSq(o.position, p) < (o.assetId.startsWith('tree_') ? 6.8 : 4.4))) return false;
    if (grove.some((t) => distanceSq(t.position, p) < 6.2)) return false;
    if (paths.some((l) => pointToPolylineDist(p, l.samples) < l.width / 2 + 1.7)) return false;
    if (routes.some((line) => line?.length > 1 && pointToPolylineDist(p, line) < 1.7)) return false;
    return !sites.some((s) => distanceSq(s.pos, p) < 2.9 * 2.9 ||
      pointToPolylineDist(p, s.trail) < 1.5 ||
      (s.feature && distanceSq(s.feature, p) < 2.6) ||
      (s.firePos && distanceSq(s.firePos, p) < 2.6) ||
      (s.bobberPt && distanceSq(s.bobberPt, p) < 4));
  };
  for (const site of sites) {
    const [cx, cy] = site.pos;
    const want = rng.int(4, 6);
    let planted = 0;
    for (let k = 0; k < 40 && planted < want; k++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(3.0, 5.6);
      const dx = Math.cos(a) * r, dy = Math.sin(a) * r;
      // Leave the camera side of the stop open so the visit stays in view.
      const front = dx * 0.5 + dy * 0.866;
      if (front > -0.4 && Math.abs(dx * 0.866 - dy * 0.5) < 2.6) continue;
      const p = [cx + dx, cy + dy];
      if (!fits(p)) continue;
      grove.push({
        id: `grove_${site.id}_${planted}`,
        assetId: rng.chance(0.55) ? 'tree_pine' : 'tree_oak',
        position: [p[0], p[1], 0],
        scale: rng.range(0.78, 1.12),
        variant: rng.int(0, 2),
        isOuterHorizon: true,
      });
      planted++;
    }
  }
  return grove;
}
