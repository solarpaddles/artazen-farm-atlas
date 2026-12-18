import { getWeekendPlan } from '../core/farmWeek.js';
import { getActiveCampfirePos, getActiveCiderStandPos, getActivePieBakerPos } from '../render/events.js';
import {
  evaluateParcelBarnAnimals, evaluateParcelPets, getParcelPetPoops,
} from '../render/fauna.js';
import {
  evaluateParcelFarmers, getActiveIceFishingHole, getActivePartyDanceBoost, getActivePetCuddles,
  getWeekendOuting, isFishingBreakActive, isIceSkatingActive, isNightSleepHour,
} from '../render/farmers.js';
import {
  evaluateParcelVillagers, getActiveVillagerPetCuddles, getLastWavingVillagerHints, picnicZones, squareDancers,
} from '../render/villagers.js';
import { evaluateNightBurglar } from '../render/burglar.js';

// Visitors respond to this tick's farmers. Farmers respond to the visitors they
// just saw. This breaks the cycle without advancing any actor a second time.
const previousVisits = new WeakMap();

export function evaluateFarmFrame(parcel, timeSec, options = {}) {
  const {
    season = 'summer', weather = 'clear', lighting = 'day', phenology, activeEvent,
    hour, worldHours = timeSec / 360, isFollower, forceSkating, forceFishing,
    forceSquareDance, forceSquareRomance, forceIceFishing, forceCampfire, forceStargaze,
  } = options;
  const nightSleep = !forceSkating && !forceFishing && !forceIceFishing && !forceSquareDance &&
    !forceSquareRomance && !forceCampfire && !forceStargaze && isNightSleepHour(hour, lighting);
  const skatingActive = !nightSleep && !forceIceFishing &&
    isIceSkatingActive(parcel, season, phenology, forceSkating, { timeSec, worldHours, weather });
  const fishingActive = !nightSleep && !skatingActive && !forceSquareDance && !forceSquareRomance &&
    isFishingBreakActive(parcel, season, weather, phenology, forceFishing);
  const barnAnimals = evaluateParcelBarnAnimals(parcel, timeSec, { weather, lighting, tempC: options.tempC });
  const last = previousVisits.get(parcel);
  const continuous = last && timeSec >= last.timeSec && timeSec - last.timeSec < 2;
  const guests = continuous ? last.villagers : [];
  const weekendPlan = getWeekendPlan(parcel, {
    worldHours, season, weather, crew: options.crewProfiles, relationships: options.relationshipGraph,
  });
  // Use the same reservation as a cuddle to pause a companion's roaming
  // clock. The outing supplies its actual pose and walks back to that clock.
  const companion = getWeekendOuting(parcel)?.pet;
  const petStates = evaluateParcelPets(parcel, timeSec, {
    activePetCuddles: [
      ...(getActivePetCuddles(parcel)?.values() || []),
      ...(continuous ? getActiveVillagerPetCuddles(parcel) : []),
      ...(companion ? [{ petId: companion.petId }] : []),
    ],
    nightSleep, worldHours, isFollower, ignoreStorage: options.ignoreStorage,
  });
  const petPoops = getParcelPetPoops(parcel, worldHours, options);
  const pieBakerPos = getActivePieBakerPos(parcel, activeEvent, timeSec)?.pos || null;
  const ciderStandPos = getActiveCiderStandPos(parcel, activeEvent);
  const burglarState = evaluateNightBurglar(parcel, timeSec, { ...options, nightSleep, worldHours });
  const square = squareDancers(guests);
  const farmerStates = evaluateParcelFarmers(parcel, timeSec, {
    ...options, worldHours, nightSleep, skatingActive, fishingActive, burglarState, weekendPlan,
    barnContext: barnAnimals, petStates, petPoops,
    campfirePos: getActiveCampfirePos(parcel, activeEvent),
    activePicnics: picnicZones(guests),
    squareDanceActive: square.active, occupiedSquareSpots: square.spots,
    villagerSquareDancerCount: guests.filter((v) => v.dancing).length,
    wavingVillagers: continuous ? getLastWavingVillagerHints(parcel) : [],
  });
  const farmerSquareDancers = farmerStates.filter(
    (st) => st?.visible && (st.state === 'dancing' || st.state === 'square_romance')
  ).length;
  const villagers = evaluateParcelVillagers(parcel, timeSec, {
    nightSleep, weather, season, farmerStates, petPoops, activeEvent, ciderStandPos,
    petStates: petStates.filter((p) => !p.outing),
    bakerPos: pieBakerPos, forceActivity: options.forceVisitorActivity,
    squareDanceBoost: getActivePartyDanceBoost(parcel, timeSec).active,
    ciderDanceBoost: square.ciderDanceBoost,
    squarePartyMode: farmerSquareDancers + square.spots.length >= 3,
    purchasedVisits: options.purchasedVisits, relationshipGraph: options.relationshipGraph,
  });
  for (const [i, st] of farmerStates.entries()) {
    if (!st || st.cycleIdx == null || !['carrying', 'stocking'].includes(st.workPhase)) continue;
    const id = parcel.farmers[i].id;
    if (options.finishedTrips?.get(id) === st.cycleIdx && options.pickedTrips?.get(id) !== st.cycleIdx) {
      st.carryingGood = null;
      st.handingOff = false;
    }
  }
  previousVisits.set(parcel, { timeSec, villagers });
  return {
    timeSec, worldHours, nightSleep, barnAnimals, farmerStates, petStates, petPoops, villagers,
    weekendPlan: getWeekendOuting(parcel)?.plan ?? weekendPlan,
    pieBakerPos, ciderStandPos, burglarState, farmerSquareDancers, skatingActive, fishingActive,
    activeIceHole: getActiveIceFishingHole(parcel, timeSec, { season, worldHours }),
  };
}

const sharedTime = new WeakMap();

// A passing wave isn't a friendship milestone. Only a few seconds of
// overlapping leisure in the same place earns a memory, once per farm day.
export function recordSharedLeisure(parcel, frame, graph, dayKey, timeLabel) {
  if (!graph) return;
  const prior = sharedTime.get(parcel);
  const active = new Map();
  const now = frame.timeSec;
  for (const v of frame.villagers) {
    if (!v.sitting && !v.fishing && !v.dancing) continue;
    for (const [i, st] of frame.farmerStates.entries()) {
      if (!st?.visible || !st.pos) continue;
      const d = Math.hypot(st.pos[0] - v.pos[0], st.pos[1] - v.pos[1]);
      let kind;
      if (v.sitting && v.activity === 'bench' && st.benchPhase === 'sitting' && d < 2.5) kind = 'co_bench';
      if (v.fishing && st.state === 'fishing' && d < 4) kind = 'co_fish';
      if (v.dancing && st.state === 'dancing' && d < 4.5) kind = 'co_dance';
      if (!kind) continue;
      const farmer = parcel.farmers[i];
      const key = `${dayKey}:${farmer.id}:${v.visitKey}:${kind}`;
      const since = prior && now >= prior.at && now - prior.at < 1 ? prior.active.get(key) ?? now : now;
      if (now - since >= 2) {
        graph.recordVisitorSharedMoment({
          visitorCastId: v.villager.id, visitorName: v.villager.name, farmer, kind, dayKey, timeLabel,
        });
        active.set(key, Infinity);
      } else active.set(key, since);
    }
  }
  sharedTime.set(parcel, { at: now, active });
}
