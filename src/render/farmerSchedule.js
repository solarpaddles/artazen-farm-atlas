import { lerp } from '../core/geometry.js';

// Route clocks are local to each farmer. A detour can stop one without stopping the farm.
export function measurePolyline(pts) {
  const segLens = [];
  let totalDist = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    segLens.push(d);
    totalDist += d;
  }
  return { segLens, totalDist };
}

function schedule(farmer, houseBreakMult) {
  const walkSpeed = farmer.walkSpeed || 1.12;
  const legs = farmer.itinerary?.length ? farmer.itinerary : [farmer];
  const metas = legs.map((leg) => {
    const fwdPts = leg.waypoints || farmer.waypoints || [];
    const retPts = leg.returnWaypoints?.length >= 2 ? leg.returnWaypoints : null;
    const fwdM = measurePolyline(fwdPts);
    const retM = retPts ? measurePolyline(retPts) : fwdM;
    // A steward may also deliver goods. Only their cottage leg is a tea break.
    const entersHouse = leg.entersHouse ?? (farmer.entersHouse && !leg.worksStand);
    const dwellHome = Math.max(1.8, (leg.dwellHome ?? farmer.dwellHome ?? 3.4) * (entersHouse ? houseBreakMult : 1));
    const dwellDest = leg.dwellDest ?? farmer.dwellDest ?? 3.8;
    const fwdSec = Math.max(2, fwdM.totalDist / walkSpeed);
    const retSec = Math.max(2, retM.totalDist / walkSpeed);
    return {
      leg, entersHouse, fwdPts, retPts, fwdM, retM, dwellHome, dwellDest, fwdSec, retSec, walkSpeed,
      legCycleSec: dwellHome + fwdSec + dwellDest + retSec,
    };
  });
  const duration = metas.reduce((total, m) => total + m.legCycleSec, 0);
  // Barn and mill specialists start spread across their whole rotation.
  const phaseBase = !farmer.entersHouse && (legs[0].millChore || legs[0].barnChore)
    ? duration : metas[0].legCycleSec;
  return { metas, duration, phase: ((farmer.phase || 0) * phaseBase) % duration };
}

export function resolveFarmerLegTiming(farmer, timeSec, { houseBreakMult = 1 } = {}) {
  const { metas, duration, phase } = schedule(farmer, houseBreakMult);
  const totalT = timeSec + phase;
  const rotation = Math.floor(totalT / duration);
  let t = ((totalT % duration) + duration) % duration;
  let legIdx = 0;
  while (legIdx < metas.length - 1 && t >= metas[legIdx].legCycleSec) {
    t -= metas[legIdx++].legCycleSec;
  }
  return { ...metas[legIdx], legIdx, cycleIdx: rotation * metas.length + legIdx, t };
}

// A mood change alters *future* breaks. Rebase the local clock on the same errand,
// not a new modulo of the (potentially years-old) world clock.
export function retimeCottageBreak(farmer, timeSec, before, after) {
  const old = resolveFarmerLegTiming(farmer, timeSec, { houseBreakMult: before });
  const { metas, duration, phase } = schedule(farmer, after);
  const { legIdx, cycleIdx, t, dwellHome } = old;
  const newHome = metas[legIdx].dwellHome;
  const newT = t < dwellHome ? t / dwellHome * newHome : newHome + (t - dwellHome);
  let start = Math.floor(cycleIdx / metas.length) * duration - phase;
  for (let i = 0; i < legIdx; i++) start += metas[i].legCycleSec;
  return start + newT;
}

export function legGoods(farmer, leg, legIdx, cycleIdx) {
  const standGoodRole = leg.standGoodRole || farmer.standGoodRole || 'primary';
  return {
    legIdx,
    cycleIdx,
    stationKind: leg.stationKind ?? farmer.stationKind ?? null,
    standGoodRole,
    standGoodId: leg.standGoodId ?? (standGoodRole === farmer.standGoodRole ? farmer.standGoodId : null),
    crateKind: leg.crateKind || (standGoodRole === 'honey' ? 'honey' : farmer.crateKind || 'apples'),
    handoffComplete: false,
  };
}

