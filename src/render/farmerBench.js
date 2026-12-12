import { hashSeed } from '../core/prng.js';
import { measurePolyline, sampleFarmerPath } from './farmerSchedule.js';

const BENCH = { speed: 1.28, relaxAfter: 3.2, togetherAfter: 2.8, leaveGap: 3 };

function usualFriends(choices, farmers, options, previousDays, existing) {
  const graph = options.relationshipGraph;
  if (!graph?.getFriendRoutine || options.forceCoupleBench) return null;
  const { worldHours } = options;
  const hour = options.hour ?? (Number.isFinite(worldHours) ? worldHours % 24 : null);
  const day = Number.isFinite(worldHours)
    ? `${Math.floor(worldHours / 8760)}:${Math.floor(worldHours / 24) % 365 + 1}`
    : `${options.year ?? 0}:${options.dayOfYear ?? 0}`;
  let best = null;
  for (let i = 0; i < (existing ? 1 : choices.length); i++) {
    for (const b of choices.slice(i + 1)) {
      const a = choices[i];
      const idA = farmers[a.idx].id;
      const idB = farmers[b.idx].id;
      const routine = graph.getFriendRoutine(idA, idB);
      if (!routine || previousDays?.[routine.key] === day) continue;
      if (hour != null && Math.abs(hour - routine.hour) > 0.85) continue;
      const rel = graph.getPair(idA, idB);
      if (rel.lastFriendBreakDay === day) continue;
      // Long-standing pairs have first pick, but neither farmer is pulled off the job.
      const score = (rel.affinity || 0) + Math.min(10, rel.daysShared || 0) - (a.score + b.score) * 0.25;
      if (!best || score > best.score) {
        // Keep their usual sides on return visits unless someone is already seated.
        const [left, right] = existing || idA < idB ? [a, b] : [b, a];
        best = { a: left, b: right, score, routine: { ...routine, day } };
      }
    }
  }
  return best;
}

function routeToSeat(choice, side, bench, routeTo) {
  const left = side === 'left';
  const land = routeTo(choice.pos, left ? bench.approachLeftPt : bench.approachRightPt);
  const pts = [...land, ...(left ? bench.deckEntryLeftPts : bench.deckEntryRightPts)];
  return {
    farmerIdx: choice.idx, side, seatPt: left ? bench.seatLeftPt : bench.seatRightPt,
    pts, approachDist: measurePolyline(land).totalDist, totalDist: measurePolyline(pts).totalDist,
    phase: 'to_bench', dist: 0, sitTimer: 0, countedRelax: false,
  };
}

/** Reserve the path and seat together. A late joiner never moves the seated farmer. */
export function planBenchVisit({ existing, bench, choices, claims, farmers, options, previousDays, routeTo, friendsOnly }) {
  if (!choices.length) return null;
  const free = ['left', 'right'].filter((side) => !claims.has(side) && side !== existing?.side);
  if (!free.length) return null;
  const group = existing ? [{ idx: existing.farmerIdx, score: 0 }, ...choices] : choices;
  const friends = usualFriends(group, farmers, options, previousDays, existing);
  if (friendsOnly && !friends) return null;
  const first = friends?.a || group[0];
  const candidates = group.filter((c) => c.idx !== first.idx);
  const dateId = !friends && options.relationshipGraph?.findBenchDatePartner?.(
    farmers[first.idx].id, candidates.map((c) => farmers[c.idx].id)
  );
  const second = friends?.b || candidates.find((c) => farmers[c.idx].id === dateId)
    || (options.forceCoupleBench && candidates[0]);
  if ((options.forceCoupleBench || existing) && !second) return null;
  if (!existing && second && free.length < 2) return null;

  const reading = hashSeed(`${farmers[first.idx].id}:book:${first.visits}`) % 3 === 0;
  const activity = friends ? 'friends' : second ? 'date' : reading ? 'reading' : 'relaxing';
  const sitDur = existing?.sitDur ?? (activity === 'reading' ? 13.5 : 11) + first.breakShare * 4.5;
  const primary = existing || routeToSeat(first, free.shift(), bench, routeTo);
  const partner = second ? routeToSeat(second, free[0], bench, routeTo) : null;
  return {
    ...primary, sitDur, bench, activity, routine: friends?.routine || null, countedDate: false,
    partner: partner ? { ...partner, sitDur } : null,
  };
}

