import { FARM_TIME_SCALE } from '../core/almanac.js';
import { dist2 } from '../core/geometry.js';
import { creekAtX, creekAtY, isPointInPond, isPointInWater } from '../generator/validate.js';
import { measurePolyline, sampleFarmerPath } from '../render/farmerSchedule.js';

const WALK = 1.48;
const HOUR = 3600 / FARM_TIME_SCALE;
const cozy = (site) => ['porch', 'bench', 'square'].includes(site);
const rough = (weather) => ['rain', 'storm', 'snow', 'blizzard'].includes(weather);

// Long trips can encounter several obstacles on the same bank. If the usual
// detour has a blocked chord, search the dry ground, then straighten the steps.
// This runs only at departure, never as part of following a route.
function bankPath(from, to, clear) {
  if (clear(from, to)) return [from, to];
  const queue = [{ pos: from, x: 0, y: 0 }];
  const seen = new Set(['0,0']);
  for (let i = 0; i < queue.length && i < 12000; i++) {
    const node = queue[i];
    if (dist2(node.pos, to) < 1.4 && clear(node.pos, to)) {
      const path = [to];
      for (let n = node; n; n = n.parent) {
        if (!n.parent || !clear(path.at(-1), n.parent.pos)) path.push(n.pos);
      }
      return path.reverse();
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = node.x + dx, y = node.y + dy;
      const key = `${x},${y}`;
      if (seen.has(key)) continue;
      const pos = [from[0] + x * 0.7, from[1] + y * 0.7];
      if (!clear(node.pos, pos)) continue;
      seen.add(key);
      queue.push({ pos, x, y, parent: node });
    }
  }
  return null;
}

function trail(parcel, from, to, { routeTo, blocked }) {
  const { creek, pond, bounds } = parcel;
  const dry = (p) => !(creek && isPointInWater(creek, p, 0.16)) && !isPointInPond(pond, p, 0.16);
  if (!dry(from) || !dry(to) || blocked(to)) return null;
  const clear = (a, b) => {
    const steps = Math.max(1, Math.ceil(dist2(a, b) / 0.24));
    for (let i = 1; i <= steps; i++) {
      const x = a[0] + (b[0] - a[0]) * i / steps;
      const y = a[1] + (b[1] - a[1]) * i / steps;
      // Woodland sites can extend the walkable area beyond the farmland.
      if (bounds && (x < Math.min(bounds.minX, to[0], from[0]) - 1 ||
          x > Math.max(bounds.maxX, to[0], from[0]) + 1 ||
          y < Math.min(bounds.minY, to[1], from[1]) - 1 ||
          y > Math.max(bounds.maxY, to[1], from[1]) + 1)) return false;
      if (!dry([x, y]) || blocked([x, y])) return false;
    }
    return true;
  };
  const pts = creek ? routeTo(from, to) : [from, to];
  pts[0] = from;
  pts[pts.length - 1] = to;
  // Only permit a wet segment on the actual arched deck.
  const deck = pts.findIndex((pt) => pt[3] === 1);
  if (pts.every((pt, i) => !i || (deck > 0 && (i === deck || i === deck + 1)) || clear(pts[i - 1], pt))) {
    return pts;
  }
  if (deck < 1) return bankPath(from, to, clear);
  const a = bankPath(from, pts[deck - 1], clear);
  const b = bankPath(pts[deck + 1], to, clear);
  return a && b ? [...a, pts[deck], ...b] : null;
}

