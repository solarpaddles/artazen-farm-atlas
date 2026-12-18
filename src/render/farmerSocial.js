import { createRng } from '../core/prng.js';
import { canPauseForBreak } from './farmerSchedule.js';

// Keep the two actors on one clock, including the moments with distinct hand poses.
const BEATS = {
  chat:        { state: 'chatting',    seconds: 4.0, walking: 5.6 },
  joke:        { state: 'joking',      seconds: 3.6, walking: 5.2 },
  kiss:        { state: 'kissing',     seconds: 3.8 },
  flirt:       { state: 'flirting',    seconds: 3.8 },
  apologize:   { state: 'apologizing', seconds: 4.2 },
  comfort:     { state: 'comforting',  seconds: 4.4 },
  soft_spat:   { state: 'soft_spat',   seconds: 3.5 },
  chore_help:  { state: 'chatting',    seconds: 4.6 },
  snack_share: { state: 'chatting',    seconds: 3.9 },
};

export const HELLO_RADIUS = 1.72;
export const PASS_HELLO_RANGE = 2.85;
const PASS_HELLO_EXIT = 3.45;
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const midpoint = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0];
const feet = (sim, cur, i) => {
  const [x, y] = sim.actualPos[i] || cur[i].pos;
  return [x, y, cur[i].pos[2] || 0];
};
const addressedTo = (hint, farmer, i) => hint.wavingAtFarmerId
  ? hint.wavingAtFarmerId === farmer.id
  : !(Number.isInteger(hint.wavingAtFarmerIdx) && hint.wavingAtFarmerIdx >= 0 && hint.wavingAtFarmerIdx !== i);

/** Answer one real nearby wave. A visitor explicitly waving at someone else is never redirected. */
export function stepVisitorGreeting({ sim, farmers, cur, options, dt, timeSec, available, clearLine }) {
  const hints = options.wavingVillagers || [];
  const active = sim.visitorGreeting;
  if (active) {
    const i = active.farmerIdx;
    active.timer += dt;
    const hint = !options.isFollower && hints.find((w) => w?.villagerId === active.visitorId &&
      (!active.visitKey || active.visitKey === w.visitKey));
    if (hint?.pos) active.pos = [...hint.pos];
    const here = feet(sim, cur, i);
    if (active.timer >= active.dur || !canPauseForBreak(cur[i]) ||
        (hint && (!addressedTo(hint, farmers[i], i) || hint.isBridge || hint.visible === false)) ||
        distance(here, active.pos) > HELLO_RADIUS || !clearLine(here, active.pos)) {
      sim.visitorGreeting = null;
    }
    return null;
  }
  if (options.isFollower || !hints.length || timeSec < sim.nextGreetingAt) return null;
  let best = null;
  for (let i = 0; i < farmers.length; i++) {
    if (timeSec < sim.visitorGreetCooldown[i] || !available(i)) continue;
    const here = feet(sim, cur, i);
    for (const w of hints) {
      if (!w?.waving || !w.villagerId || !w.pos || w.isBridge || w.visible === false) continue;
      if (!addressedTo(w, farmers[i], i)) continue;
      const d = distance(here, w.pos);
      if (d > HELLO_RADIUS || !clearLine(here, w.pos)) continue;
      const familiarity = options.relationshipGraph?.getVisitorFamiliarity?.(w.villagerId, farmers[i].id) || 0;
      const score = d - familiarity * 0.85;
      if (!best || score < best.score) best = { score, w, i, here, familiarity };
    }
  }
  if (!best) return null;
  const { w, i, here, familiarity } = best;
  sim.visitorGreetSeq++;
  sim.visitorGreetCooldown[i] = timeSec + 52 - familiarity * 12;
  sim.nextGreetingAt = timeSec + 6;
  sim.lastLeisureAt[i] = timeSec;
  const event = {
    seq: sim.visitorGreetSeq, farmerIdx: i, visitorId: w.villagerId,
    visitorName: w.villagerName || 'Visitor', visitKey: w.visitKey, midpoint: midpoint(here, w.pos), familiarity,
  };
  sim.visitorGreeting = {
    ...event, pos: [...w.pos], timer: 0, dur: 0.8 + familiarity * 0.65,
  };
  return event;
}

