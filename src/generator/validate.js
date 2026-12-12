import {
  convexPolysOverlap,
  dist2,
  pointInBounds,
  pointInConvexPoly,
  pointToPolylineDist,
  polyInBounds,
} from '../core/geometry.js';
import { objectFootprint, resolveConnection2D } from '../catalog/assets.js';

/**
 * Evaluates a North-South creek (`orientation !== 'ew'`) at any world Y.
 */
export function creekAtY(creek, y) {
  const pts = creek.centerline;
  if (y <= pts[0].y) return pts[0];
  if (y >= pts[pts.length - 1].y) return pts[pts.length - 1];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (y >= a.y && y <= b.y) {
      const t = (y - a.y) / Math.max(1e-6, b.y - a.y);
      return {
        y,
        x: a.x + (b.x - a.x) * t,
        halfWidth: a.halfWidth + (b.halfWidth - a.halfWidth) * t,
        leftX: a.leftX + (b.leftX - a.leftX) * t,
        rightX: a.rightX + (b.rightX - a.rightX) * t,
      };
    }
  }
  return pts[pts.length - 1];
}

/**
 * Evaluates an East-West horizontal brook (`orientation === 'ew'`) at any world X.
 */
export function creekAtX(creek, x) {
  const pts = creek.centerline;
  if (x <= pts[0].x) return pts[0];
  if (x >= pts[pts.length - 1].x) return pts[pts.length - 1];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (x >= a.x && x <= b.x) {
      const t = (x - a.x) / Math.max(1e-6, b.x - a.x);
      return {
        x,
        y: a.y + (b.y - a.y) * t,
        halfWidth: a.halfWidth + (b.halfWidth - a.halfWidth) * t,
        topY: a.topY + (b.topY - a.topY) * t,
        bottomY: a.bottomY + (b.bottomY - a.bottomY) * t,
      };
    }
  }
  return pts[pts.length - 1];
}

export function isPointInWater(creek, pt, buffer = 0) {
  if (creek.orientation === 'ew') {
    const row = creekAtX(creek, pt[0]);
    return pt[1] >= row.topY - buffer && pt[1] <= row.bottomY + buffer;
  }
  const row = creekAtY(creek, pt[1]);
  return pt[0] >= row.leftX - buffer && pt[0] <= row.rightX + buffer;
}

/**
 * Checks whether a world 2D point lies inside (or within `buffer` meters of) a parcel's pond.
 * Accepts both `(pond, [x, y], buffer)` and `(parcel, x, y, buffer)` / `(parcel, [x, y], buffer)`
 * so callers never silently miss pond collision checks.
 */
export function isPointInPond(pondOrParcel, ptOrX, bufferOrY = 0, maybeBuffer = 0) {
  if (!pondOrParcel) return false;
  const pond = pondOrParcel.center ? pondOrParcel : pondOrParcel.pond;
  if (!pond || !pond.center) return false;
  let px;
  let py;
  let buffer;
  if (Array.isArray(ptOrX)) {
    px = ptOrX[0];
    py = ptOrX[1];
    buffer = Number(bufferOrY) || 0;
  } else {
    px = Number(ptOrX);
    py = Number(bufferOrY);
    buffer = Number(maybeBuffer) || 0;
  }
  const dx = px - pond.center[0];
  const dy = py - pond.center[1];
  const ang = -(pond.angle || 0);
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const lx = dx * c - dy * s;
  const ly = dx * s + dy * c;
  const rx = (pond.rx || 3.8) * 1.12 + buffer;
  const ry = (pond.ry || 3.0) * 1.12 + buffer;
  return (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1.0;
}

export function isPolyDry(creek, poly, buffer = 0.25) {
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    cx += a[0];
    cy += a[1];
    if (isPointInWater(creek, a, buffer)) return false;
    if (isPointInWater(creek, [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5], buffer)) return false;
  }
  return !isPointInWater(creek, [cx / poly.length, cy / poly.length], buffer);
}

/**
 * Validates a generated parcel against all placement, clearance, dry-land,
 * and path-connectivity requirements across both NS and EW creek orientations.
 */
