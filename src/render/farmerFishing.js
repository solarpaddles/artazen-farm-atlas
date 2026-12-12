import { measurePolyline, sampleFarmerPath, standHandoff } from './farmerSchedule.js';

const WALK_SPEED = 1.48;
const CATCH_SEC = 1.6;

function walk(pts) {
  return { pts, seconds: measurePolyline(pts).totalDist / WALK_SPEED };
}

function deliveryRoute(parcel, routeTo, pickup, origin) {
  const stand = parcel.farmstand?.frontPoint || parcel.farmstand?.position || parcel.farmers[0].home;
  return { delivery: walk(routeTo(pickup, stand)), back: walk(routeTo(stand, origin)) };
}

// Ice fishers have already walked back over their tracks to dry ground.
// Join the ordinary delivery phase there without casting a second time.
export function iceCatchDelivery(parcel, routeTo, { pts, farmerIdx, cycleIdx }) {
  const origin = pts[0];
  return {
    farmerIdx, cycleIdx, timer: 0, out: { seconds: 0 }, fishDur: 0, dropDur: 5,
    ...deliveryRoute(parcel, routeTo, origin, origin),
  };
}

// Pick once, then walk from the *actual* boots to the bank, carry the catch to
// the stand and rejoin the paused errand. A change in mood can't move the bank.
export function startFishingTrips({ sim, parcel, cur, spots, profiles, available, routeTo, preview, fresh }) {
  const { farmers } = parcel;
  const ranked = farmers.map((_, i) => {
    const share = profiles?.[i]?.breakShare ?? 0.52;
    const angler = profiles?.[i]?.personality?.id === 'angler';
    const score = share + (angler ? 0.25 : 0) - (i === 0 ? 0.15 : 0);
    return { i, share, angler, score };
  }).filter(({ i }) => (fresh && preview) || available(i)).sort((a, b) => b.score - a.score);
  const trips = [];
  for (const { i, share, angler } of ranked) {
    if (trips.length && !preview && !(farmers.length >= 3 && angler)) continue;
    const spot = spots[trips.length];
    if (!spot || trips.length >= 2) break;
    const origin = sim.actualPos[i] || cur[i].pos;
    const out = walk(routeTo(origin, spot.bankPt));
    const fishDur = preview ? 9.5 : 11 + share * 3.5;
    const dropDur = preview ? 2.6 : Math.max(4.5, 16 - share * 10.5);
    trips.push({
      farmerIdx: i, cycleIdx: ++sim.fishingSeq, spotIndex: spot.spotIndex, spotId: spot.id,
      bobber: spot.bobberPt, out, fishDur, dropDur, preview,
      ...deliveryRoute(parcel, routeTo, spot.bankPt, origin),
      timer: fresh && preview ? Math.max(0, out.seconds - CATCH_SEC) : 0,
    });
  }
  return trips;
}

export function advanceFishingTrip(trip, dt, open) {
  const { out, delivery, back, fishDur, dropDur } = trip;
  if (!open && !trip.turnBack && trip.timer < out.seconds + fishDur - CATCH_SEC) {
    // Rain before the catch: retrace the outbound path. Once caught, finish delivery.
    trip.turnBack = true;
    trip.timer = Math.min(out.seconds, trip.timer);
  }
  trip.timer += trip.turnBack ? -dt : dt;
  return trip.turnBack ? trip.timer > 0
    : trip.timer < out.seconds + fishDur + delivery.seconds + dropDur + back.seconds;
}

export function fishingPose(trip, parcel, timeSec) {
  const { spotId, spotIndex, cycleIdx, bobber, out, delivery, back, fishDur, dropDur } = trip;
  const goods = {
    crateKind: 'fish', standGoodRole: 'fish', stationKind: 'fishing',
    legIdx: spotIndex, cycleIdx, handoffComplete: false,
  };
  const reservation = { fishingSpotId: spotId, fishingSpotIndex: spotIndex };
  const walking = (path, t, forward, fishingPhase) => ({
    ...sampleFarmerPath(path.pts, t * WALK_SPEED, forward),
    state: 'walking', fishingPhase, walkCycle: timeSec * 6.5, strideAmp: 0.9,
    speed: WALK_SPEED, visible: true, opacity: 1, dwellProgress: 0, carryingGood: null,
  });
  if (trip.turnBack) return walking(out, trip.timer, false, 'returning');
  if (trip.timer < out.seconds) {
    return { ...walking(out, trip.timer, true, 'walk_to_pond'), ...goods, ...reservation };
  }
  const casting = trip.timer - out.seconds;
  if (casting < fishDur) {
    const [x, y] = out.pts[out.pts.length - 1];
    const dx = bobber[0] - x;
    const dy = bobber[1] - y;
    const screenHeading = Math.atan2(0.5 * dx + 0.866 * dy, 0.866 * dx - 0.5 * dy);
    const catchingFish = casting >= fishDur - CATCH_SEC;
    return {
      ...goods, ...reservation, pos: [x, y, 0], screenHeading, headingRad: Math.atan2(dy, dx),
      facing: Math.cos(screenHeading) >= 0 ? 1 : -1, backView: Math.sin(screenHeading) < -0.52,
      profileAmt: Math.max(0, Math.min(1, (Math.abs(Math.cos(screenHeading)) - 0.25) / 0.58)),
      state: 'fishing', fishingPhase: 'fishing', bobberPos: bobber, fishCatchCycle: cycleIdx,
      nibbling: !catchingFish && casting >= fishDur - 3.1, catchingFish,
      fishPhase: catchingFish ? 1 - (fishDur - casting) / CATCH_SEC : 0,
      isBridge: false, walkCycle: 0, strideAmp: 0, speed: 0, visible: true, opacity: 1,
      carryingGood: null, dwellProgress: casting / fishDur,
    };
  }
  const carrying = casting - fishDur;
  if (carrying < delivery.seconds) {
    return { ...walking(delivery, carrying, true, 'walk_to_stand'), ...goods, carryingGood: 'fish' };
  }
  const stocking = carrying - delivery.seconds;
  if (stocking < dropDur) {
    const pts = delivery.pts;
    const anchor = { pos: pts[pts.length - 1].slice(0, 3) };
    return {
      ...standHandoff(parcel, anchor, stocking / dropDur, timeSec, goods, pts[pts.length - 2]),
      fishingPhase: 'stocking_fish', workPhase: 'stocking_fish', fishDeliveryCycle: cycleIdx,
    };
  }
  return walking(back, stocking - dropDur, true, 'returning');
}