function temperament(a, b) {
  return {
    tellerHumor: (a?.temperament?.funny ?? 50) / 100,
    listenerHumor: (b?.temperament?.funny ?? 50) / 100,
    tellerShy: (a?.temperament?.shy ?? 50) / 100,
    listenerShy: (b?.temperament?.shy ?? 50) / 100,
    tellerMoodNudge: a?.behavior?.talk || 0,
    listenerMoodNudge: b?.behavior?.talk || 0,
    tellerJokeNudge: a?.behavior?.joke || 0,
    listenerJokeNudge: b?.behavior?.joke || 0,
    tellerRomanceNudge: a?.behavior?.romance || 0,
    listenerRomanceNudge: b?.behavior?.romance || 0,
    tellerHappiness: a?.happiness ?? 55,
    listenerHappiness: b?.happiness ?? 55,
  };
}

/** Roll once per encounter, not once per animation frame while two people pass. */
export function startSocialPair({ sim, parcel, cur, ahead, options, timeSec, festive, available, clearLine }) {
  const { farmers, seed } = parcel;
  const { relationshipGraph: graph, forceSocial, forceDrama, crewProfiles } = options;
  const forced = forceSocial || forceDrama;
  if (options.isFollower || farmers.length < 2 || (!forced && timeSec < sim.nextSocialAt)) return null;
  const eligible = (i) => available(i) && (forced || timeSec >= sim.socialCooldownUntil[i]);
  const hour = options.hour ?? (Number.isFinite(options.worldHours) ? options.worldHours % 24 : 12);
  let pair = null;
  for (let i = 0; i < farmers.length; i++) {
    if (!eligible(i)) continue;
    for (let j = i + 1; j < farmers.length; j++) {
      if (!eligible(j)) continue;
      const a = feet(sim, cur, i);
      const b = feet(sim, cur, j);
      const d = distance(a, b);
      if (d < 0.78 || d > (forceDrama ? 14 : forceSocial ? 4.8 : 2.7)) continue;
      if (!forceDrama && !clearLine(a, b)) continue;
      const routine = graph?.getFriendRoutine?.(farmers[i].id, farmers[j].id);
      const rel = graph?.getPair?.(farmers[i].id, farmers[j].id);
      const teaTime = routine && Math.abs(routine.hour - hour) <= 0.85;
      const crush = rel?.stage === 'one_sided_crush';
      const tense = rel?.betrayed || Math.min(rel?.aToB, rel?.bToA) < 0;
      const score = d + (tense ? 0.6 : teaTime ? -1.2 : routine ? -0.7 : crush ? -0.45 : 0);
      if (!pair || score < pair.score) pair = { i, j, a, b, d, routine, teaTime, crush, rel, score };
    }
  }
  if (!pair) return null;
  let { i, j, a, b } = pair;
  // Let the smitten farmer speak first, and the happier friend offer help.
  const { rel, routine, crush, teaTime } = pair;
  const isSmitten = crush && (rel.aRomance > rel.bRomance ? rel.aId : rel.bId) === farmers[j].id;
  const needsHelp = routine && (crewProfiles?.[i]?.happiness ?? 55) <= 42 &&
    (crewProfiles?.[j]?.happiness ?? 55) > 42;
  if (!forced && (isSmitten || needsHelp)) {
    [i, j] = [j, i];
    [a, b] = [b, a];
  }
  sim.socialAttempt++;
  const rng = createRng(`${seed}:${farmers[i].id}:${farmers[j].id}:hello:${sim.socialAttempt}`);
  const traits = temperament(crewProfiles?.[i], crewProfiles?.[j]);
  const lingering = (hour >= 11 && hour < 14) || (hour >= 16 && hour < 20);
  const hourBias = lingering ? 0.16 : hour >= 20 || hour < 6 ? -0.12 : hour < 9 ? -0.06 : 0;
  const chance = 0.55 + traits.tellerMoodNudge + traits.listenerMoodNudge * 0.5
    - traits.tellerShy * 0.28 - traits.listenerShy * 0.16 + hourBias
    + (teaTime ? 0.32 : routine ? 0.18 : crush ? 0.12 : 0) + (festive ? 0.22 : 0);
  sim.nextSocialAt = timeSec + rng.range(6, 10);
  if (!forced && rng() > Math.max(0.18, Math.min(0.96, chance))) return null;
  const preview = forceDrama === 'heartbreak' ? 'kiss' : forceDrama;
  let kind = BEATS[preview] ? preview : graph?.pickInteractionKind?.(farmers[i].id, farmers[j].id, rng(), traits) || 'chat';
  if (kind === 'avoid') return null;
  // Don't pass a snack or lend a hand across a wide lane.
  if (!forced && pair.d > 2.05 && (kind === 'snack_share' || kind === 'chore_help')) kind = 'chat';
  const beat = BEATS[kind] || BEATS.chat;
  const ambulatory = Boolean(!forced && beat.walking && [i, j].every((k) =>
    cur[k].state === 'walking' && ahead[k].state === 'walking' && canPauseForBreak(ahead[k])
  ) && distance(ahead[i].pos, ahead[j].pos) < 3.1);
  return {
    seq: ++sim.socialSeq, idxA: i, idxB: j, kind, posA: a, posB: b, timer: 0, ambulatory, festive,
    dur: ambulatory ? beat.walking : beat.seconds, witnessIdxs: [], ...traits,
  };
}