function destination(parcel, plan, slot, terrain) {
  const site = plan.siteId;
  if (site === 'bench') {
    const bench = terrain.bench();
    if (!bench) return null;
    const side = slot ? 'right' : 'left';
    if (terrain.claims?.has(side)) return null;
    const entry = slot ? bench.deckEntryRightPts : bench.deckEntryLeftPts;
    return { pos: entry[2], seat: entry[3], side, heading: bench.screenHeading };
  }
  if (site === 'porch') {
    const porch = terrain.porch();
    if (!porch) return null;
    return { pos: slot ? porch.seatB : porch.seatA, heading: porch.heading + Math.PI * 2 / 3 };
  }
  const center = site === 'square' ? parcel.farmSquare?.center
    : parcel.woodland?.sites?.find((s) => s.id === site)?.pos;
  if (!center) return null;
  const pair = plan.farmerIds.length > 1;
  const log = site === 'log' && parcel.woodland.sites.find((s) => s.id === 'log').feature;
  if (log) {
    // The log is drawn screen-aligned: sit along its top, step up from the camera side.
    const along = pair ? (slot ? 0.42 : -0.42) : 0;
    const seat = [log[0] + 0.866 * along + 0.5 * 0.12, log[1] - 0.5 * along + 0.866 * 0.12];
    const pos = [seat[0] + 0.5 * 0.62, seat[1] + 0.866 * 0.62];
    if (!terrain.blocked(pos) && !isPointInPond(parcel, pos, 0.28) &&
        !(parcel.creek && isPointInWater(parcel.creek, pos, 0.28))) {
      return { pos, seat, heading: Math.PI / 2 + (pair ? (slot ? 0.4 : -0.4) : 0.15) };
    }
  }
  // Stand on opposite sides of the discovery, never inside a prop or the fire.
  const spot = parcel.woodland?.sites?.find((s) => s.id === site);
  const props = [];
  if (spot?.feature && site !== 'oak') props.push([spot.feature, site === 'camp' ? 1.25 : 0.85]);
  if (spot?.firePos) props.push([spot.firePos, 0.95]);
  for (const tree of parcel.woodland?.grove || []) props.push([tree.position, 0.95]);
  const fire = spot?.firePos;
  const ring = fire || center;
  const radii = fire ? [1.1, 1.5, 1.95] : pair ? [0.87, 1.45, 2.1] : [0, 0.94, 1.65, 2.1];
  for (const r of radii) {
    for (const turn of [0, 0.7, -0.7, 1.2, -1.2, 1.8, -1.8]) {
      const a = (slot ? 0 : Math.PI) - Math.PI / 6 + turn;
      const pos = [ring[0] + Math.cos(a) * r, ring[1] + Math.sin(a) * r];
      if (terrain.blocked(pos) || isPointInPond(parcel, pos, 0.28) ||
          (parcel.creek && isPointInWater(parcel.creek, pos, 0.28)) ||
          props.some(([p, clear]) => dist2(p, pos) < clear)) continue;
      const goal = { pos, heading: pair ? a + Math.PI * 7 / 6 : 0.65 };
      if (fire) goal.heading = Math.atan2(fire[1] - pos[1], fire[0] - pos[0]) + Math.PI / 6;
      if (/fish|angl/i.test(plan.activity) && parcel.creek) {
        const [x, y] = pos;
        goal.bobber = parcel.creek.orientation === 'ew' ? [x, creekAtX(parcel.creek, x).y, 0]
          : [creekAtY(parcel.creek, y).x, y, 0];
        goal.heading = Math.atan2(goal.bobber[1] - y, goal.bobber[0] - x) + Math.PI / 6;
      }
      return goal;
    }
  }
  return null;
}

function walker(pts, speed) {
  return { pts, ...measurePolyline(pts), speed, dist: 0, phase: 'outbound' };
}

function companion(parcel, petStates, leader, terrain) {
  if (!petStates?.length || leader.totalDist < 4) return null;
  const pet = petStates.find((p) => p?.pos && p.petId && !p.indoors && !p.isBridge &&
    p.visible !== false && !p.goingToBed && !['being_petted', 'pooping'].includes(p.state));
  if (!pet) return null;
  // Join the first hiker's footprints, stopping a little short to sniff the grass.
  const join = trail(parcel, pet.pos, leader.pts[0], terrain);
  if (!join) return null;
  const actor = walker([...join, ...leader.pts.slice(1)], 2.15);
  actor.petId = pet.petId;
  actor.limit = actor.totalDist - 1.45;
  actor.leadIn = actor.totalDist - leader.totalDist;
  return actor;
}

function advance(actor, seconds, returning, limit = actor.totalDist) {
  if (returning) {
    actor.phase = 'returning';
    actor.dist = Math.max(0, actor.dist - actor.speed * seconds);
  } else {
    actor.dist = Math.min(limit, actor.dist + actor.speed * seconds);
    if (actor.dist >= (actor.limit ?? actor.totalDist)) actor.phase = 'visiting';
  }
}

// farmerSnapshot serializes extra detours. Restore the actors and their *paused*
// work clocks here, including when a follower joins partway through a visit.
export function resumeOuting({ sim, paused }, snap, age) {
  const trip = snap.outingDetour;
  if (!trip?.actors?.length || age > 12) return;
  sim.outingDetour = structuredClone(trip);
  for (const actor of sim.outingDetour.actors) {
    const i = actor.farmerIdx;
    paused.add(i);
    sim.localTimes[i] = snap.localTimes[i];
    advance(actor, age, trip.returning);
  }
  const pet = sim.outingDetour.pet;
  if (pet) advance(pet, age, trip.returning, pet.limit);
}

