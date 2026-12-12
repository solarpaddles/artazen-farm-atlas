import { objectFootprint } from '../catalog/assets.js';
import { dist2, lerp, obbCorners, pointInBounds, pointInConvexPoly } from '../core/geometry.js';
import { isPointInPond, isPointInWater } from './validate.js';

const asWaypoint = ([x, y]) => [x, y, 0, 0];

// Connect the road network to the same obstacle-free meadow grid and arched bridge
// that the pets use. Prefer roads, but allow a dry walk around the back of a building
// when its door (or a flock) is nowhere near a path. Never move a pickup to a lane.
export function createFarmerRoutes({ paths, bounds, creek, pond, objects, farmAreas }, ground) {
  const field = farmAreas.find((area) => area.role === 'primary');
  const barriers = [obbCorners(field.center, field.heading, field.w, field.d, 0.7)];
  const circles = [];
  for (const obj of objects) {
    if (obj.assetId.startsWith('tree_') || obj.assetId === 'shrub_meadow') {
      circles.push([...obj.position, 1.12 * (obj.scale || 1)]);
    } else if (obj.assetId === 'hive_cedar') {
      circles.push([...obj.position, 1.2]);
    } else if (!['wildflowers', 'reeds_cluster', 'rock_mossy', 'bridge_stone', 'bridge_timber'].includes(obj.assetId)
      && !pointInConvexPoly(obj.position, barriers[0])) {
      barriers.push(objectFootprint(obj, 0.2));
    }
  }

  const clear = (pt) => pointInBounds(pt, bounds, 1.2)
    && !isPointInWater(creek, pt, 0.4) && !isPointInPond(pond, pt, 0.45)
    && !barriers.some((poly) => pointInConvexPoly(pt, poly))
    && !circles.some(([x, y, r]) => (pt[0] - x) ** 2 + (pt[1] - y) ** 2 < r * r);
  const clearWalk = (a, b) => {
    const steps = Math.max(1, Math.ceil(dist2(a, b) / 0.3));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (!clear([lerp(a[0], b[0], t), lerp(a[1], b[1], t)])) return false;
    }
    return true;
  };

  // Keep the shared grid immutable. A bridge can only be boarded at its dry landings.
  const nodes = [...ground.nodes];
  const laneStart = nodes.length;
  const grassCost = 1.5;
  // The creek basin can extend beyond the riverbank, even on a dry grid node.
  const inBasin = nodes.map((pt) => pond?.kind === 'creek-basin' && isPointInPond(pond, pt, 0.45));
  const edges = ground.edges.map((links, i) => links
    .filter(([j]) => nodes[j][3] || !inBasin[j])
    .map(([j, d]) => [j, i < ground.dryCount || j < ground.dryCount ? d * grassCost : d]));
  const add = (pt) => {
    edges.push([]);
    return nodes.push(asWaypoint(pt)) - 1;
  };
  const link = (a, b, cost) => {
    edges[a].push([b, cost]);
    edges[b].push([a, cost]);
  };

  // Lanes meet at junctions, not necessarily at identical spline samples.
  for (const path of paths) {
    let last = null;
    for (const pt of path.samples) {
      if (last && dist2(last, pt) < 1.35 && pt !== path.samples.at(-1)) continue;
      if (!clear(pt)) continue;
      const idx = add(pt);
      for (let j = ground.dryCount; j < idx; j++) {
        if (nodes[j][3]) continue;
        const d = dist2(pt, nodes[j]);
        if (d <= 2.55 && clearWalk(pt, nodes[j])) link(idx, j, d);
      }
      last = pt;
    }
  }

  // Join a lane or station to nearby traversable ground in several directions.
  // Failed connections are omitted, never replaced by a straight line through water.
  const laneEnd = nodes.length;
  const connect = (i, first, end, radius, count, cost) => {
    const choices = [];
    for (let j = first; j < end; j++) {
      if (nodes[j][3]) continue;
      const d = dist2(nodes[i], nodes[j]);
      if (d <= radius) choices.push([j, d]);
    }
    choices.sort((a, b) => a[1] - b[1]);
    for (const [j, d] of choices) {
      if (!clearWalk(nodes[i], nodes[j])) continue;
      link(i, j, d * cost);
      if (--count === 0) break;
    }
  };
  for (let i = laneStart; i < laneEnd; i++) connect(i, 0, ground.dryCount, 2.1, 1, grassCost);

  // A narrow porch or strip beside a wall can fall between grid nodes. Only
  // when needed, try verified walks via the actual building and field corners.
  let corners = null;
  const addCorners = () => {
    const candidates = obbCorners(field.center, field.heading, field.w, field.d, 1.05);
    for (const obj of objects) {
      if (obj.id.startsWith('hero_')) candidates.push(...objectFootprint(obj, 0.5));
    }
    const start = nodes.length;
    for (const pt of candidates) {
      if (!clear(pt)) continue;
      const i = add(pt);
      connect(i, 0, ground.dryCount, 4.5, 4, grassCost);
      connect(i, ground.dryCount, laneEnd, 10, 4, grassCost);
      connect(i, laneEnd, i, 20, Infinity, grassCost);
    }
    corners = [start, nodes.length];
  };

  const anchors = new Map();
  const anchor = (pt) => {
    if (anchors.has(pt)) return anchors.get(pt);
    const i = add(pt);
    connect(i, 0, ground.dryCount, 4.5, 4, grassCost);
    connect(i, ground.dryCount, laneEnd, 6.5, 4, 1.1);
    if (corners) connect(i, corners[0], corners[1], 20, Infinity, grassCost);
    anchors.set(pt, i);
    return i;
  };
  function route(a, b) {
    if (!a || !b || !clear(a) || !clear(b)) return null;
    if (dist2(a, b) <= 8 && clearWalk(a, b)) return [asWaypoint(a), asWaypoint(b)];
    const start = anchor(a);
    const end = anchor(b);
    let chain = ground.findPath(start, end, edges);
    if (!chain && !corners) {
      addCorners();
      chain = ground.findPath(start, end, edges);
    }
    if (!chain) return null;
    const pts = [];
    for (let i = 0; i < chain.length; i++) {
      const pt = nodes[chain[i]];
      if (!pts.length || dist2(pts.at(-1), pt) > 1e-6) pts.push(pt);
      // Straighten only the stair-steps of a grass spur; retain the lane and bridge profiles.
      while (i + 2 < chain.length && chain[i + 1] < ground.dryCount && chain[i + 2] < ground.dryCount
        && dist2(pt, nodes[chain[i + 2]]) < 6 && clearWalk(pt, nodes[chain[i + 2]])) i++;
    }
    return pts.length >= 2 ? pts : null;
  }

  return { route, clearWalk };
}

// Work alongside a real animal, on the side nearest the stand. Try another side
// or flock member if a tree, building or water blocks the approach.
export function pastureRoute(animals, stand, route) {
  const herd = [...animals].sort((a, b) => dist2(a.position, stand) - dist2(b.position, stand));
  const clearance = (a) => a.assetId === 'cow_dairy' ? 2.1 : 1.4;
  for (const animal of herd) {
    const [x, y] = animal.position;
    const angle = Math.atan2(stand[1] - y, stand[0] - x);
    for (const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
      const theta = angle + turn * Math.PI / 4;
      const r = clearance(animal);
      const spot = [x + Math.cos(theta) * r, y + Math.sin(theta) * r];
      if (dist2(spot, stand) < 3) continue;
      if (herd.some((a) => dist2(a.position, spot) < clearance(a) - 0.1)) continue;
      const path = route(spot, stand);
      if (path) return path;
    }
  }
  return null;
}