export function advanceSocialPair(sim, cur, ahead, dt) {
  const sp = sim.socialPair;
  sp.timer += dt;
  if (!sp.ambulatory) return;
  sp.posA = feet(sim, cur, sp.idxA);
  sp.posB = feet(sim, cur, sp.idxB);
  if (distance(sp.posA, sp.posB) > 3.5 || [sp.idxA, sp.idxB].some((i) =>
    !canPauseForBreak(cur[i]) || !canPauseForBreak(ahead[i]) || ahead[i].state !== 'walking'
  )) sp.timer = sp.dur;
}

export function finishSocialPair(sim, timeSec, festive) {
  const sp = sim.socialPair;
  if (sp.timer < sp.dur) return null;
  const rng = createRng(`rest:${sp.idxA}:${sp.idxB}:${sp.seq}`);
  for (const i of [sp.idxA, sp.idxB]) {
    sim.socialCooldownUntil[i] = timeSec + (festive ? rng.range(15, 24) : rng.range(25, 40));
    sim.lastLeisureAt[i] = timeSec;
  }
  sim.nextSocialAt = timeSec + (festive ? 5 : 8);
  sim.socialPair = null;
  return { ...sp, midpoint: midpoint(sp.posA, sp.posB) };
}

const canPassHello = (st) => Boolean(
  st?.visible && !st.indoors && (st.opacity ?? 1) > 0.18 &&
  !st.handingOff &&
  (st.state === 'walking' || st.state === 'tending' || st.state === 'harvesting' ||
    st.state === 'barn_chores' || st.state === 'feeding_chickens' || st.state === 'yielding')
);

const stillPresent = (st) => Boolean(st?.visible && !st.indoors && (st.opacity ?? 1) > 0.18);
const canWalkChat = (st) => canPauseForBreak(st) && st.state === 'walking' && !st.socialCompleted;

const pairKey = (i, j) => (i < j ? `${i}:${j}` : `${j}:${i}`);

