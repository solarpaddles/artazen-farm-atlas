/**
 * World-space 2D/3D geometry utilities (meters on z=0 ground plane).
 */

export const TAU = Math.PI * 2;

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const dist2 = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

export function localToWorld(origin, heading, localPt) {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const [u, v, z = 0] = localPt;
  return [
    origin[0] + u * c - v * s,
    origin[1] + u * s + v * c,
    z,
  ];
}

export function localToWorld2D(origin, heading, localPt) {
  const [x, y] = localToWorld(origin, heading, localPt);
  return [x, y];
}

/**
 * Returns the 4 world-space corners of an oriented bounding box centered at `center`.
 * `w` spans local X (left-right), `d` spans local Y (back-front).
 */
export function obbCorners(center, heading, w, d, pad = 0) {
  const hw = w * 0.5 + pad;
  const hd = d * 0.5 + pad;
  return [
    localToWorld2D(center, heading, [-hw, -hd]),
    localToWorld2D(center, heading, [hw, -hd]),
    localToWorld2D(center, heading, [hw, hd]),
    localToWorld2D(center, heading, [-hw, hd]),
  ];
}

function projectPoly(poly, axis) {
  let min = Infinity;
  let max = -Infinity;
  for (const p of poly) {
    const d = p[0] * axis[0] + p[1] * axis[1];
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return [min, max];
}

function polyAxes(poly) {
  const axes = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const len = Math.hypot(ex, ey) || 1;
    axes.push([-ey / len, ex / len]);
  }
  return axes;
}

/** Separating Axis Theorem overlap check for convex polygons. */
export function convexPolysOverlap(polyA, polyB) {
  const axes = [...polyAxes(polyA), ...polyAxes(polyB)];
  for (const axis of axes) {
    const [minA, maxA] = projectPoly(polyA, axis);
    const [minB, maxB] = projectPoly(polyB, axis);
    if (maxA <= minB + 1e-6 || maxB <= minA + 1e-6) return false;
  }
  return true;
}

export function pointInConvexPoly(pt, poly) {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const cross = (b[0] - a[0]) * (pt[1] - a[1]) - (b[1] - a[1]) * (pt[0] - a[0]);
    if (Math.abs(cross) > 1e-7) {
      const s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (sign !== s) return false;
    }
  }
  return true;
}

export function pointToSegmentDist(pt, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(pt[0] - a[0], pt[1] - a[1]);
  const t = clamp(((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / lenSq, 0, 1);
  return Math.hypot(pt[0] - (a[0] + dx * t), pt[1] - (a[1] + dy * t));
}

export function pointToPolylineDist(pt, line) {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const d = pointToSegmentDist(pt, line[i], line[i + 1]);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Smooth quadratic midpoint spline sampler (keeps exact start and end anchors).
 */
export function sampleSmoothPath(controlPoints, stepMeters = 0.65) {
  if (controlPoints.length <= 2) {
    const [a, b] = controlPoints;
    const len = dist2(a, b);
    const steps = Math.max(2, Math.ceil(len / stepMeters));
    const out = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
    }
    return out;
  }
  const pts = [controlPoints[0]];
  for (let i = 1; i < controlPoints.length - 1; i++) {
    const prev = i === 1 ? controlPoints[0] : [
      lerp(controlPoints[i - 1][0], controlPoints[i][0], 0.5),
      lerp(controlPoints[i - 1][1], controlPoints[i][1], 0.5),
    ];
    const ctrl = controlPoints[i];
    const next = i === controlPoints.length - 2 ? controlPoints[i + 1] : [
      lerp(controlPoints[i][0], controlPoints[i + 1][0], 0.5),
      lerp(controlPoints[i][1], controlPoints[i + 1][1], 0.5),
    ];
    const approxLen = dist2(prev, ctrl) + dist2(ctrl, next);
    const steps = Math.max(3, Math.ceil(approxLen / stepMeters));
    for (let j = 1; j <= steps; j++) {
      const t = j / steps;
      const u = 1 - t;
      pts.push([
        u * u * prev[0] + 2 * u * t * ctrl[0] + t * t * next[0],
        u * u * prev[1] + 2 * u * t * ctrl[1] + t * t * next[1],
      ]);
    }
  }
  return pts;
}

export function pointInBounds(pt, bounds, margin = 0) {
  return (
    pt[0] >= bounds.minX + margin &&
    pt[0] <= bounds.maxX - margin &&
    pt[1] >= bounds.minY + margin &&
    pt[1] <= bounds.maxY - margin
  );
}

export function polyInBounds(poly, bounds, margin = 0) {
  return poly.every((pt) => pointInBounds(pt, bounds, margin));
}