export function canPauseForBreak(st) {
  return Boolean(st?.visible && !st.isBridge && !st.carryingGood && !st.handingOff &&
    (!st.workPhase || st.workPhase === 'returning') &&
    (st.state === 'walking' || st.state === 'tending'));
}

function heading(dx, dy) {
  const d = Math.hypot(dx, dy) || 1;
  const screenDx = (0.866 * dx - 0.5 * dy) / d;
  const toward = (0.5 * dx + 0.866 * dy) / d;
  return {
    facing: screenDx >= -0.02 ? 1 : -1,
    backView: toward < -0.58,
    profileAmt: Math.max(0, Math.min(1, (Math.abs(screenDx) - 0.35) / 0.55)),
    screenHeading: Math.atan2(toward, screenDx),
  };
}

export function sampleFarmerPath(pts, dist, forward, { segLens, totalDist } = measurePolyline(pts)) {
  let rem = Math.max(0, Math.min(totalDist, dist));
  let i = 0;
  while (i < segLens.length - 1 && rem > segLens[i]) rem -= segLens[i++];
  const a = pts[i];
  const b = pts[i + 1] || a;
  const f = rem / (segLens[i] || 1);
  const z = lerp(a[2] || 0, b[2] || 0, f);
  const sign = forward ? 1 : -1;
  return {
    pos: [lerp(a[0], b[0], f), lerp(a[1], b[1], f), z],
    ...heading((b[0] - a[0]) * sign, (b[1] - a[1]) * sign),
    isBridge: Boolean(a[3] || b[3] || z > 0.14),
    totalDist,
  };
}

export function walkingBeat(p) {
  const ramp = Math.min(p, 1 - p);
  // Ease into the lane with a continuous velocity where the stride reaches full length.
  const u = Math.max(0, Math.min(1, ramp / 0.08));
  const eased = ramp * u * (2 - u);
  return {
    progress: p < 0.5 ? eased : 1 - eased,
    strideAmp: Math.sin(Math.max(0, Math.min(1, ramp / 0.09)) * Math.PI * 0.5),
  };
}

// The store and the pose must agree: the basket changes hands at full extension,
// then the farmer draws their empty hands back and lingers for a beat.
const HANDOFF = { start: 0.16, release: 0.62, end: 0.82 };

export function standHandoff(parcel, anchor, progress, timeSec, goods, approach) {
  const p = Math.max(0, Math.min(1, progress));
  const { start, release, end } = HANDOFF;
  const handoffComplete = p >= release;
  const handingOff = p >= start && p < end;
  const reach = handoffComplete ? (end - p) / (end - release) : (p - start) / (release - start);
  const counter = parcel?.farmstand?.position ||
    parcel?.objects?.find((o) => o.assetId === 'farmstand_timber' || o.assetId === 'farmstand_wood')?.position;
  const [x, y] = anchor.pos;
  const look = counter && Math.hypot(counter[0] - x, counter[1] - y) > 0.2
    ? heading(counter[0] - x, counter[1] - y)
    : approach ? heading(x - approach[0], y - approach[1]) : heading(anchor.facing || 1, 0);
  return {
    ...goods,
    ...look,
    pos: anchor.pos,
    isBridge: false,
    walkCycle: handingOff ? timeSec * 2.4 : 0,
    strideAmp: 0,
    speed: 0,
    state: handingOff ? 'stocking' : 'tending',
    visible: true,
    opacity: 1,
    dwellProgress: p,
    workPhase: 'stocking',
    carryingGood: handoffComplete ? null : goods.standGoodRole,
    handingOff,
    handoffComplete,
    handoffReach: handingOff ? Math.sin(reach * Math.PI * 0.5) : 0,
  };
}