/** Close pass-bys: a short wave/hello, often enough to notice, never every crossing. */
export function stepPassingHello({ sim, farmers, cur, options, dt, timeSec, festive, blocked, clearLine }) {
  if (!sim.passingNearPairs) sim.passingNearPairs = {};
  if (!Array.isArray(sim.passingHelloCooldownUntil) || sim.passingHelloCooldownUntil.length !== farmers.length) {
    sim.passingHelloCooldownUntil = farmers.map(() => 0);
  }
  const active = sim.passingHello;
  if (active) {
    active.timer += dt;
    const a = feet(sim, cur, active.idxA);
    const b = feet(sim, cur, active.idxB);
    const uninterrupted = [active.idxA, active.idxB].every(k => !blocked(k) && stillPresent(cur[k])) && clearLine(a, b);
    if (active.kind === 'passing_chat') {
      active.posA = a;
      active.posB = b;
      if (!canWalkChat(cur[active.idxA]) || !canWalkChat(cur[active.idxB])) active.kind = null;
    }
    if (
      active.timer >= active.dur ||
      distance(a, b) > PASS_HELLO_EXIT ||
      !uninterrupted
    ) {
      // A fleeting wave is not a remembered conversation. Only the leader
      // emits the completed beat, using the same sequence as stopped chats.
      if (uninterrupted && active.kind === 'passing_chat' && active.timer >= 1.2 && !options.isFollower) {
        cur[active.idxA].socialCompleted = {
          ...active, seq: ++sim.socialSeq, midpoint: midpoint(a, b), ambulatory: true,
        };
        for (const k of [active.idxA, active.idxB]) sim.socialCooldownUntil[k] = timeSec + 24;
      }
      sim.passingHello = null;
    }
  }

  const graph = options.relationshipGraph;
  for (let i = 0; i < farmers.length; i++) {
    for (let j = i + 1; j < farmers.length; j++) {
      const key = pairKey(i, j);
      const a = feet(sim, cur, i);
      const b = feet(sim, cur, j);
      const d = distance(a, b);
      if (d > PASS_HELLO_EXIT) {
        delete sim.passingNearPairs[key];
        continue;
      }
      if (d > PASS_HELLO_RANGE || !clearLine(a, b)) continue;
      if (sim.passingNearPairs[key] === 'done') continue;
      sim.passingNearPairs[key] = 'near';
      if (options.isFollower || sim.passingHello || timeSec < (sim.nextPassingHelloAt || 0)) continue;
      if (blocked(i) || blocked(j) || !canPassHello(cur[i]) || !canPassHello(cur[j])) continue;
      if (timeSec < sim.passingHelloCooldownUntil[i] || timeSec < sim.passingHelloCooldownUntil[j]) continue;

      // One roll per close pass. Waiting several seconds to retry misses most crossings.
      sim.passingHelloAttempt = (sim.passingHelloAttempt || 0) + 1;
      const rng = createRng(`${farmers[i].id}:${farmers[j].id}:pass-hello:${sim.passingHelloAttempt}`);
      const friends = Boolean(graph?.getFriendRoutine?.(farmers[i].id, farmers[j].id));
      const rel = graph?.getPair?.(farmers[i].id, farmers[j].id);
      const tense = rel?.betrayed || rel?.uneasy || Math.min(rel?.aToB, rel?.bToA) < 0;
      const shy = ((options.crewProfiles?.[i]?.temperament?.shy ?? 50) + (options.crewProfiles?.[j]?.temperament?.shy ?? 50)) / 200;
      const hour = options.hour ?? (Number.isFinite(options.worldHours) ? options.worldHours % 24 : 12);
      const hourBias = hour >= 20 || hour < 6 ? -0.1 : 0.04;
      const chance = 0.66 + (friends ? 0.12 : 0) + (festive ? 0.08 : 0) + hourBias - shy * 0.16;
      sim.passingNearPairs[key] = 'done';
      if (rng() > (tense ? 0.15 : Math.max(0.38, Math.min(0.84, chance)))) continue;

      const walkerI = cur[i].state === 'walking';
      const walkerJ = cur[j].state === 'walking';
      const waveI = walkerI || !walkerJ || rng() < 0.62;
      const waveJ = walkerJ ? rng() < 0.58 : rng() < 0.42;
      // Even two walkers headed to other appointments can speak without
      // stopping or abandoning their routes. Never interrupt a delivery.
      const chat = rel && !tense && !sim.socialPair && timeSec >= sim.nextSocialAt &&
        [i, j].every(k => canWalkChat(cur[k]) && timeSec >= sim.socialCooldownUntil[k]);
      sim.passingHelloSeq = (sim.passingHelloSeq || 0) + 1;
      const cool = rng.range(11, 16);
      sim.nextPassingHelloAt = timeSec + rng.range(1.8, 3.1);
      sim.passingHelloCooldownUntil[i] = timeSec + cool;
      sim.passingHelloCooldownUntil[j] = timeSec + cool * 0.92;
      sim.passingHello = {
        seq: sim.passingHelloSeq,
        kind: chat ? 'passing_chat' : null,
        idxA: i,
        idxB: j,
        waveA: waveI || !waveJ,
        waveB: waveJ || !waveI,
        posA: a,
        posB: b,
        timer: 0,
        dur: 2.45 + rng() * 0.4,
      };
    }
  }
  return sim.passingHello;
}