export function stepOuting({ sim, parcel, options, cur, available, terrain, dt, markLeisure }) {
  const { worldHours, weekendPlan, isFollower, weather, petStates } = options;
  let trip = sim.outingDetour;
  const day = Math.floor(worldHours / 24);
  const hour = worldHours - day * 24;
  if (!trip) {
    if (isFollower || !weekendPlan || weekendPlan.dayIndex !== day || hour < weekendPlan.startHour ||
        hour >= weekendPlan.endHour || (rough(weather) && !cozy(weekendPlan.siteId))) return;
    trip = sim.outingDetour = { plan: weekendPlan, actors: [], returning: false, retry: 0 };
  }
  const { plan, actors } = trip;
  const left = (plan.dayIndex * 24 + plan.endHour - worldHours) * HOUR;
  if (left <= 0 || day !== plan.dayIndex || hour < plan.startHour ||
      (rough(weather) && !cozy(plan.siteId))) trip.returning = true;

  // A pair can finish different jobs at different times. Reserve each walker
  // at their first free moment; never interrupt a pickup or wait for both clocks.
  trip.retry = Math.max(0, trip.retry - dt);
  if (!isFollower && !trip.returning && actors.length < plan.farmerIds.length && !trip.retry) {
    for (const [slot, id] of plan.farmerIds.entries()) {
      const i = parcel.farmers.findIndex((f) => f.id === id);
      if (i < 0 || !available(i)) continue;
      const goal = destination(parcel, plan, slot, terrain);
      const pts = goal && trail(parcel, sim.actualPos[i] || cur[i].pos, goal.pos, terrain);
      if (!pts) {
        trip.retry = 1;
        continue;
      }
      if (goal.seat) pts.push(goal.seat);
      const actor = { ...walker(pts, WALK), farmerIdx: i, goal };
      if (left < 2 * actor.totalDist / WALK + 4) {
        trip.retry = 1;
        continue;
      }
      actors.push(actor);
      if (actors.length === 1 && !cozy(plan.siteId) && (day + id.length) % 3 === 0) {
        trip.pet = companion(parcel, petStates, actor, terrain);
      }
    }
  }
  if (actors.some((a) => left <= a.totalDist / WALK + 0.5)) trip.returning = true;
  for (const actor of actors) advance(actor, dt, trip.returning);
  const pet = trip.pet;
  if (pet) {
    const leader = actors[0];
    advance(pet, dt, trip.returning, Math.min(pet.limit, pet.leadIn + Math.max(0, leader.dist - 1.45)));
    const i = petStates?.findIndex((p) => p.petId === pet.petId);
    if (i >= 0) {
      const pose = sampleFarmerPath(pet.pts, pet.dist, !trip.returning, pet);
      const sit = pet.phase === 'visiting';
      petStates[i] = { ...pose, petId: pet.petId, headingRad: pose.screenHeading, outing: plan.id,
        state: sit ? 'sitting' : 'trotting', walkCycle: pet.dist * 4.7, strideAmp: sit ? 0 : 0.9,
        happyGlow: 0.8, visible: true, opacity: 1 };
    }
  }
  if (trip.returning && actors.every((a) => !a.dist) && !pet?.dist) {
    for (const a of actors) markLeisure(a.farmerIdx);
    sim.outingDetour = null;
  }
}

export function outingPose(trip, actor) {
  const { plan, returning } = trip;
  const { goal, phase, dist, pts } = actor;
  const visiting = phase === 'visiting';
  const moving = !visiting && !(returning && dist === 0);
  const pose = sampleFarmerPath(pts, dist, !returning, actor);
  if (visiting) {
    pose.screenHeading = goal.heading;
    pose.facing = Math.cos(goal.heading) >= 0 ? 1 : -1;
    pose.backView = Math.sin(goal.heading) < -0.58;
    pose.profileAmt = Math.abs(Math.cos(goal.heading));
  }
  return {
    ...pose, state: moving ? 'walking' : goal.bobber && visiting ? 'fishing' : 'weekend_break',
    speed: moving ? WALK : 0, walkCycle: (returning ? -dist : dist) * 4.5,
    strideAmp: moving ? 0.9 : 0, visible: true, opacity: 1, dwellProgress: visiting ? 0.5 : 0,
    ...(visiting && goal.bobber && { bobberPos: goal.bobber }),
    ...(goal.side && { benchSeat: goal.side, benchPhase: visiting ? 'sitting' : returning ? 'walk_from_bench' : 'walk_to_bench' }),
    outing: { siteId: plan.siteId, phase, activity: plan.activity, planId: plan.id, farmerIds: plan.farmerIds },
  };
}