export function validateParcel(parcel) {
  const issues = [];
  const { bounds, creek, paths, bridge, farmAreas, objects } = parcel;

  const cottage = objects.find((o) => o.assetId === 'cottage_timber');
  const gate = objects.find((o) => o.assetId === 'gate_orchard' || o.assetId === 'gate_timber');
  const hives = objects.filter((o) => o.assetId === 'hive_cedar');
  const primaryFarm = farmAreas.find((f) => f.role === 'primary' || f.farmId === 'orchard');
  const apiary = farmAreas.find((f) => f.farmId === 'honey');

  if (!cottage) issues.push('Missing cottage_timber');
  if (!gate) issues.push('Missing primary farm gate');
  if (!primaryFarm) issues.push('Missing primary farm area');
  // Apiary is optional (~half of farms). When present, hives + honey area must agree.
  if (hives.length && !apiary) issues.push('Hives placed without honey farm area');
  if (apiary && !hives.length) issues.push('Honey farm area missing hive_cedar objects');
  if (!bridge) issues.push('Missing bridge crossing');

  // 1. Required footprints inside parcel and on dry land
  const solidFootprints = [];

  if (cottage) {
    const poly = objectFootprint(cottage);
    if (!polyInBounds(poly, bounds, 0.5)) issues.push('Cottage footprint extends outside parcel');
    if (!isPolyDry(creek, poly, 0.35)) issues.push('Cottage footprint overlaps creek');
    solidFootprints.push({ id: cottage.id, poly });
  }

  if (primaryFarm) {
    if (!polyInBounds(primaryFarm.outline, bounds, 0.5)) issues.push('Primary farm enclosure extends outside parcel');
    if (!isPolyDry(creek, primaryFarm.outline, 0.35)) issues.push('Primary farm enclosure overlaps creek');
    solidFootprints.push({ id: primaryFarm.id, poly: primaryFarm.outline });
  }

  if (apiary) {
    if (!polyInBounds(apiary.outline, bounds, 0.5)) issues.push('Apiary area extends outside parcel');
    if (!isPolyDry(creek, apiary.outline, 0.25)) issues.push('Apiary area overlaps creek');
    solidFootprints.push({ id: apiary.id, poly: apiary.outline });
  }

  for (const h of hives) {
    const poly = objectFootprint(h);
    if (!polyInBounds(poly, bounds, 0.4)) issues.push(`Hive ${h.id} outside parcel`);
    if (!isPolyDry(creek, poly, 0.25)) issues.push(`Hive ${h.id} overlaps creek`);
  }

  // Validate companion hero structures (watermill, greenhouse, gambrel barn)
  for (const obj of objects) {
    if (
      obj.assetId !== 'watermill_stone' &&
      obj.assetId !== 'greenhouse_glass' &&
      obj.assetId !== 'greenhouse_large' &&
      obj.assetId !== 'barn_timber'
    ) {
      continue;
    }
    const poly = objectFootprint(obj);
    const waterBuf = obj.assetId === 'watermill_stone' ? 0.05 : 0.3;
    if (!polyInBounds(poly, bounds, 0.35)) issues.push(`Hero building ${obj.id} extends outside parcel`);
    if (!isPolyDry(creek, poly, waterBuf)) issues.push(`Hero building ${obj.id} overlaps creek`);
    solidFootprints.push({ id: obj.id, poly });
  }

  // Validate placed signature landmarks for parcel bounds & dry land
  for (const obj of objects) {
    if (
      obj.assetId !== 'well_stone' &&
      obj.assetId !== 'cart_wooden' &&
      obj.assetId !== 'farmstand_timber' &&
      obj.assetId !== 'dock_creek'
    ) {
      continue;
    }
    const poly = objectFootprint(obj);
    const waterBuf = obj.assetId === 'dock_creek' ? 0.02 : 0.22;
    if (!polyInBounds(poly, bounds, 0.25)) issues.push(`Landmark ${obj.id} extends outside parcel`);
    if (!isPolyDry(creek, poly, waterBuf)) issues.push(`Landmark ${obj.id} overlaps creek`);
  }

  // 2. Pairwise non-overlap between primary zones, cottage & hero buildings
  for (let i = 0; i < solidFootprints.length; i++) {
    for (let j = i + 1; j < solidFootprints.length; j++) {
      if (convexPolysOverlap(solidFootprints[i].poly, solidFootprints[j].poly)) {
        issues.push(`Collision between ${solidFootprints[i].id} and ${solidFootprints[j].id}`);
      }
    }
  }

  // 2b. Standalone meadow pond must remain clear of buildings, farms, and creek
  if (parcel.pond && parcel.pond.kind === 'meadow-pond') {
    for (const sf of solidFootprints) {
      for (const corner of sf.poly) {
        if (isPointInPond(parcel.pond, corner, 0.1)) {
          issues.push(`Meadow pond overlaps ${sf.id}`);
          break;
        }
      }
    }
  }

  // 3. Bridge landings touch dry ground on opposite sides of creek and meet paths
  const allPathLines = paths.map((p) => p.samples);
  const nearestPathDist = (pt) =>
    allPathLines.reduce((best, line) => Math.min(best, pointToPolylineDist(pt, line)), Infinity);

  if (bridge) {
    const [start, end] = [bridge.landingWest, bridge.landingEast];
    if (!pointInBounds(start, bounds, 0.3) || !pointInBounds(end, bounds, 0.3)) {
      issues.push('Bridge landings extend outside parcel');
    }
    if (isPointInWater(creek, start, 0.1)) issues.push('Start bridge landing is in water');
    if (isPointInWater(creek, end, 0.1)) issues.push('End bridge landing is in water');

    if (creek.orientation === 'ew') {
      const rowA = creekAtX(creek, start[0]);
      const rowB = creekAtX(creek, end[0]);
      const opposite =
        (start[1] < rowA.topY && end[1] > rowB.bottomY) ||
        (start[1] > rowA.bottomY && end[1] < rowB.topY);
      if (!opposite) issues.push('Bridge landings are not on opposite banks of horizontal brook');
    } else {
      const rowA = creekAtY(creek, start[1]);
      const rowB = creekAtY(creek, end[1]);
      const opposite =
        (start[0] < rowA.leftX && end[0] > rowB.rightX) ||
        (start[0] > rowA.rightX && end[0] < rowB.leftX);
      if (!opposite) issues.push('Bridge landings are not on opposite banks of the creek');
    }

    if (nearestPathDist(start) > 1.0) issues.push('Start bridge landing does not meet a path');
    if (nearestPathDist(end) > 1.0) issues.push('End bridge landing does not meet a path');
  }

  // 4. Paths reach cottage doorway, primary gate, and apiary access point
  if (cottage) {
    const door = resolveConnection2D(cottage, 'doorway');
    if (!door || nearestPathDist(door) > 1.2) {
      issues.push('No path reaches cottage doorway');
    }
  }
  if (gate) {
    if (nearestPathDist(gate.position) > 1.2) {
      issues.push('No path passes through primary gate');
    }
  }
  if (apiary) {
    if (nearestPathDist(apiary.accessPoint) > 1.2) {
      issues.push('No path reaches apiary access point');
    }
  }

  // Reject a disconnected layout so the generator retries it instead of
  // returning an empty crew or pretending that a nearby lane is the counter.
  const front = parcel.farmstand?.frontPoint;
  const cropRoute = primaryFarm && gate && front && parcel.farmers?.some((farmer) =>
    farmer.worksStand && farmer.itinerary?.some((leg) =>
      leg.worksStand && !leg.entersHouse && leg.stationKind === 'main_farm'
      && leg.standGoodRole === 'primary' && leg.harvestAt === 'home'
      && leg.waypoints?.length >= 3 && leg.harvestSpots?.length >= 2
      && pointInConvexPoly(leg.waypoints[0], primaryFarm.outline)
      && dist2(leg.harvestSpots[0], leg.waypoints[0]) < 0.01
      && leg.waypoints.some((pt) => dist2(pt, gate.position) < 0.01)
      && dist2(leg.waypoints.at(-1), front) < 0.01
    )
  );
  if (!cropRoute) issues.push('No primary harvest route through the gate to the farm stand');

  return {
    ok: issues.length === 0,
    issues,
  };
}