export function applyPassingHello(st, hello, i, otherPos) {
  if (!hello || (hello.idxA !== i && hello.idxB !== i) || !st) return st;
  const waving = (hello.idxA === i ? hello.waveA : hello.waveB) && !st.carryingGood;
  if (hello.kind === 'passing_chat') {
    return socialPose(hello, i, { ...st, waving, passingHello: true });
  }
  if (!otherPos) return waving ? { ...st, waving: true, passingHello: true } : { ...st, passingHello: true };
  const from = st.pos;
  const dx = otherPos[0] - from[0];
  const dy = otherPos[1] - from[1];
  const turn = Math.atan2(0.5 * dx + 0.866 * dy, 0.866 * dx - 0.5 * dy);
  const heading = st.screenHeading ?? turn;
  const diff = Math.atan2(Math.sin(turn - heading), Math.cos(turn - heading));
  const glance = Math.sin(Math.max(0, Math.min(1, hello.timer / hello.dur)) * Math.PI) * 0.42;
  return {
    ...st,
    waving: Boolean(waving),
    passingHello: true,
    screenHeading: heading + glance * diff,
  };
}

export function socialPose(sp, i, walkingState) {
  const socialLead = i === sp.idxA;
  const me = socialLead ? sp.posA : sp.posB;
  const other = socialLead ? sp.posB : sp.posA;
  const dx = other[0] - me[0];
  const dy = other[1] - me[1];
  const turn = Math.atan2(0.5 * dx + 0.866 * dy, 0.866 * dx - 0.5 * dy);
  const socialProgress = Math.max(0, Math.min(1, sp.timer / sp.dur));
  const common = {
    state: (BEATS[sp.kind] || BEATS.chat).state,
    socialPartnerPos: [...other], socialKind: sp.kind, socialSeq: sp.seq, socialLead, socialProgress,
    moodExpress: sp.kind === 'soft_spat' ? 'angry' : null,
  };
  if (walkingState) {
    // Brief glance on the shortest arc; keep both strides and avoid a full backwards turn.
    const heading = walkingState.screenHeading ?? turn;
    const diff = Math.atan2(Math.sin(turn - heading), Math.cos(turn - heading));
    const glance = Math.sin(socialProgress * Math.PI) * 0.35;
    return { ...walkingState, ...common, walkChat: true, screenHeading: heading + glance * diff };
  }
  return {
    ...common, pos: [...me], screenHeading: turn, facing: Math.cos(turn) >= -0.02 ? 1 : -1,
    backView: Math.sin(turn) < -0.58,
    profileAmt: Math.max(0, Math.min(1, (Math.abs(Math.cos(turn)) - 0.35) / 0.55)),
    isBridge: false, walkCycle: 0, strideAmp: 0, speed: 0, visible: true, opacity: 1,
  };
}