export function advanceBench(visit, dt, { allowed = true, hold = false, lag = [], feet = [], counts = [] } = {}) {
  const partner = visit.partner;
  const actors = partner ? [visit, partner] : [visit];
  for (const actor of actors) {
    const i = actor.farmerIdx;
    const returning = actor === partner && visit.phase === 'from_bench';
    actor.lagTimer = lag[i] > 0.65 ? (actor.lagTimer || 0) + dt : 0;
    const waiting = actor.lagTimer > 0 && actor.lagTimer < 1.6;
    if (actor.phase === 'to_bench') {
      if (!allowed || returning) {
        actor.phase = 'from_bench';
      } else if (!waiting) {
        actor.dist = Math.min(actor.totalDist, actor.dist + BENCH.speed * dt);
        if (actor.dist < actor.totalDist) continue;
        const pos = feet[i];
        if (pos && Math.hypot(pos[0] - actor.seatPt[0], pos[1] - actor.seatPt[1]) > 1.05) {
          actor.stuckTimer = (actor.stuckTimer || 0) + dt;
          if (actor.stuckTimer > 2) actor.phase = 'from_bench';
        } else {
          actor.phase = 'sitting';
          actor.sitTimer = 0;
        }
      }
    } else if (actor.phase === 'sitting') {
      actor.sitTimer += dt;
      if (!actor.countedRelax && actor.sitTimer >= BENCH.relaxAfter) {
        actor.countedRelax = true;
        counts[i] = (counts[i] || 0) + 1;
      }
      if (returning) actor.leaveWait = (actor.leaveWait || 0) + dt;
      // Count their pause from the *later* arrival, then let the second person leave a little later.
      const sharedTime = partner && partner.phase !== 'from_bench'
        ? Math.min(visit.sitTimer, partner.sitTimer) : visit.sitTimer;
      const leaving = actor === partner ? actor.leaveWait >= BENCH.leaveGap : sharedTime >= visit.sitDur;
      if (!allowed || (!hold && leaving)) actor.phase = 'from_bench';
    } else if (actor.phase === 'from_bench' && !waiting) {
      const next = Math.max(0, actor.dist - BENCH.speed * dt * (actor === partner ? 0.9 : 1));
      if (returning && visit.dist > 0) {
        const a = sampleFarmerPath(visit.pts, visit.dist, false).pos;
        const b = sampleFarmerPath(actor.pts, next, false).pos;
        if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.35) continue;
      }
      actor.dist = next;
    }
  }
  return {
    done: actors.every((a) => a.phase === 'from_bench' && a.dist <= 0),
    together: Boolean(partner && !visit.countedDate &&
      actors.every((a) => a.phase === 'sitting' && a.sitTimer >= BENCH.togetherAfter)),
  };
}

export function benchPose(visit, i, relaxCycle, timeSec, phase) {
  const primary = visit.farmerIdx === i;
  const actor = primary ? visit : visit.partner;
  const base = {
    benchSeat: actor.side, benchDockPos: visit.bench.origin, benchRelaxCycle: relaxCycle,
    visible: true, opacity: 1,
  };
  if (actor.phase !== 'sitting') {
    const forward = actor.phase === 'to_bench';
    return {
      ...base, ...sampleFarmerPath(actor.pts, actor.dist, forward),
      onBenchDeck: false, walkCycle: timeSec * 6.2 + phase * 12, strideAmp: 0.88,
      speed: BENCH.speed, state: 'walking', benchPhase: forward ? 'walk_to_bench' : 'walk_from_bench',
      dwellProgress: 0,
    };
  }
  const other = primary ? visit.partner : visit;
  const together = other?.phase === 'sitting';
  const activity = together ? (visit.activity === 'friends' ? 'friends' : 'date')
    : visit.activity === 'reading' ? 'reading' : 'relaxing';
  const { facing, backView, profileAmt, screenHeading } = visit.bench;
  return {
    ...base, pos: [...actor.seatPt], facing, backView, profileAmt, screenHeading,
    isBridge: false, onBenchDeck: true, walkCycle: 0, strideAmp: 0, speed: 0,
    state: activity === 'date' ? 'bench_date' : activity === 'reading' ? 'bench_reading' : 'bench_relaxing',
    benchActivity: activity, benchPhase: 'sitting', benchDateLead: activity === 'date' && primary,
    benchPartnerPos: together ? [...other.seatPt] : null,
    happyGlow: activity === 'friends' ? 0.45 : 0,
    dwellProgress: Math.min(1, actor.sitTimer / Math.max(1, visit.sitDur)),
  };
}
