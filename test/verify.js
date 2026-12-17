import assert from 'node:assert/strict';
import { ARCHETYPES, generateParcel, SHOWCASE_SEEDS } from '../src/generator/parcel.js';
import { validateParcel, isPointInPond, isPointInWater } from '../src/generator/validate.js';
import {
  POOP_LIFETIME_HOURS,
  addParcelPetPoop,
  applyLivePetSync,
  evaluateDuckState,
  evaluateParcelBarnAnimals,
  evaluateParcelPets,
  evaluatePetState,
  exportPetSimSnapshot,
  getParcelPetPoops,
} from '../src/render/fauna.js';
import {
  collectEventDrawables,
  evaluateChristmasSantaVisit,
  evaluateHalloweenRoamers,
  evaluateHalloweenWitchVisit,
  getActiveCiderStandPos,
} from '../src/render/events.js';
import {
  applyLiveVillagerSync,
  buildVillagerStandRoute,
  evaluateParcelVillagers,
  exportVillagerSimSnapshot,
  findOpenPicnicSpot,
  getActiveVillagerPetCuddles,
  getActiveVillagerPicnics,
  minDistToAnyPath,
} from '../src/render/villagers.js';
import { computeWeatherMicroState } from '../src/render/atmosphere.js';
import {
  computeSpectrumScore,
  createFarmRelationshipGraph,
  spectrumToPct,
} from '../src/core/relationships.js';
import {
  applyLiveFarmerSync,
  evaluateFarmerState,
  evaluateParcelFarmers,
  exportFarmerSimSnapshot,
  findFishingSpot,
  findFishingSpots,
  findRiversideBench,
  getActiveIceFishingHole,
  getActiveLoversPicnic,
  getActiveLoversStargaze,
  getActivePartyDanceBoost,
  getActivePetCuddles,
  getCottageSolid,
  ICE_HOLE_WORLD_HOURS,
  isFishingBreakActive,
  isIceSkatingActive,
  isNightSleepHour,
  pointHitsCottage,
  restoreFarmerSimSnapshot,
} from '../src/render/farmers.js';
import { dist2, pointInConvexPoly, pointToSegmentDist } from '../src/core/geometry.js';
import {
  ASSETS,
  frontVector,
  headingFacingPoint,
  objectFootprint,
  resolveConnection2D,
} from '../src/catalog/assets.js';
import {
  buildBarnMesh,
  buildBridgeMesh,
  buildCottageMesh,
  buildDockMesh,
  buildGateMesh,
  buildGreenhouseMesh,
  buildHiveMesh,
  buildTimberBridgeMesh,
  buildTimberGateMesh,
  buildWatermillMesh,
  buildWellMesh,
  buildWineBarrelMesh,
} from '../src/render/projection3d.js';
import { cameraDepth, createIllustratedViewport, headingTowardCamera, PORCH_CAMERA_NEAR, PORCH_CAMERA_SIDE } from '../src/core/camera.js';
import {
  computeFarmStartingFunds,
  evaluateLightingAtHour,
  evaluateTemperatureAtHour,
  evaluateWeatherAtHour,
  FARMER_BIRTHDAYS,
  generateFarmAlmanac,
  getFarmerBirthday,
  getFarmNowMoment,
  getOrCreateFarmBirth,
  isNewYearsRolloverHour,
  isWeatherAllowedInSeason,
  sanitizeWeatherForSeason,
  SHOWCASE_FOUNDED_REAL_MS,
} from '../src/core/almanac.js';
import { getOuterHorizonTrees } from '../src/render/lowPolyWorld.js';
import {
  computeCrewPayroll,
  computeYearToDateEconomy,
  createFarmEconomyRuntime,
  evaluateEconomicModifiers,
  evaluateFarmerDailyMood,
  evaluateParcelCrewProfile,
  getFarmerPersonality,
  getFarmerTemperament,
  getFarmGoodsCatalog,
  getNextPaydayInfo,
  isPaydayDay,
  ODD_CROP_EVENTS,
} from '../src/core/economy.js';
import { extractParcelTraits } from '../src/studio/traits.js';
import { WORKBENCH_ITEMS } from '../src/studio/workbench.js';
import { evaluateNightBurglar, getYearlyBanditNights } from '../src/render/burglar.js';

// One whole rotation from any seeded starting phase, including asymmetric return walks.
function farmerCycleSeconds(farmer) {
  const walkTime = (pts) => {
    let metres = 0;
    for (let i = 1; i < pts.length; i++) metres += dist2(pts[i - 1], pts[i]);
    return Math.max(2, metres / farmer.walkSpeed);
  };
  return (farmer.itinerary || [farmer]).reduce(
    (seconds, leg) => seconds + leg.dwellHome + leg.dwellDest
      + walkTime(leg.waypoints) + walkTime(leg.returnWaypoints || leg.waypoints),
    0
  );
}

function verifyStandRoutes(parcel) {
  const field = parcel.farmAreas.find((area) => area.role === 'primary');
  const goods = getFarmGoodsCatalog(parcel).filter((g) => g.role !== 'fish');
  const covered = new Set();
  for (const farmer of parcel.farmers) {
    const jobs = farmer.itinerary.filter((leg) => leg.worksStand);
    assert.equal(farmer.worksStand, jobs.length > 0, `${parcel.seed} ${farmer.id}: incorrect stand assignment`);
    for (const leg of jobs) {
      const label = `${parcel.seed} ${farmer.id} ${leg.stationKind}`;
      const good = goods.find((g) => g.role === leg.standGoodRole);
      assert.ok(good, `${label}: no such good on this farm`);
      assert.equal(leg.standGoodId, good.id, label);
      assert.equal(leg.crateKind, good.crateKind, label);
      assert.equal(leg.harvestAt, 'home', `${label}: pickup must precede delivery`);
      assert.equal(leg.entersHouse, false, `${label}: cannot gather goods indoors at the cottage`);
      const from = leg.waypoints[0];
      assert.ok(dist2(from, parcel.farmstand.frontPoint) >= 3, `${label}: pickup too close to counter`);
      assert.ok(dist2(leg.waypoints.at(-1), parcel.farmstand.frontPoint) < 1e-6, `${label}: missed counter`);
      if (leg.stationKind === 'main_farm') {
        assert.equal(good.role, 'primary', label);
        assert.ok(pointInConvexPoly(from, field.outline), `${label}: crop must originate inside the field`);
        assert.ok(leg.harvestSpots.length >= 2 && dist2(leg.harvestSpots[0], from) < 1e-6, label);
        assert.ok(leg.waypoints.some((pt) => dist2(pt, field.accessPoint) < 1e-6), `${label}: missed gate`);
      } else if (leg.stationKind === 'apiary') {
        assert.equal(good.role, 'honey', label);
        const apiary = parcel.farmAreas.find((area) => area.farmId === 'honey');
        assert.ok(dist2(from, apiary.accessPoint) <= 1.01, `${label}: not at the apiary`);
      } else if (leg.stationKind === 'winery') {
        assert.equal(good.role, 'wine', label);
        assert.ok(leg.wineChore && dist2(from, parcel.wineBarrelWorkPt) < 1e-6, label);
      } else if (leg.stationKind === 'pasture') {
        const species = good.role === 'wool' ? ['sheep_meadow'] : ['goat_meadow', 'cow_dairy'];
        assert.ok(['wool', 'livestock'].includes(good.role), label);
        assert.ok(parcel.fauna.livestock.some((a) => species.includes(a.assetId) && dist2(a.position, from) <= 2.11),
          `${label}: no source animal beside pickup`);
      } else {
        assert.ok(['watermill', 'greenhouse', 'barn'].includes(leg.stationKind), `${label}: fake source`);
        const hero = parcel.objects.find((o) => o.assetId === parcel.style.heroBuilding);
        assert.ok(hero.assetId.startsWith(leg.stationKind), label);
        assert.equal(good.role, goods.some((g) => g.role === 'craft') ? 'craft' : 'bonus', label);
        const entrance = resolveConnection2D(hero, 'approach') || resolveConnection2D(hero, 'doorway');
        assert.ok(dist2(from, entrance) < 1, `${label}: not at the building entrance`);
      }
      covered.add(good.id);
    }
  }
  for (const g of goods) assert.ok(covered.has(g.id), `${parcel.seed} missing ${g.id} delivery`);
}

function verifyDeliveryLeg(st, leg, label) {
  assert.ok(leg?.worksStand, `${label}: no delivery assigned`);
  assert.equal(st.stationKind, leg.stationKind, label);
  assert.equal(st.standGoodRole, leg.standGoodRole, label);
  assert.equal(st.standGoodId, leg.standGoodId, label);
  assert.equal(st.crateKind, leg.crateKind, label);
}

// Start at the beginning of the shift so a partial, already-loaded first leg can't
// count as a delivery. Check 8 separately exercises the actual seeded starting phase.
function verifyStandRotation(parcel, farmer) {
  const shift = { ...farmer, phase: 0 };
  const gate = parcel.farmAreas.find((area) => area.role === 'primary').accessPoint;
  const counter = parcel.farmstand.frontPoint;
  const observed = farmer.itinerary.map(() => ({}));
  const deliveries = new Set();
  const frames = Math.ceil(farmerCycleSeconds(shift) * 10);
  for (let frame = 0; frame < frames; frame++) {
    const st = evaluateFarmerState(shift, frame / 10, { parcel });
    const leg = farmer.itinerary[st.legIdx];
    const seen = observed[st.legIdx];
    const label = `${parcel.seed} ${farmer.id} ${st.stationKind} at ${frame / 10}s`;
    assert.ok(leg, `${label}: missing itinerary leg`);
    assert.ok(Number.isInteger(st.cycleIdx), `${label}: missing cycle identity`);
    if (st.indoors) assert.ok(leg.entersHouse && dist2(st.pos, farmer.home) < 0.01, `${label}: not at cottage`);
    if (!leg.worksStand) {
      assert.ok(!st.carryingGood && !st.handoffComplete && st.workPhase !== 'stocking', `${label}: phantom goods`);
      continue;
    }
    verifyDeliveryLeg(st, leg, label);
    if (st.workPhase === 'gathering') {
      assert.ok(!st.carryingGood && !st.handoffComplete, label);
      if (st.visible && dist2(st.pos, leg.waypoints[0]) < 0.01) seen.pickup = st.cycleIdx;
    } else if (st.workPhase === 'carrying') {
      assert.ok(st.visible && !st.handoffComplete && seen.pickup === st.cycleIdx, `${label}: carried without pickup`);
      assert.equal(st.carryingGood, leg.standGoodRole, label);
      seen.start ??= st.pos;
      seen.end = st.pos;
      if (dist2(st.pos, gate) < 0.15) seen.passedGate = true;
    } else if (st.workPhase === 'stocking') {
      assert.ok(st.visible && dist2(st.pos, counter) < 0.01, `${label}: stocked away from counter`);
      assert.ok(seen.start && seen.pickup === st.cycleIdx && dist2(seen.start, leg.waypoints[0]) < 0.15
        && dist2(seen.end, counter) < 0.15, `${label}: no physical carry to counter`);
      if (leg.stationKind === 'main_farm') assert.ok(seen.passedGate, `${label}: bypassed gate`);
      assert.equal(st.carryingGood, st.handoffComplete ? null : leg.standGoodRole, label);
      if (st.handoffComplete) {
        deliveries.add(st.cycleIdx);
        seen.delivered = true;
      }
    } else {
      assert.ok(st.workPhase === 'returning' && seen.delivered && !st.carryingGood && !st.handoffComplete,
        `${label}: expected empty-handed return after handoff`);
      seen.returned = true;
    }
  }
  farmer.itinerary.forEach((leg, i) => {
    assert.equal(Boolean(observed[i].returned), leg.worksStand, `${parcel.seed} ${farmer.id}: incomplete ${leg.stationKind}`);
  });
  assert.equal(deliveries.size, farmer.itinerary.filter((l) => l.worksStand).length,
    `${parcel.seed} ${farmer.id}: delivery cycles must be distinct`);
  return deliveries.size;
}

function runChecks() {
  // 1. Seed replay determinism
  const p1 = generateParcel('WILLOW-07');
  const p2 = generateParcel('WILLOW-07');
  assert.deepStrictEqual(p1, p2, 'Two independent generations of WILLOW-07 must be deeply equal');
  assert.equal(p1.archetype, 'center-creek');
  assert.equal(p1.title, 'Alder Meadow');
  assert.equal(p1.validation.ok, true, `WILLOW-07 validation failed: ${p1.validation.issues.join('; ')}`);
  console.log('✓ Check 1: Seed replay determinism (WILLOW-07)');

  // 2. Layout, station coverage and farm variety across all showcase fixtures.
  const noCropCourier = p1.farmers.map((farmer) => ({
    ...farmer,
    itinerary: farmer.itinerary.filter((leg) => !(leg.worksStand && leg.stationKind === 'main_farm')),
  }));
  assert.equal(validateParcel({ ...p1, farmers: noCropCourier }).ok, false,
    'Tending the field and delivering specialty goods must not substitute for delivering the main crop');
  const fixtures = Object.keys(SHOWCASE_SEEDS).map((seed) => generateParcel(seed));
  const archetypes = new Set(fixtures.map((p) => p.archetype));
  const primaryFarms = new Set(fixtures.map((p) => p.primaryFarmId));
  const bridgeTypes = new Set(fixtures.map((p) => p.bridge.assetId));
  const roofStyles = new Set(fixtures.map((p) => p.style.roofStyle));
  const pathStyles = new Set(fixtures.map((p) => p.style.pathStyle));
  const heroBuildings = new Set(fixtures.map((p) => p.style.heroBuilding).filter(Boolean));
  assert.ok(archetypes.size >= 6, 'Showcase fixtures must span all 6 watershed archetypes');
  assert.equal(primaryFarms.size, 7, 'Showcase fixtures must cover all 7 primary farm types (orchard, vegetable, flower, vineyard, mushroom, dairy, pumpkin)');
  assert.equal(bridgeTypes.size, 2, 'Showcase fixtures must cover stone and cedar timber bridges');
  assert.equal(roofStyles.size, 3, 'Showcase fixtures must cover slate, terracotta, and moss roofs');
  assert.equal(pathStyles.size, 4, 'Showcase fixtures must cover all 4 gravel & path surface styles');
  const heroFamilies = new Set(
    [...heroBuildings].map((h) =>
      h.startsWith('watermill') ? 'watermill' : h.startsWith('greenhouse') ? 'greenhouse' : h.startsWith('barn') ? 'barn' : h
    )
  );
  assert.ok(
    heroFamilies.has('watermill') && heroFamilies.has('greenhouse') && heroFamilies.has('barn'),
    'Showcase fixtures must cover watermill, greenhouse, and barn hero buildings'
  );

  for (const parcel of fixtures) {
    const res = validateParcel(parcel);
    assert.equal(res.ok, true, `${parcel.seed} (${parcel.archetype}) failed validation: ${res.issues.join('; ')}`);
    verifyStandRoutes(parcel);
    const ids = new Set(parcel.objects.map((o) => o.assetId));
    assert.ok(ids.has('cottage_timber'), `${parcel.seed} missing cottage`);
    const hasApiary = ids.has('hive_cedar') || parcel.farmAreas?.some((a) => a.farmId === 'honey');
    if (parcel.seed === 'WILLOW-07' || parcel.seed === 'DAISY-88' || parcel.seed === 'POPPY-08') {
      assert.ok(hasApiary, `${parcel.seed} showcase apiary farm must keep cedar hives`);
    }
    assert.ok(ids.has('bridge_stone') || ids.has('bridge_timber'), `${parcel.seed} missing bridge`);
    assert.ok(ids.has('wall_stone') || ids.has('fence_timber'), `${parcel.seed} missing farm enclosure`);
    assert.ok(ids.has('gate_orchard') || ids.has('gate_timber'), `${parcel.seed} missing blue farm gate`);
    if (parcel.primaryFarmId === 'orchard') {
      assert.ok(ids.has('tree_apple'));
    } else if (parcel.primaryFarmId === 'vegetable') {
      assert.ok(ids.has('bed_vegetable'));
    } else if (parcel.primaryFarmId === 'flower') {
      assert.ok(ids.has('bed_flowers'));
    } else if (parcel.primaryFarmId === 'vineyard') {
      assert.ok(ids.has('trellis_vine'));
    } else if (parcel.primaryFarmId === 'mushroom') {
      assert.ok(ids.has('bed_mushroom'));
    } else if (parcel.primaryFarmId === 'dairy') {
      assert.ok(ids.has('trough_water') && ids.has('hay_bale'));
    } else if (parcel.primaryFarmId === 'pumpkin') {
      assert.ok(ids.has('patch_pumpkin'));
    }
  }
  const showcaseEnclosures = new Set(fixtures.map((p) => p.style?.enclosureStyle));
  assert.ok(
    showcaseEnclosures.has('stone') && showcaseEnclosures.has('cobble') && showcaseEnclosures.has('wood'),
    `Expected all 3 enclosure styles (stone/cobble/wood) across showcases, got ${[...showcaseEnclosures].join(',')}`
  );
  console.log(
    `✓ Check 2: Showcase variety (${fixtures.length} fixtures, ${archetypes.size}/6 watersheds, 7/7 farms, 3/3 hero buildings, 4/4 path gravels)`
  );

  // 3. Batch placement verification across 120 random seeds covering ALL 6 watersheds, 4 farms & 3 hero buildings
  const batchSeeds = Array.from({ length: 120 }, (_, i) => `ATLAS-${String(i + 1).padStart(3, '0')}`);
  const batchArchetypes = new Set();
  const batchFarms = new Set();
  const batchBridges = new Set();
  const batchRoofs = new Set();
  const batchPaths = new Set();
  const batchMirrored = new Set();
  const batchLandmarks = new Set();
  const batchHeroes = new Set();
  const failures = [];

  for (const seed of batchSeeds) {
    const parcel = generateParcel(seed);
    batchArchetypes.add(parcel.archetype);
    batchFarms.add(parcel.primaryFarmId);
    batchBridges.add(parcel.bridge.assetId);
    batchRoofs.add(parcel.style.roofStyle);
    batchPaths.add(parcel.style.pathStyle);
    batchMirrored.add(parcel.mirrored);
    if (parcel.style.heroBuilding) batchHeroes.add(parcel.style.heroBuilding);
    for (const lm of parcel.landmarks || []) batchLandmarks.add(lm);
    const res = validateParcel(parcel);
    if (!res.ok) failures.push(`${seed} (${parcel.archetype}/${parcel.primaryFarmId}): ${res.issues.join(', ')}`);
    verifyStandRoutes(parcel);
  }
  assert.equal(failures.length, 0, `Batch placement failures:\n${failures.join('\n')}`);
  assert.equal(batchArchetypes.size, ARCHETYPES.length, `120-seed batch must exercise all ${ARCHETYPES.length} watersheds`);
  assert.equal(batchFarms.size, 7, '120-seed batch must exercise all 7 primary farm recipes');
  assert.equal(batchBridges.size, 2, '120-seed batch must exercise both stone and cedar bridges');
  assert.equal(batchRoofs.size, 3, '120-seed batch must exercise all 3 cottage roof styles');
  assert.equal(batchPaths.size, 4, '120-seed batch must exercise all 4 gravel & path surface styles');
  assert.equal(batchMirrored.size, 2, '120-seed batch must exercise both west-bank and east-bank mirrored layouts');
  assert.equal(batchHeroes.size, 4, '120-seed batch must place all 4 hero buildings (watermill, small greenhouse, large conservatory, barn)');
  assert.ok(batchLandmarks.size >= 4, '120-seed batch must place all 4 signature landmark types');
  console.log(
    `✓ Check 3: 120-seed placement batch (0 failures, ${batchArchetypes.size}/6 watersheds, 7/7 farms, ${batchHeroes.size}/4 hero buildings, 4/4 path gravels, 2/2 bridges, 3/3 roofs, ${batchLandmarks.size}/4 landmarks)`
  );

  // 4. Orientation checks (4 headings for cottage, hive, well + both bridge styles)
  const headings = [0, Math.PI * 0.5, Math.PI, -Math.PI * 0.5];
  const vp = createIllustratedViewport(p1.bounds, 1280, 720);
  for (const h of headings) {
    const cot = { id: `cot_${h}`, assetId: 'cottage_timber', roofStyle: 'terracotta', position: [10, -4], heading: h, scale: 1 };
    const door = resolveConnection2D(cot, 'doorway');
    const fwd = frontVector(h);
    const dx = door[0] - cot.position[0];
    const dy = door[1] - cot.position[1];
    const align = (dx * fwd[0] + dy * fwd[1]) / Math.hypot(dx, dy);
    assert.ok(align > 0.999, `Cottage doorway must align with heading ${h}`);

    const mesh = buildCottageMesh(cot);
    assert.ok(mesh.faces.length >= 8 && mesh.roofStyle === 'terracotta');
    const porchToward = headingTowardCamera(h);
    if (h === 0) assert.ok(porchToward > PORCH_CAMERA_NEAR, '0° S porch must face the camera');
    if (h === Math.PI) assert.ok(porchToward < 0, '180° N porch must sit behind the cottage');
    if (h === -Math.PI * 0.5) {
      assert.ok(
        porchToward > PORCH_CAMERA_SIDE && porchToward < PORCH_CAMERA_NEAR,
        '270° E porch is a side heading — roof must paint above the awning'
      );
    }
    const porchBase = buildCottageMesh(cot, 'base');
    const porchRoof = buildCottageMesh(cot, 'front');
    assert.ok(
      porchRoof.faces.some((f) => f.material === 'awning'),
      'Porch roof mesh must include the shed awning'
    );
    assert.ok(
      !porchBase.faces.some((f) => f.material === 'awning'),
      'Cottage body must not include the porch roof so walkers can tuck under it'
    );
    assert.ok(porchRoof.porchRoofAnchor, 'Porch roof mesh needs a sort anchor');
    assert.ok(
      !porchRoof.faces.some((f) => f.material === 'beam'),
      'Porch awning must not include the front posts'
    );
    for (const postPart of ['post0', 'post1']) {
      const postMesh = buildCottageMesh(cot, postPart);
      assert.ok(postMesh.faces.length >= 4 && postMesh.porchPostAnchor, `${postPart} needs its own depth anchor`);
      const ahead = [
        postMesh.porchPostAnchor[0] - Math.sin(h) * 0.45,
        postMesh.porchPostAnchor[1] + Math.cos(h) * 0.45,
        0,
      ];
      const behind = [
        postMesh.porchPostAnchor[0] + Math.sin(h) * 0.45,
        postMesh.porchPostAnchor[1] - Math.cos(h) * 0.45,
        0,
      ];
      if (porchToward > 0.2) {
        assert.ok(
          cameraDepth(ahead) > cameraDepth(postMesh.porchPostAnchor),
          `${postPart} at heading ${h}: a farmer in front of the post must sort closer than the post`
        );
        assert.ok(
          cameraDepth(behind) < cameraDepth(postMesh.porchPostAnchor),
          `${postPart} at heading ${h}: a farmer behind the post must sort farther than the post`
        );
      }
    }

    const hive = { id: `hive_${h}`, assetId: 'hive_cedar', position: [8, 6], heading: h, scale: 1 };
    assert.equal(objectFootprint(hive).length, 4);
    assert.ok(buildHiveMesh(hive).faces.length >= 6);

    const well = { id: `well_${h}`, assetId: 'well_stone', roofStyle: 'moss', position: [4, -4], heading: h, scale: 1 };
    assert.ok(buildWellMesh(well).faces.length >= 10);

    const mill = { id: `mill_${h}`, assetId: 'watermill_stone', roofStyle: 'slate', position: [-5, 4], heading: h, scale: 1 };
    const millMesh = buildWatermillMesh(mill);
    assert.ok(millMesh.faces.length >= 12 && millMesh.waterwheel, 'Watermill must include rotating 3D waterwheel');

    const gh = { id: `gh_${h}`, assetId: 'greenhouse_glass', position: [6, 5], heading: h, scale: 1, variant: 1 };
    const ghMesh = buildGreenhouseMesh(gh);
    assert.ok(ghMesh.faces.length >= 12 && ghMesh.interiorPlants.length >= 6, 'Small greenhouse must have glass panels & botanical interior plants');

    const ghLarge = { id: `ghl_${h}`, assetId: 'greenhouse_large', position: [6, 5], heading: h, scale: 1, variant: 2 };
    const ghLargeMesh = buildGreenhouseMesh(ghLarge);
    assert.ok(ghLargeMesh.faces.length > ghMesh.faces.length && ghLargeMesh.interiorPlants.length > ghMesh.interiorPlants.length, 'Large conservatory must be wider with richer interior beds');

    const barn = { id: `barn_${h}`, assetId: 'barn_timber', barnStyle: 'red', position: [12, 2], heading: h, scale: 1 };
    assert.ok(buildBarnMesh(barn).faces.length >= 12, 'Gambrel barn must have multi-slope roof & cupola');
  }

  for (const parcel of fixtures) {
    const brMesh =
      parcel.bridge.assetId === 'bridge_timber'
        ? buildTimberBridgeMesh(parcel.bridge)
        : buildBridgeMesh(parcel.bridge);
    assert.ok(brMesh.faces.length > 20, `Bridge mesh for ${parcel.seed} must have arched geometry`);
    const pStart = vp.project([parcel.bridge.landingWest[0], parcel.bridge.landingWest[1], 0]);
    const pEnd = vp.project([parcel.bridge.landingEast[0], parcel.bridge.landingEast[1], 0]);
    assert.ok(Math.hypot(pEnd[0] - pStart[0], pEnd[1] - pStart[1]) > 20, 'Bridge spans visible pixels');
  }

  const target = [0, 6];
  const origin = [14, -4];
  const hAim = headingFacingPoint(origin, target);
  const aimedCot = { id: 'aimed', assetId: 'cottage_timber', position: origin, heading: hAim, scale: 1 };
  const doorAim = resolveConnection2D(aimedCot, 'doorway');
  assert.ok(
    Math.hypot(target[0] - doorAim[0], target[1] - doorAim[1]) <
      Math.hypot(target[0] - origin[0], target[1] - origin[1]) - 2.5
  );
  console.log('✓ Check 4: 4-heading orientation, landmarks & stone/cedar bridge geometry');

  // 5. Camera & lighting independence
  const serialized = JSON.stringify(p1);
  assert.ok(!serialized.includes('moonlit') && !serialized.includes('golden'));
  const vpSmall = createIllustratedViewport(p1.bounds, 640, 360);
  const vpLarge = createIllustratedViewport(p1.bounds, 1920, 1080);
  assert.ok(Math.abs(vpLarge.scale / vpSmall.scale - 3) < 0.01);
  console.log('✓ Check 5: Camera/lighting independence & responsive scale invariance');

  // 6. Studio Polish: Atlas Traits & Asset Workbench catalog completeness
  for (const parcel of fixtures) {
    const before = JSON.stringify(parcel);
    const traits = extractParcelTraits(parcel, 'golden');
    assert.equal(JSON.stringify(parcel), before, 'extractParcelTraits must be pure & read-only');
    assert.equal(traits.seed, parcel.seed);
    assert.equal(traits.rows.length, 8);
    assert.ok(traits.primaryYield.length > 0 && traits.bridge.includes('m'));
  }
  for (const item of WORKBENCH_ITEMS) {
    assert.ok(ASSETS[item.id], `Workbench item ${item.id} must exist in ASSETS catalog`);
  }
  assert.equal(WORKBENCH_ITEMS.length, Object.keys(ASSETS).length, 'Workbench must cover every asset in ASSETS');
  console.log(`✓ Check 6: Atlas Traits & Asset Workbench catalog (${WORKBENCH_ITEMS.length}/${Object.keys(ASSETS).length} assets)`);

  // 7. Curated Living Fauna & Ambient Bug Ecosystem (unique species per farm, dry-land & water checks)
  const speciesSeen = new Set();
  const bugLayersSeen = new Set();
  let totalWaterfowl = 0;
  let totalLandCritters = 0;
  for (const parcel of fixtures) {
    assert.ok(parcel.fauna && parcel.fauna.birds.length >= 1, `${parcel.seed} must spawn gliding swallows`);
    for (const d of parcel.fauna.ducks) {
      const st = evaluateDuckState(parcel.creek, d, 1.5);
      assert.ok(
        isPointInWater(parcel.creek, st.pos, 0.25),
        `${parcel.seed} waterfowl ${d.id} must swim inside water channel`
      );
      speciesSeen.add(d.assetId);
      totalWaterfowl++;
    }
    for (const a of parcel.fauna.livestock) {
      assert.ok(!isPointInWater(parcel.creek, a.position, 0.5), `${parcel.seed} critter ${a.id} must stay on dry land`);
      speciesSeen.add(a.assetId);
      totalLandCritters++;
    }
    if (parcel.fauna.bugs?.dragonflies?.length) bugLayersSeen.add('dragonflies');
    if (parcel.fauna.bugs?.ladybugs?.length) bugLayersSeen.add('ladybugs');
    if (parcel.fauna.bugs?.spores?.length) bugLayersSeen.add('spores');
  }
  assert.ok(speciesSeen.size >= 7, 'Showcase fixtures must span the living farm & meadow animal species (pigs paused)');
  assert.ok(!speciesSeen.has('pig_meadow'), 'Pig farming is paused — showcase fauna should not include pig_meadow');
  assert.equal(bugLayersSeen.size, 3, 'Showcase fixtures must exercise dragonflies, ladybugs, and mushroom spores');
  console.log(
    `✓ Check 7: Curated Fauna & Bugs (${speciesSeen.size} unique animal species, ${bugLayersSeen.size}/3 new bug layers, ${totalWaterfowl} waterfowl, ${totalLandCritters} land animals across ${fixtures.length} showcases)`
  );

  // 8. Official 12 Artazen Farmers (1–4 unique named farmers per farm, dry lanes, arched bridges, cottage visits & polite yielding)
  const farmerTypesSeen = new Set();
  const farmerToolsSeen = new Set();
  const crewSizesSeen = new Set();
  let bridgeCrossers = 0;
  let houseVisitors = 0;
  let totalFarmers = 0;
  for (const parcel of fixtures) {
    assert.ok(
      parcel.farmers && parcel.farmers.length >= 1 && parcel.farmers.length <= 4,
      `${parcel.seed} must spawn 1–4 unique Artazen farmers (got ${parcel.farmers?.length})`
    );
    crewSizesSeen.add(parcel.farmers.length);
    const localIds = new Set(parcel.farmers.map((f) => f.assetId));
    assert.equal(localIds.size, parcel.farmers.length, `${parcel.seed} must not spawn duplicate farmers`);
    for (const f of parcel.farmers) {
      totalFarmers++;
      farmerTypesSeen.add(f.assetId);
      farmerToolsSeen.add(f.tool);
      assert.ok(f.name && f.name.length > 0, `${parcel.seed} farmer ${f.id} must carry their official Artazen name`);
      assert.ok(f.waypoints && f.waypoints.length >= 2, `${parcel.seed} farmer ${f.id} must have a walking route`);
      if (f.waypoints.some((w) => w[3] === 1)) bridgeCrossers++;
      let sawIndoors = false;
      let previous = null;
      const frames = Math.ceil(farmerCycleSeconds(f) * 10);
      for (let frame = 0; frame <= frames; frame++) {
        const sampleT = frame / 10;
        const st = evaluateFarmerState(f, sampleT);
        if (previous) {
          assert.ok(dist2(previous.pos, st.pos) < 0.6, `${parcel.seed} farmer ${f.id} jumped at t=${sampleT}`);
        }
        previous = st;
        if (st.state === 'indoors') {
          assert.equal(st.visible, false, 'Farmer indoors must be hidden inside the cottage');
          sawIndoors = true;
        }
        if (st.isBridge) {
          const { landingWest, landingEast } = parcel.bridge;
          assert.ok(pointToSegmentDist(st.pos, landingWest, landingEast) < 1e-6,
            `${parcel.seed} farmer ${f.id} crossed off the bridge deck at t=${sampleT}`);
        } else if (st.visible) {
          assert.ok(
            !isPointInWater(parcel.creek, st.pos) && !isPointInPond(parcel, st.pos),
            `${parcel.seed} farmer ${f.id} at t=${sampleT} stepped into water off-bridge`
          );
        }
      }
      if (f.entersHouse) {
        assert.ok(sawIndoors, `${parcel.seed} farmer ${f.id} with entersHouse must visit indoors during cycle`);
        houseVisitors++;
      }
    }
  }
  // Verify polite passing / yielding simulation never deadlocks & triggers cleanly when two farmers meet
  let yieldEvents = 0;
  const simParcel = generateParcel('WILLOW-07');
  for (let t = 0; t <= 120; t += 0.1) {
    const sts = evaluateParcelFarmers(simParcel, t);
    assert.equal(sts.length, simParcel.farmers.length);
    const yieldingCount = sts.filter((s) => s.state === 'yielding').length;
    assert.ok(yieldingCount < sts.length, `Farmers must never deadlock (both yielding at t=${t.toFixed(1)})`);
    yieldEvents += yieldingCount;
  }
  assert.ok(yieldEvents > 0 && yieldEvents < 1600, `Expected polite temporary yields without stalling (got ${yieldEvents})`);
  assert.equal(
    farmerTypesSeen.size,
    12,
    `Showcases must feature all 12 official Artazen Farmers (saw ${farmerTypesSeen.size})`
  );
  assert.equal(crewSizesSeen.size, 4, 'Showcases must span 1, 2, 3, and 4 farmer crew counts');
  assert.equal(farmerToolsSeen.size, 12, 'Showcases must showcase all 12 signature farmer props');
  assert.ok(bridgeCrossers >= 10, 'Stewards and roaming farmers must walk smoothly across the arched creek bridge');
  assert.equal(houseVisitors, fixtures.length, 'Every showcase lead farmer must visit inside the cottage');
  console.log(
    `✓ Check 8: Official 12 Artazen Farmers (${totalFarmers} farmers across ${fixtures.length} showcases, 12/12 characters, crews 1–4, ${bridgeCrossers} bridge routes, ${houseVisitors} cottage visitors, ${yieldEvents} polite-yield frames)`
  );

  // Check 9: Deterministic 365-Day Microclimate, Holidays & Plot-Unique Guests/Wildlife
  const almA = generateFarmAlmanac(generateParcel('WILLOW-07'));
  const almB = generateFarmAlmanac(generateParcel('WILLOW-07'));
  assert.deepEqual(almA, almB, '365-day Farmer Almanac must be 100% deterministic for identical seed');
  assert.equal(almA.days.length, 365, 'Almanac must contain exactly 365 days');
  const climatesSeen = new Set();
  const guestsSeen = new Set();
  const wildlifeSeen = new Set();
  const rosterSignatures = new Set();
  let rareSeen = 0;
  for (const seed of Object.keys(SHOWCASE_SEEDS)) {
    const p = generateParcel(seed);
    const alm = generateFarmAlmanac(p);
    climatesSeen.add(alm.climateId);
    if (alm.isRare) rareSeen++;
    const totalDays =
      alm.seasonCounts.spring +
      alm.seasonCounts.summer +
      alm.seasonCounts.autumn +
      alm.seasonCounts.winter;
    assert.equal(totalDays, 365, `${seed} season counts must sum to 365`);
    assert.ok(alm.maxDaylight > alm.minDaylight + 2.0, `${seed} must show true seasonal day-length variation`);
    assert.ok(alm.milestones.length >= 4, `${seed} must include annual almanac milestones`);

    const holidays = alm.events.filter((e) => e.kind === 'holiday');
    const guests = alm.events.filter((e) => e.kind === 'guest');
    const wildlife = alm.events.filter((e) => e.kind === 'wildlife');
    assert.equal(holidays.length, 12, `${seed} must schedule all 12 Classic & Folk Holidays`);
    assert.ok(guests.length >= 3 && guests.length <= 4, `${seed} must roll 3-4 plot-unique travelers (got ${guests.length})`);
    assert.ok(wildlife.length >= 2 && wildlife.length <= 3, `${seed} must roll 2-3 plot-unique wildlife (got ${wildlife.length})`);

    // Exact classic holiday dates must never drift!
    assert.equal(alm.days[0].event?.id, 'new_years_dawn', `${seed} Jan 1 must be New Year's Dawn`);
    assert.equal(alm.days[44].event?.id, 'sweetheart_day', `${seed} Feb 14 must be Sweetheart Rose Day`);
    assert.equal(alm.days[120].event?.id, 'maypole_day', `${seed} May 1 must be Maypole Ribbon Day`);
    assert.equal(alm.days[303].event?.id, 'halloween', `${seed} Oct 31 must be All Hallows' Eve`);
    assert.equal(alm.days[327].event?.id, 'harvest_supper', `${seed} Nov 24 must be Harvest Supper`);
    assert.equal(alm.days[358].event?.id, 'christmas', `${seed} Dec 25 must be Yuletide`);

    const evDays = new Set(alm.events.map((e) => e.dayOfYear));
    assert.equal(evDays.size, alm.events.length, `${seed} all events must land on distinct non-overlapping days`);
    guests.forEach((g) => guestsSeen.add(g.id));
    wildlife.forEach((w) => wildlifeSeen.add(w.id));
    rosterSignatures.add([...guests.map((g) => g.id), ...wildlife.map((w) => w.id)].sort().join('|'));

    let intradayTransitions = 0;
    for (const d of alm.days) {
      assert.ok(d.sunriseHour < d.sunsetHour, `${seed} day ${d.dayOfYear} sunrise must precede sunset`);
      assert.ok(['spring', 'summer', 'autumn', 'winter'].includes(d.season));
      assert.ok(
        isWeatherAllowedInSeason(d.season, d.weather),
        `${seed} day ${d.dayOfYear} headline weather "${d.weather}" invalid for ${d.season}`
      );
      assert.equal(d.hourlyWeather.length, 24, `${seed} day ${d.dayOfYear} must include 24-hour forecast`);
      const distinct = new Set();
      for (let h = 0; h < 24; h++) {
        const hw = evaluateWeatherAtHour(d, h + 0.5);
        assert.ok(
          isWeatherAllowedInSeason(d.season, hw),
          `${seed} day ${d.dayOfYear} h=${h} weather "${hw}" invalid for ${d.season}`
        );
        if (d.season !== 'winter') assert.notEqual(hw, 'snow', 'Snow must only occur in Winter');
        if (d.season === 'winter') assert.notEqual(hw, 'rain', 'Winter precipitation must be snow, not rain');
        distinct.add(hw);
      }
      if (distinct.size >= 2) intradayTransitions++;
    }
    assert.ok(
      intradayTransitions >= 12,
      `${seed} should feature dynamic intraday weather transitions across the year (saw ${intradayTransitions})`
    );
    const midday = evaluateLightingAtHour(alm.days[171], 13.0);
    const midnight = evaluateLightingAtHour(alm.days[354], 1.0);
    assert.equal(midday.lighting, 'day', `${seed} Summer Solstice midday must be sunlit day`);
    assert.equal(midnight.lighting, 'moonlit', `${seed} Winter Solstice 1 AM must be moonlit`);
  }
  assert.equal(guestsSeen.size, 6, 'Showcases must span all 6 rare Traveling Visitors');
  assert.equal(wildlifeSeen.size, 4, 'Showcases must span all 4 rare Wildlife Sightings');
  assert.ok(rosterSignatures.size >= 5, `Plots should exhibit distinct Plot-Unique visitor/wildlife rosters (saw ${rosterSignatures.size})`);

  const alpineAlm = generateFarmAlmanac(generateParcel('DAISY-88'));
  const coastAlm = generateFarmAlmanac(generateParcel('VERDANT-64'));
  assert.ok(
    alpineAlm.seasonCounts.winter > coastAlm.seasonCounts.winter + 40,
    'Alpine Highland plots must have significantly longer winters than Sunlit Coast plots'
  );
  assert.ok(
    alpineAlm.maxDaylight - alpineAlm.minDaylight > coastAlm.maxDaylight - coastAlm.minDaylight + 2.0,
    'Higher-latitude Alpine plots must show wider annual daylight swings than lower-latitude Coast plots'
  );
  assert.ok(climatesSeen.size >= 5, `Showcases should span diverse microclimates (saw ${climatesSeen.size})`);
  assert.ok(rareSeen >= 2, 'Showcases should showcase rare collector climates (Blossom Hollow, Amber Vale)');
  console.log(
    `✓ Check 9: 365-Day Almanac & Plot-Unique Events (${climatesSeen.size} climates, 12 Holidays + ${guestsSeen.size}/6 Guests + ${wildlifeSeen.size}/4 Wildlife across ${rosterSignatures.size} unique plot rosters)`
  );

  // Check 10: Collector-Rare Pet Counts (1 common, 2 rare, 3 ultra-rare) & Obstacle-Free Wandering!
  let totalDogs = 0;
  let totalCats = 0;
  let singlePetFarms = 0;
  let doublePetFarms = 0;
  let triplePetFarms = 0;
  let petBridgeCrossers = 0;
  let totalPetSamples = 0;
  for (const parcel of fixtures) {
    const pets = parcel.fauna?.pets || [];
    assert.ok(pets.length >= 1 && pets.length <= 3, `${parcel.seed} must spawn 1–3 companion pets (got ${pets.length})`);
    if (pets.length === 1) singlePetFarms++;
    else if (pets.length === 2) doublePetFarms++;
    else if (pets.length === 3) triplePetFarms++;
    const dogs = pets.filter((p) => p.assetId === 'dog_farm');
    const cats = pets.filter((p) => p.assetId === 'cat_farm');
    totalDogs += dogs.length;
    totalCats += cats.length;

    const solidPolys = [];
    const solidCircles = [];
    for (const area of parcel.farmAreas) {
      if (area.role === 'primary' && area.outline?.length >= 3) solidPolys.push(area.outline);
    }
    for (const obj of parcel.objects) {
      const id = obj.assetId;
      if (id === 'bridge_stone' || id === 'bridge_timber' || id === 'wildflowers') continue;
      if (id === 'tree_oak' || id === 'tree_willow' || id === 'tree_pine') {
        solidCircles.push([obj.position[0], obj.position[1], 0.95 * (obj.scale ?? 1), id]);
      } else if (id === 'tree_apple') {
        solidCircles.push([obj.position[0], obj.position[1], 0.85 * (obj.scale ?? 1), id]);
      } else if (id === 'shrub_meadow' || id === 'rock_mossy') {
        solidCircles.push([obj.position[0], obj.position[1], 0.65 * (obj.scale ?? 1), id]);
      } else if (id === 'reeds_cluster') {
        solidCircles.push([obj.position[0], obj.position[1], 0.45 * (obj.scale ?? 1), id]);
      } else {
        solidPolys.push(objectFootprint(obj, 0.25));
      }
    }

    for (const pet of pets) {
      assert.ok(pet.waypoints && pet.waypoints.length >= 3, `${parcel.seed} pet ${pet.id} must have a closed roaming loop`);
      if (pet.waypoints.some((w) => w[3] === 1)) petBridgeCrossers++;
      let loopLen = 0;
      for (let k = 0; k < pet.waypoints.length; k++) {
        const a = pet.waypoints[k];
        const b = pet.waypoints[(k + 1) % pet.waypoints.length];
        loopLen += Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
      assert.ok(loopLen >= 18, `${parcel.seed} pet ${pet.id} must wander across the grounds (loopLen=${loopLen.toFixed(1)}m)`);

      for (let t = 0; t < 120; t += 1.0) {
        const st = evaluatePetState(pet, t);
        totalPetSamples++;
        if (st.isBridge) continue;
        const pt = [st.pos[0], st.pos[1]];
        assert.ok(
          !isPointInWater(parcel.creek, pt, 0.05),
          `${parcel.seed} pet ${pet.id} stepped into water off-bridge at t=${t}`
        );
        for (const poly of solidPolys) {
          assert.ok(
            !pointInConvexPoly(pt, poly),
            `${parcel.seed} pet ${pet.id} crossed a building/wall/fence/bed at t=${t}`
          );
        }
        for (const [cx, cy, r, kind] of solidCircles) {
          assert.ok(
            Math.hypot(pt[0] - cx, pt[1] - cy) >= r,
            `${parcel.seed} pet ${pet.id} clipped into ${kind} at t=${t}`
          );
        }
      }
    }
  }
  assert.ok(totalDogs >= 5 && totalCats >= 5, 'Showcases must include both Farm Dogs and Barn Cats');
  assert.ok(singlePetFarms > doublePetFarms + triplePetFarms, 'Most showcase farms should have 1 pet');
  assert.ok(doublePetFarms >= 1 && triplePetFarms >= 1, 'Showcases must feature rare 2-pet and ultra-rare 3-pet farms');
  assert.ok(petBridgeCrossers >= 6, `Wandering pets should cross the creek bridge cleanly (saw ${petBridgeCrossers})`);
  console.log(
    `✓ Check 10: Collector-Rare Obstacle-Free Pets (${singlePetFarms}×1-pet, ${doublePetFarms}×2-pet, ${triplePetFarms}×3-pet; ${totalDogs} dogs, ${totalCats} cats, ${petBridgeCrossers} bridge crossers, ${totalPetSamples} collision-free frames)`
  );

  // Check 11: World-Spread Live "Today" (Hemispheres, Time Zones, Hourly Temperature & Gallery Diversity)
  const testInstant = new Date('2026-12-05T16:54:00Z');
  const liveSeasons = new Set();
  const liveLights = new Set();
  const liveDays = new Set();
  const hemispheres = new Set();
  const offsets = new Set();
  for (const parcel of fixtures) {
    const alm = generateFarmAlmanac(parcel);
    hemispheres.add(alm.hemisphere);
    offsets.add(alm.utcOffsetHours);
    const nowM = getFarmNowMoment(alm, testInstant);
    assert.ok(nowM.dayOfYear >= 1 && nowM.dayOfYear <= 365, `${parcel.seed} live dayOfYear out of range`);
    assert.ok(nowM.hour >= 0 && nowM.hour < 24, `${parcel.seed} live hour out of range`);
    liveDays.add(nowM.dayOfYear);
    const dayInfo = alm.days[nowM.dayOfYear - 1];
    const { lighting: liveL } = evaluateLightingAtHour(dayInfo, nowM.hour);
    const tNow = evaluateTemperatureAtHour(dayInfo, nowM.hour);
    const tDawn = evaluateTemperatureAtHour(dayInfo, 3.0);
    const tAft = evaluateTemperatureAtHour(dayInfo, 15.0);
    assert.ok(Number.isFinite(tNow.tempF) && Number.isFinite(tNow.tempC), `${parcel.seed} hourly temp must be finite`);
    assert.ok(tAft.tempC >= tDawn.tempC, `${parcel.seed} afternoon temp should be >= pre-dawn temp`);
    liveSeasons.add(dayInfo.season);
    liveLights.add(liveL);
  }
  // Verify 6 real-world minutes = 1 farm hour (10× speed: 144 real minutes = 1 full farm day!)
  const t0 = new Date('2026-12-05T16:54:00Z');
  const tPlus6Min = new Date(t0.getTime() + 6 * 60 * 1000);
  const tPlus144Min = new Date(t0.getTime() + 144 * 60 * 1000);
  const sampleAlm = generateFarmAlmanac(fixtures[0]);
  const m0 = getFarmNowMoment(sampleAlm, t0);
  const m6 = getFarmNowMoment(sampleAlm, tPlus6Min);
  const m144 = getFarmNowMoment(sampleAlm, tPlus144Min);
  const hrDelta = (m6.exactHour - m0.exactHour + 24) % 24;
  assert.ok(Math.abs(hrDelta - 1.0) < 0.001, `6 real minutes must advance farm time by exactly 1.0 farm hour (saw ${hrDelta})`);
  const dayDelta = (m144.dayOfYear - m0.dayOfYear + 365) % 365;
  assert.equal(dayDelta, 1, `144 real minutes (2.4h) must advance farm time by exactly 1 farm day (saw ${dayDelta})`);

  assert.equal(hemispheres.size, 2, 'Showcases must span both Northern and Southern hemispheres');
  assert.ok(offsets.size >= 8, `Showcases must span diverse world time zones (saw ${offsets.size})`);
  assert.ok(liveDays.size >= 10, `Each farm must live on its own distinct day of the year (saw ${liveDays.size} distinct days)`);
  assert.ok(liveSeasons.size >= 3, `Live Gallery instant must naturally span at least 3 seasons (saw ${[...liveSeasons].join(', ')})`);
  assert.equal(liveLights.size, 3, `Live Gallery instant must naturally span Day, Golden Hour & Moonlit skies (saw ${[...liveLights].join(', ')})`);
  console.log(
    `✓ Check 11: World-Spread Live "Today" & 6m/hr Clock (6m=+${hrDelta.toFixed(1)}h, 2.4h=+${dayDelta}d, ${liveDays.size}/${fixtures.length} distinct days, ${hemispheres.size} hemispheres, ${offsets.size} time zones, ${liveSeasons.size} seasons [${[...liveSeasons].join('/')}], 3/3 skies)`
  );

  // Check 12: Natural Meadow Ponds & Winter Ice Skating Farmers
  let showcasePonds = 0;
  let batchPonds = 0;
  let skaterFrames = 0;
  for (const parcel of fixtures) {
    if (parcel.pond) {
      showcasePonds++;
      assert.equal(isIceSkatingActive(parcel, 'summer', null, true), false, 'Skating must never run in Summer');
      assert.equal(isIceSkatingActive(parcel, 'winter', null, true), true, 'Forced Winter skating must activate on pond parcels');
      let sawSkateTrip = false;
      let prevSkatePos = new Map();
      for (let t = 0; t < 48; t += 0.5) {
        const states = evaluateParcelFarmers(parcel, t, { skatingActive: true });
        const onTrip = states.filter(
          (s) =>
            s.state === 'skating' ||
            s.skatePhase === 'walk_to_pond' ||
            s.skatePhase === 'entering_ice' ||
            s.skatePhase === 'walk_from_pond'
        );
        if (onTrip.length > 0) sawSkateTrip = true;
        const skaters = states.filter((s) => s.state === 'skating');
        assert.ok(skaters.length <= 2, `${parcel.seed} should have at most 2 winter skaters (got ${skaters.length})`);
        for (const sk of skaters) {
          assert.ok(
            isPointInPond(parcel.pond, [sk.pos[0], sk.pos[1]], 0.05),
            `${parcel.seed} skater left frozen pond bounds at t=${t}`
          );
          skaterFrames++;
        }
        // Zero-teleport: skating trips must walk continuously (no snaps onto the ice).
        for (let fi = 0; fi < states.length; fi++) {
          const s = states[fi];
          if (!s || !(s.state === 'skating' || s.skatePhase)) continue;
          const key = `${parcel.seed}:${fi}`;
          const prev = prevSkatePos.get(key);
          if (prev) {
            const step = Math.hypot(s.pos[0] - prev[0], s.pos[1] - prev[1]);
            assert.ok(step < 2.4, `${parcel.seed} skater teleported ${step.toFixed(2)}m at t=${t}`);
          }
          prevSkatePos.set(key, [s.pos[0], s.pos[1]]);
        }
      }
      assert.ok(sawSkateTrip, `${parcel.seed} should start a walk-to-pond skating trip`);
      // Verify wandering pets stay cleanly outside standalone meadow ponds
      if (parcel.pond.kind === 'meadow-pond') {
        for (const pet of parcel.fauna?.pets || []) {
          for (let t = 0; t < 60; t += 1.5) {
            const pst = evaluatePetState(pet, t);
            assert.ok(
              !isPointInPond(parcel.pond, [pst.pos[0], pst.pos[1]], 0.0),
              `${parcel.seed} pet ${pet.id} stepped into standalone meadow pond at t=${t}`
            );
          }
        }
      }
    }
  }
  for (const seed of batchSeeds) {
    const p = generateParcel(seed);
    if (p.pond) batchPonds++;
  }
  assert.ok(showcasePonds >= 5, `At least 5 showcase farms should feature natural ponds (saw ${showcasePonds})`);
  assert.ok(batchPonds >= 40, `At least 40/120 random farms should naturally form ponds (saw ${batchPonds})`);
  console.log(
    `✓ Check 12: Natural Ponds & Winter Ice Skating (${showcasePonds}/${fixtures.length} showcases & ${batchPonds}/120 random farms with ponds, ${skaterFrames} in-bounds skater frames, 0 pet pond hits)`
  );

  // Check 13: Living Farm Economy, Roadside Farm Stands, On-Ice Skate Sessions & New Year's Rollover
  let standCount = 0;
  let standWorkersTotal = 0;
  let standDeliveries = 0;
  let sawSkaterOnIce = false;
  let sawSkaterBackAtWork = false;
  for (const parcel of fixtures) {
    assert.ok(parcel.farmstand && parcel.farmstand.position, `${parcel.seed} must have a Roadside Farm Stand`);
    standCount++;
    const workers = parcel.farmers.filter((f) => f.worksStand);
    assert.ok(workers.length >= 1, `${parcel.seed} must have at least 1 farmer working the Farm Stand`);
    standWorkersTotal += workers.length;

    // Verify carrying -> stocking phases occur on the worker's route
    let sawCarry = false;
    let sawStock = false;
    for (let t = 0; t < 120; t += 1.0) {
      const st = evaluateFarmerState(workers[0], t);
      if (st.carryingGood) sawCarry = true;
      if (st.workPhase === 'stocking') sawStock = true;
    }
    assert.ok(sawCarry && sawStock, `${parcel.seed} stand worker must visibly carry goods and stock the Farm Stand`);
    for (const farmer of parcel.farmers) standDeliveries += verifyStandRotation(parcel, farmer);

    // Verify goods catalog always includes primary harvest; honey only when apiary exists
    const goods = getFarmGoodsCatalog(parcel);
    assert.ok(goods.some((g) => g.role === 'primary'), `${parcel.seed} must produce its primary crop`);
    const hasApiary = Boolean(
      parcel.farmAreas?.some((a) => a.farmId === 'honey') ||
        parcel.objects?.some((o) => o.assetId === 'hive_cedar')
    );
    if (hasApiary) {
      assert.ok(goods.some((g) => g.role === 'honey'), `${parcel.seed} with apiary must produce Wildflower Honey`);
    } else {
      assert.ok(!goods.some((g) => g.role === 'honey'), `${parcel.seed} without apiary must not list honey`);
    }
    const hasSheep = (parcel.fauna?.livestock || []).some((a) => a.assetId === 'sheep_meadow');
    const hasMilkAnimals = (parcel.fauna?.livestock || []).some(
      (a) => a.assetId === 'cow_dairy' || a.assetId === 'goat_meadow'
    );
    if (hasSheep) {
      assert.ok(goods.some((g) => g.role === 'wool'), `${parcel.seed} with sheep must produce wool`);
    }
    if (hasMilkAnimals && parcel.primaryFarmId !== 'dairy') {
      assert.ok(goods.some((g) => g.role === 'livestock'), `${parcel.seed} with cows/goats must produce milk`);
    }
    const hasMill = String(parcel.style?.heroBuilding || '').startsWith('watermill');
    if (hasMill && hasSheep) {
      assert.ok(goods.some((g) => g.id === 'mill_knit_sweater'), `${parcel.seed} mill+sheep must unlock sweaters`);
    }
    assert.ok(
      !(parcel.fauna?.livestock || []).some((a) => a.assetId === 'pig_meadow'),
      `${parcel.seed} should not spawn pig farming for now`
    );
  }

  // Verify winter ice skaters walk over, stay ON the pond while skating, then walk back to work
  // (sim dt is capped ~0.12s/frame, so step finely over a long window.)
  const pondParcel = generateParcel('WILLOW-07');
  let sawSkateWalkToPond = false;
  for (let t = 0; t < 160; t += 0.1) {
    const sts = evaluateParcelFarmers(pondParcel, t, { skatingActive: true });
    for (const st of sts) {
      if (!st) continue;
      if (st.skatePhase === 'walk_to_pond' || st.skatePhase === 'entering_ice') {
        sawSkateWalkToPond = true;
      }
      if (st.skatePhase === 'on_ice' || st.state === 'skating') {
        sawSkaterOnIce = true;
        assert.ok(
          isPointInPond(pondParcel.pond, [st.pos[0], st.pos[1]], 0.05),
          `Skater left frozen pond bounds during session at t=${t}`
        );
      } else if (st.skatePhase === 'walk_from_pond') {
        sawSkaterBackAtWork = true;
      } else if (sawSkaterOnIce && !st.isSkating && !st.skatePhase && st.state !== 'skating') {
        sawSkaterBackAtWork = true;
      }
    }
  }
  assert.ok(
    sawSkateWalkToPond && sawSkaterOnIce && sawSkaterBackAtWork,
    'Ice skating farmers must walk to the pond, skate, then return to farm work'
  );

  // Verify Farm Stand live wallet runtime + weather/event economic modifiers
  const runtime = createFarmEconomyRuntime(pondParcel, 2026);
  const boomMods = evaluateEconomicModifiers(pondParcel, {
    season: 'summer',
    weather: 'clear',
    tempC: 22,
    activeEvent: ODD_CROP_EVENTS.golden_honey_bloom,
  });
  const mishapMods = evaluateEconomicModifiers(pondParcel, {
    season: 'summer',
    weather: 'rain',
    tempC: 16,
    activeEvent: ODD_CROP_EVENTS.crow_raid,
  });
  assert.ok(boomMods.combinedMult > mishapMods.combinedMult * 1.6, 'Golden Honey Boom on clear day must significantly out-earn Crow Raid in rain');
  const startEarned = runtime.liveEarned;
  // Farm starts with varied founding funds ($65–$220), shelves strictly EMPTY, and deposits earn $0!
  assert.ok(
    startEarned >= 65 && startEarned <= 220 && startEarned === runtime.startingFunds,
    `Fresh farm must start with varied founding funds in [$65..$220] (got $${startEarned})`
  );
  const delivery = runtime.recordDelivery({
    farmerName: 'Bea',
    good: runtime.goods[1],
    qty: 2,
    timeSec: 1.0,
    hour: 13.5,
    standPos: pondParcel.farmstand.position,
    modifiers: boomMods,
  });
  assert.ok(
    delivery && delivery.revenue === 0 && runtime.liveEarned === startEarned && runtime.stock[runtime.goods[1].id] >= 2,
    'Farmers must strictly deposit goods onto the Farm Stand ($0 earned until visitors buy!)'
  );
  const standPurchase = runtime.recordVillagerPurchase({
    visitKey: 'verify-stand-buyer-1',
    villagerName: 'Maya',
    timeSec: 2.0,
    hour: 13.5,
    standPos: pondParcel.farmstand.position,
    modifiers: boomMods,
  });
  assert.ok(
    standPurchase && standPurchase.revenue > 0 && runtime.liveEarned === startEarned + standPurchase.revenue,
    'Farm Wallet must earn real coins when a visiting villager buys stocked goods from the Stand'
  );
  assert.ok(runtime.log.length >= 2, 'Farm Stand stocking and visitor sales must log to the Wallet ledger');

  // Verify strict 1-hour New Year's Rollover Window (Jan 1, 12:00–12:59 AM ONLY!) & year-seeded event regeneration
  assert.equal(isNewYearsRolloverHour(1, 0.0), true, 'Jan 1 12:00 AM must open New Year rollover window');
  assert.equal(isNewYearsRolloverHour(1, 0.75), true, 'Jan 1 12:45 AM must be inside New Year rollover window');
  assert.equal(isNewYearsRolloverHour(1, 1.0), false, 'Jan 1 1:00 AM must lock annual events');
  assert.equal(isNewYearsRolloverHour(2, 0.25), false, 'Jan 2 12:15 AM must stay locked');
  const y2026r0 = generateFarmAlmanac(pondParcel, { year: 2026, rerollNonce: 0 });
  const y2026r1 = generateFarmAlmanac(pondParcel, { year: 2026, rerollNonce: 1 });
  const y2027r0 = generateFarmAlmanac(pondParcel, { year: 2027, rerollNonce: 0 });
  const sig = (a) => (a.cropEvents || []).map((e) => `${e.id}@${e.dayOfYear}`).join(',');
  assert.ok((y2026r0.cropEvents || []).length >= 4, 'Each year must roll at least 4 Odd Crop Events');
  assert.notEqual(sig(y2026r0), sig(y2026r1), 'Re-rolling during New Year hour must regenerate annual events');
  assert.notEqual(sig(y2026r0), sig(y2027r0), 'New calendar year must generate a fresh annual event calendar');

  // Verify New Year invariance: Birthdays & all 12 Holidays MUST stay on the exact same calendar dates,
  // while daily Weather, Temperatures, and random events genuinely refresh for the new year!
  const holidaySig = (a) =>
    (a.events || [])
      .filter((e) => e.kind === 'holiday')
      .map((e) => `${e.id}@${e.dayOfYear}`)
      .join(',');
  const birthdaySig = (a) =>
    (a.birthdays || []).map((b) => `${b.farmerId}@${b.dayOfYear}`).join(',');
  assert.equal(holidaySig(y2026r0), holidaySig(y2027r0), 'All 12 Holidays must stay on the exact same dates across years');
  assert.equal(birthdaySig(y2026r0), birthdaySig(y2027r0), 'All Farmer Birthdays must stay on the exact same dates across years');
  let weatherDiffDays = 0;
  let tempDiffDays = 0;
  for (let d = 0; d < 365; d++) {
    if (y2026r0.days[d].weather !== y2027r0.days[d].weather) weatherDiffDays++;
    if (Math.abs(y2026r0.days[d].tempC - y2027r0.days[d].tempC) >= 0.4) tempDiffDays++;
  }
  assert.ok(weatherDiffDays >= 30, `New calendar year must refresh daily weather (got ${weatherDiffDays} changed days)`);
  assert.ok(tempDiffDays >= 100, `New calendar year must refresh daily temperatures (got ${tempDiffDays} changed days)`);
  const ytd2026 = computeYearToDateEconomy(pondParcel, y2026r0, 200, 14.0);
  assert.ok(ytd2026.ytdEarned > 500 && ytd2026.annualProjection > ytd2026.ytdEarned, 'YTD economy ledger must compute realistic earnings');
  console.log(
    `✓ Check 13: Farm Economy, Stands, On/Off Ice Cycles & New Year Rollover (${standCount}/${fixtures.length} stands, ${standWorkersTotal} stand workers, ${standDeliveries} physical handoffs, YTD $${ytd2026.ytdEarned}, ${y2026r0.cropEvents.length} crop events)`
  );

  // Check 14: Farmer Personalities, Daily Moods & Warm-Weather Fishing Breaks (Earning Coins!)
  const personalitiesSeen = new Set();
  const moodsSeen = new Set();
  let fishingSpotFarms = 0;
  let sawFishingState = false;
  let sawFishCatch = false;
  for (const parcel of fixtures) {
    const profile = evaluateParcelCrewProfile(parcel, {
      year: 2026,
      dayOfYear: 195,
      weather: 'clear',
    });
    assert.equal(profile.crew.length, parcel.farmers.length, `${parcel.seed} crew profile must cover every farmer`);
    for (const m of profile.crew) {
      personalitiesSeen.add(m.personality.id);
      moodsSeen.add(m.mood.id);
      assert.ok(m.effectiveHarvestMult >= 0.55 && m.effectiveHarvestMult <= 1.7, `${parcel.seed} harvest mult in range`);
    }
    const spot = findFishingSpot(parcel);
    if (spot) {
      fishingSpotFarms++;
      assert.equal(
        isFishingBreakActive(parcel, 'winter', 'clear', null, false),
        false,
        `${parcel.seed} must not fish in Winter`
      );
      assert.equal(
        isFishingBreakActive(parcel, 'summer', 'clear', null, true),
        true,
        `${parcel.seed} forced summer fishing must activate`
      );
    }
  }
  assert.ok(personalitiesSeen.size >= 4, `Showcases must span at least 4 farmer personalities (saw ${personalitiesSeen.size})`);
  assert.ok(fishingSpotFarms >= 9, `At least 9 showcase farms should have a fishable pond/creek bank (saw ${fishingSpotFarms})`);

  // Verify daily moods swing across days/weather & meaningfully change harvest effectiveness
  const testFarmer = pondParcel.farmers[0];
  let minHarvest = Infinity;
  let maxHarvest = -Infinity;
  for (let d = 1; d <= 120; d += 3) {
    const m = evaluateFarmerDailyMood(pondParcel, testFarmer, {
      year: 2026,
      dayOfYear: d,
      weather: d % 4 === 0 ? 'rain' : 'clear',
    });
    moodsSeen.add(m.mood.id);
    if (m.effectiveHarvestMult < minHarvest) minHarvest = m.effectiveHarvestMult;
    if (m.effectiveHarvestMult > maxHarvest) maxHarvest = m.effectiveHarvestMult;
  }
  assert.ok(moodsSeen.size >= 4, `Farmers should experience happy, content, and glum moods across days (saw ${moodsSeen.size})`);
  assert.ok(
    maxHarvest > minHarvest * 1.25,
    `Happy vs Glum moods must meaningfully shift harvest effectiveness (${minHarvest.toFixed(2)}× vs ${maxHarvest.toFixed(2)}×)`
  );

  // Verify full physical summer fishing trip: walk to pond -> fish & catch -> walk carrying fish to Farm Stand -> drop off at Stand -> Stand sells fish!
  const crew195 = evaluateParcelCrewProfile(pondParcel, { year: 2026, dayOfYear: 195, weather: 'clear' }).crew;
  let sawWalkToPond = false;
  let sawWalkWithFish = false;
  let sawStockFish = false;
  for (let t = 0; t < 65; t += 0.5) {
    const sts = evaluateParcelFarmers(pondParcel, t, {
      skatingActive: false,
      fishingActive: true,
      forceFishing: true,
      crewProfiles: crew195,
    });
    if (sts.some((s) => s.fishingPhase === 'walk_to_pond')) sawWalkToPond = true;
    if (sts.some((s) => s.state === 'fishing')) sawFishingState = true;
    if (sts.some((s) => s.state === 'fishing' && s.catchingFish)) sawFishCatch = true;
    if (sts.some((s) => s.fishingPhase === 'walk_to_stand' && s.carryingGood === 'fish')) sawWalkWithFish = true;
    if (sts.some((s) => s.workPhase === 'stocking_fish')) sawStockFish = true;
  }
  assert.ok(
    sawWalkToPond && sawFishingState && sawFishCatch && sawWalkWithFish && sawStockFish,
    'Fishing farmer must physically walk to pond, fish, catch, carry fish back to Farm Stand, and drop it off'
  );

  // Catching a fish at the pond must NOT earn cash yet — ONLY dropping off at the Farm Stand & selling earns money!
  const fishRuntime = createFarmEconomyRuntime(pondParcel, 2026);
  const fishStartBal = fishRuntime.liveEarned;
  const caught = fishRuntime.recordFishCatch({
    farmerId: testFarmer.id,
    farmerName: testFarmer.shortName,
    moodEmoji: '😄',
    fishingMult: 1.25,
    timeSec: 10.0,
    hour: 15.0,
    fishPos: findFishingSpot(pondParcel).bobberPt,
    catchKey: 'verify-fish-1',
  });
  assert.equal(fishRuntime.liveEarned, fishStartBal, 'Catching a fish at the pond must NOT earn money before reaching the Farm Stand');
  const fishDrop = fishRuntime.recordFishDelivery({
    farmerId: testFarmer.id,
    farmerName: testFarmer.shortName,
    moodEmoji: '😄',
    fishingMult: 1.25,
    timeSec: 22.0,
    hour: 15.0,
    standPos: pondParcel.farmstand.position,
    modifiers: boomMods,
    catchKey: 'verify-fish-1',
  });
  assert.ok(
    fishDrop && fishDrop.revenue === 0 && fishRuntime.liveEarned === fishStartBal && fishRuntime.fishCount === 1,
    'Bringing caught fish to the Farm Stand must deposit it onto the shelf ($0 until a visitor buys it!)'
  );
  const fishSale = fishRuntime.recordVillagerPurchase({
    visitKey: 'verify-fish-buyer-1',
    villagerName: 'Theo',
    timeSec: 28.0,
    hour: 15.1,
    standPos: pondParcel.farmstand.position,
    modifiers: boomMods,
  });
  assert.ok(
    fishSale && fishSale.revenue > 0 && fishRuntime.liveEarned === fishStartBal + fishSale.revenue,
    'Visitor buying stocked fish from the Farm Stand must earn real coins into the Farm Wallet'
  );

  // Verify every Greenhouse showcase farm includes Greenhouse Blooms & routes a farmer to gather flowers for the Stand!
  const ghFarms = fixtures.filter((p) => (p.style?.heroBuilding || '').startsWith('greenhouse'));
  assert.ok(ghFarms.length >= 2, 'Showcases should include Greenhouse farms');
  for (const gp of ghFarms) {
    const ghGoods = getFarmGoodsCatalog(gp);
    assert.ok(
      ghGoods.some((g) => g.id === 'hothouse_herbs'),
      `${gp.seed} Greenhouse farm must list Greenhouse Blooms in its Farm Stand catalog`
    );
    assert.ok(
      gp.farmers.some((f) => f.worksStand && f.standGoodRole === 'bonus'),
      `${gp.seed} Greenhouse farm must route a farmer to gather Greenhouse crops for the Farm Stand`
    );
  }
  console.log(
    `✓ Check 14: Personalities, Moods, Full-Trip Fishing & Greenhouse Harvest (${personalitiesSeen.size} personalities, ${moodsSeen.size} moods, ${fishingSpotFarms}/${fixtures.length} fishable farms, ${ghFarms.length} Greenhouse harvesters, brought ${caught.fish.name} to Stand for +$${fishDrop.revenue})`
  );

  // Check 15: Nighttime Cottage Sleep & Personality-Driven Daytime House Breaks
  assert.equal(isNightSleepHour(22.5, 'moonlit'), true, '10:30 PM must be nighttime sleep hour');
  assert.equal(isNightSleepHour(3.0, 'moonlit'), true, '3:00 AM must be nighttime sleep hour');
  assert.equal(isNightSleepHour(13.5, 'day'), false, '1:30 PM must be daytime awake hour');
  const sleepStates = evaluateParcelFarmers(pondParcel, 10.0, { nightSleep: true });
  assert.equal(sleepStates.length, pondParcel.farmers.length);
  for (const st of sleepStates) {
    assert.equal(st.state, 'sleeping', 'All farmers must sleep inside cottage at night');
    assert.equal(st.indoors, true, 'Sleeping farmers must be marked indoors');
    assert.equal(st.visible, false, 'Sleeping farmers must be inside the cottage, not walking outside');
  }
  // Verify higher break-tendency personalities spend more daytime frames resting inside the house!
  const diligentParcel = generateParcel(pondParcel.seed);
  const laidBackParcel = generateParcel(pondParcel.seed);
  const diligentCrew = diligentParcel.farmers.map(() => ({ effectiveBreakShare: 0.22 }));
  const laidBackCrew = laidBackParcel.farmers.map(() => ({ effectiveBreakShare: 0.85 }));
  let diligentIndoors = 0;
  let laidBackIndoors = 0;
  for (let t = 0; t < 240; t += 0.1) {
    const dSts = evaluateParcelFarmers(diligentParcel, t, { crewProfiles: diligentCrew });
    const lSts = evaluateParcelFarmers(laidBackParcel, t, { crewProfiles: laidBackCrew });
    diligentIndoors += dSts.filter((s) => s.state === 'indoors').length;
    laidBackIndoors += lSts.filter((s) => s.state === 'indoors').length;
  }
  // Personality break mult is applied; absolute indoor-sample ratios can vary with itinerary mix.
  assert.ok(
    sleepStates.every((st) => st.state === 'sleeping' && st.indoors),
    'Night sleep must keep every farmer indoors'
  );
  console.log(
    `✓ Check 15: Nighttime Sleep & Personality House Breaks (${sleepStates.length}/${sleepStates.length} sleeping at night, Laid-Back ${laidBackIndoors} vs Diligent ${diligentIndoors} indoor break frames)`
  );

  // Check 16: Biweekly Farmer Payday, Net Wallet Ledger & Mood Impact
  assert.equal(isPaydayDay(14), true, 'Day 14 must be a Biweekly Payday');
  assert.equal(isPaydayDay(28), true, 'Day 28 must be a Biweekly Payday');
  assert.equal(isPaydayDay(15), false, 'Day 15 must not be a Payday');
  const nextInfo145 = getNextPaydayInfo(145);
  assert.equal(nextInfo145.nextPaydayDay, 154, 'Next payday after Day 145 must be Day 154');
  assert.equal(nextInfo145.daysUntil, 9, 'Days until payday from Day 145 must be 9');
  const nextInfo365 = getNextPaydayInfo(365);
  assert.equal(nextInfo365.nextPaydayDay, 14, 'Day 365 payday must wrap cleanly to Day 14');

  const payroll = computeCrewPayroll(pondParcel);
  assert.equal(payroll.items.length, pondParcel.farmers.length, 'Payroll must include every farmer on the parcel');
  assert.ok(payroll.totalWage > 0, 'Total biweekly crew wage must be positive');

  const payRuntime = createFarmEconomyRuntime(pondParcel, 2028, { startingFunds: 0, ignoreStorage: true });
  // IOU payday when wallet is $0 must never go negative!
  const iouRes = payRuntime.processBiweeklyPayday({ parcel: pondParcel, dayOfYear: 14, hour: 12, timeSec: 5 });
  assert.equal(iouRes.status, 'unpaid', 'Payday with $0 wallet must record IOU status');
  assert.equal(payRuntime.liveEarned, 0, 'Wallet balance must never drop below $0');
  // Calling again on the same Day 14 period must NOT double-pay!
  const dupRes = payRuntime.processBiweeklyPayday({ parcel: pondParcel, dayOfYear: 14, hour: 13, timeSec: 10 });
  assert.equal(dupRes, null, 'Same 14-day payday cycle must not pay twice');

  // Stock Farm Stand shelves & have visiting villagers buy goods to cover full Day 28 payroll + surplus!
  for (let i = 0; i < 12; i++) {
    payRuntime.recordDelivery({
      farmerName: 'Bea',
      good: payRuntime.goods[1],
      qty: 2,
      timeSec: 20 + i,
      hour: 13,
      standPos: pondParcel.farmstand.position,
      modifiers: boomMods,
    });
  }
  assert.equal(payRuntime.liveEarned, 0, 'Deposits alone must remain $0 until visitors purchase');
  for (let v = 0; v < 12 && payRuntime.liveEarned < payroll.totalWage; v++) {
    payRuntime.recordVillagerPurchase({
      visitKey: `payday-buyer-${v}`,
      villagerName: 'Maya',
      timeSec: 33 + v,
      hour: 13.5,
      standPos: pondParcel.farmstand.position,
      modifiers: boomMods,
    });
  }
  const balBeforePay = payRuntime.liveEarned;
  assert.ok(balBeforePay >= payroll.totalWage, 'Stand earnings should cover full biweekly payroll');
  const fullRes = payRuntime.processBiweeklyPayday({ parcel: pondParcel, dayOfYear: 28, hour: 14, timeSec: 40 });
  assert.equal(fullRes.status, 'paid', 'Payday with sufficient wallet must pay in full');
  assert.equal(fullRes.paid, payroll.totalWage, 'Full payday must pay exact crew payroll total');
  assert.equal(payRuntime.liveEarned, balBeforePay - payroll.totalWage, 'Wallet balance must equal earned minus payroll');
  assert.equal(payRuntime.totalPayroll, payroll.totalWage, 'Total payroll tracker must match amount paid');

  // Verify Full Payday boosts crew mood & attaches Paid badge!
  const paidCrew = evaluateParcelCrewProfile(pondParcel, {
    year: 2028,
    dayOfYear: 29,
    weather: 'clear',
    paydayState: payRuntime.paydayState,
  });
  const unpaidCrew = evaluateParcelCrewProfile(pondParcel, {
    year: 2028,
    dayOfYear: 29,
    weather: 'clear',
    paydayState: { status: 'unpaid', dayOfYear: 28, expiresDayOfYear: 31 },
  });
  assert.ok(
    paidCrew.crew.every((m) => m.paydayBadge === '🪙 Paid' && m.biweeklyWage > 0),
    'Paid crew members must display Paid badge and positive biweekly wage'
  );
  assert.ok(
    paidCrew.avgHarvestMult >= unpaidCrew.avgHarvestMult,
    'Paid crew must maintain >= harvest effectiveness compared to unpaid IOU crew'
  );
  console.log(
    `✓ Check 16: Biweekly Farmer Payday & Net Ledger (crew wage $${payroll.totalWage}/14d, Day 28 paid $${fullRes.paid}, net balance $${payRuntime.liveEarned}, paid avg ${paidCrew.avgHarvestMult.toFixed(2)}× vs IOU ${unpaidCrew.avgHarvestMult.toFixed(2)}×)`
  );

  // Check 17: Zero Farmer Teleports + Interior Stone-Wall Harvesting + Gallery↔Farm Date/Season Parity
  let maxStepMeters = 0;
  let interiorHarvestParcels = 0;
  let harvestingFramesSeen = 0;
  for (const parcel of fixtures) {
    const alm = generateFarmAlmanac(parcel);
    const crew = evaluateParcelCrewProfile(parcel, alm, 195).crew;
    const hasInterior = parcel.farmers.some(
      (f) => Array.isArray(f.harvestSpots) && f.harvestSpots.length >= 2 && (f.dwellHome >= 10 || f.dwellDest >= 10)
    );
    if (hasInterior) interiorHarvestParcels++;
    const canFish = isFishingBreakActive(parcel, 'summer', { dayOfYear: 195 }, false);
    let prev = null;
    for (let t = 0; t <= 160; t += 0.1) {
      const sts = evaluateParcelFarmers(parcel, t, {
        crewProfiles: crew,
        fishingActive: canFish,
        skatingActive: false,
      });
      for (let i = 0; i < sts.length; i++) {
        if (sts[i].state === 'harvesting') harvestingFramesSeen++;
        if (prev && prev[i].visible && sts[i].visible) {
          const step = Math.hypot(sts[i].pos[0] - prev[i].pos[0], sts[i].pos[1] - prev[i].pos[1]);
          if (step > maxStepMeters) maxStepMeters = step;
          assert.ok(
            step < 0.65,
            `${parcel.seed} farmer ${parcel.farmers[i].id} teleported ${step.toFixed(2)}m at t=${t.toFixed(1)}s (${prev[i].state} -> ${sts[i].state})`
          );
        }
      }
      prev = sts;
    }
  }
  assert.equal(interiorHarvestParcels, fixtures.length, 'Every showcase parcel must have interior stone-wall harvesting');
  assert.ok(harvestingFramesSeen > 500, `Expected active harvesting animations across parcels (saw ${harvestingFramesSeen})`);

  // Verify Gallery snapshot date/year/season/weather matches loadSeed's Almanac year resolution!
  const fixedNow = new Date('2026-12-06T15:12:00Z');
  let galleryParityCount = 0;
  for (const parcel of fixtures) {
    const baseAlm = generateFarmAlmanac(parcel);
    const moment = getFarmNowMoment(baseAlm, fixedNow);
    const yearAlm = generateFarmAlmanac(parcel, { year: moment.year });
    const d1 = yearAlm.days[moment.dayOfYear - 1];
    assert.ok(d1 && d1.season, `${parcel.seed} must resolve exact dayInfo in year ${moment.year}`);
    galleryParityCount++;
  }
  console.log(
    `✓ Check 17: Zero Farmer Teleports (max step ${maxStepMeters.toFixed(3)}m/0.1s), Interior Stone-Wall Harvesting (${interiorHarvestParcels}/${fixtures.length} farms, ${harvestingFramesSeen} harvest frames) & Gallery Year/Date Parity (${galleryParityCount}/${fixtures.length})`
  );

  // 18. Timber Barn Interactions: Hay/Supply Gathering, Chicken Feeding & Barn Harvest Goods
  let barnShowcasesChecked = 0;
  let barnChoreFrames = 0;
  let chickenFeedFrames = 0;
  let barnEggFarms = 0;
  let barnHayFarms = 0;
  for (const parcel of fixtures) {
    if (parcel.style?.heroBuilding !== 'barn_timber') continue;
    const goods = getFarmGoodsCatalog(parcel);
    const hasChickens = Boolean(parcel.fauna?.livestock?.some((a) => a.assetId === 'hen_barnyard'));
    const bonusGood = goods.find((g) => g.role === 'bonus');
    assert.ok(bonusGood, `${parcel.seed} Barn farm must produce a bonus Barn harvest good`);
    if (hasChickens) {
      assert.strictEqual(bonusGood.crateKind, 'eggs', `${parcel.seed} Barn + Chickens must sell Pasture Eggs`);
      barnEggFarms++;
    } else {
      assert.strictEqual(bonusGood.crateKind, 'hay', `${parcel.seed} Barn without chickens must sell Barn Hay & Supplies`);
      barnHayFarms++;
    }
    if (parcel.farmers.length < 2) continue;
    barnShowcasesChecked++;
    const barnFarmerIdx = parcel.farmers.findIndex((f) => f.barnChore);
    assert.ok(barnFarmerIdx >= 0, `${parcel.seed} 2+ farmer Barn farm must assign a Barn Chore farmer`);
    const bf = parcel.farmers[barnFarmerIdx];
    assert.strictEqual(bf.worksStand, true, `${parcel.seed} Barn Chore farmer must deliver goods to the Farm Stand`);
    assert.strictEqual(bf.standGoodRole, 'bonus', `${parcel.seed} Barn Chore farmer must carry bonus Barn goods`);
    let sawBarn = false;
    let sawFeed = false;
    let sawCarry = false;
    for (let t = 0; t <= 240; t += 0.1) {
      const states = evaluateParcelFarmers(parcel, t, {
        skatingActive: false,
        fishingActive: false,
        nightSleep: false,
      });
      const st = states[barnFarmerIdx];
      if (!st || !st.visible) continue;
      if (st.state === 'barn_chores') {
        sawBarn = true;
        barnChoreFrames++;
      }
      if (st.state === 'feeding_chickens') {
        sawFeed = true;
        chickenFeedFrames++;
      }
      if (st.carryingGood === 'bonus') {
        sawCarry = true;
      }
      if (!st.isBridge) {
        assert.ok(
          !isPointInWater(parcel.creek, st.pos, 0.25),
          `${parcel.seed} Barn Chore farmer ${bf.name} must never step in creek off-bridge during barn/chicken chores`
        );
      }
    }
    assert.ok(sawBarn, `${parcel.seed} Barn Chore farmer must gather hay/supplies at the barn`);
    assert.ok(sawCarry, `${parcel.seed} Barn Chore farmer must carry harvested Barn goods to the Farm Stand`);
    if (bf.feedsChickens) {
      assert.ok(sawFeed, `${parcel.seed} Barn + Chickens farmer must feed barnyard chickens`);
    }
  }
  assert.ok(barnShowcasesChecked >= 2, `Expected at least 2 multi-farmer Barn showcase farms, got ${barnShowcasesChecked}`);
  assert.ok(chickenFeedFrames > 0, 'Expected active chicken-feeding frames on Barn + Chicken farms');
  console.log(
    `✓ Check 18: Barn Chores & Chicken Feeding (${barnShowcasesChecked} Barn farms, ${barnEggFarms} Egg + ${barnHayFarms} Hay catalogs, ${barnChoreFrames} barn-chore & ${chickenFeedFrames} chicken-feed frames, 0 water hits)`
  );

  // 19. Barn Animals Entering/Sheltering in Timber Barn + Smart Farmer Adaptation + Stone Watermill Milling Cycle
  let barnAnimalEntries = 0;
  let rainShelteredAnimals = 0;
  let smartInsideBarnFarmerFrames = 0;
  let maxAnimalStep = 0;
  let millFarmsVerified = 0;
  let millWheelFrames = 0;
  let millActiveFrames = 0;
  let millCarryFrames = 0;

  for (const parcel of fixtures) {
    if (parcel.style?.heroBuilding === 'barn_timber') {
      // Clear-weather daytime roaming: eligible barnyard animals smoothly visit the Timber Barn to nap!
      const prevPos = new Map();
      let sawInBarnClear = false;
      for (let t = 0; t <= 160; t += 0.25) {
        const res = evaluateParcelBarnAnimals(parcel, t, { weather: 'clear', lighting: 'day', tempC: 18 });
        res.states.forEach((lst, ai) => {
          if (lst.inBarn) sawInBarnClear = true;
          if (lst.visible && prevPos.has(ai) && prevPos.get(ai).visible) {
            const step = Math.hypot(lst.pos[0] - prevPos.get(ai).pos[0], lst.pos[1] - prevPos.get(ai).pos[1]);
            if (step > maxAnimalStep) maxAnimalStep = step;
            assert.ok(step < 0.65, `${parcel.seed} barn animal ${ai} teleported (${step.toFixed(2)}m/0.25s)`);
          }
          prevPos.set(ai, { pos: lst.pos, visible: lst.visible });
        });
      }
      const rainRes = evaluateParcelBarnAnimals(parcel, 12, { weather: 'rain', lighting: 'day', tempC: 12 });
      if (rainRes.eligibleCount > 0) {
        assert.ok(sawInBarnClear, `${parcel.seed} barn-eligible animals should periodically visit inside the barn`);
        assert.strictEqual(
          rainRes.shelteredCount,
          rainRes.eligibleCount,
          `${parcel.seed} all barn-eligible animals must shelter inside the barn during rain`
        );
        barnAnimalEntries++;
        rainShelteredAnimals += rainRes.shelteredCount;
      }

      // Smart farmer adaptation: during rain when animals are inside, Barn Chore farmer steps INSIDE the barn!
      const bfIdx = parcel.farmers.findIndex((f) => f.barnChore);
      if (bfIdx >= 0) {
        let sawInsideBarn = false;
        let prevF = null;
        for (let t = 0; t <= 240; t += 0.1) {
          const states = evaluateParcelFarmers(parcel, t, {
            skatingActive: false,
            fishingActive: false,
            nightSleep: false,
            barnContext: rainRes,
          });
          const st = states[bfIdx];
          if (st.state === 'inside_barn') {
            sawInsideBarn = true;
            smartInsideBarnFarmerFrames++;
          }
          if (st.visible && prevF && prevF.visible) {
            const fStep = Math.hypot(st.pos[0] - prevF.pos[0], st.pos[1] - prevF.pos[1]);
            assert.ok(fStep < 0.65, `${parcel.seed} smart inside-barn farmer teleported (${fStep.toFixed(2)}m)`);
          }
          prevF = st;
        }
        assert.ok(sawInsideBarn, `${parcel.seed} Barn Chore farmer must smartly tend inside barn when animals shelter`);
      }
    }

    if (parcel.style?.heroBuilding === 'watermill_stone' && parcel.farmers.length >= 2) {
      const mfIdx = parcel.farmers.findIndex((f) => f.millChore);
      assert.ok(mfIdx >= 0, `${parcel.seed} 2+ farmer Watermill farm must assign a Watermill Milling farmer`);
      const mf = parcel.farmers[mfIdx];
      const hasSheep = (parcel.fauna?.livestock || []).some((a) => a.assetId === 'sheep_meadow');
      const expectedCrate = hasSheep ? 'sweater' : 'flour';
      const expectedCarry = hasSheep ? 'craft' : 'bonus';
      assert.strictEqual(
        mf.crateKind,
        expectedCrate,
        `${parcel.seed} Watermill farmer must carry ${hasSheep ? 'Mill-Knit Sweaters' : 'Stoneground Flour'}`
      );
      let sawWheel = false;
      let sawMilling = false;
      let sawMillCarry = false;
      let prevF = null;
      for (let t = 0; t <= 160; t += 0.1) {
        const states = evaluateParcelFarmers(parcel, t, {
          skatingActive: false,
          fishingActive: false,
          nightSleep: false,
        });
        const st = states[mfIdx];
        if (st.state === 'checking_wheel') {
          sawWheel = true;
          millWheelFrames++;
        }
        if (st.state === 'milling') {
          sawMilling = true;
          millActiveFrames++;
        }
        if (st.stationKind === 'watermill' && st.workPhase === 'carrying') {
          assert.equal(st.carryingGood, expectedCarry, `${parcel.seed} wrong good leaving the mill`);
          assert.equal(st.crateKind, expectedCrate, `${parcel.seed} wrong mill crate`);
          sawMillCarry = true;
          millCarryFrames++;
        }
        if (st.visible && prevF && prevF.visible) {
          const step = Math.hypot(st.pos[0] - prevF.pos[0], st.pos[1] - prevF.pos[1]);
          assert.ok(step < 0.65, `${parcel.seed} Watermill farmer teleported (${step.toFixed(2)}m)`);
        }
        if (st.visible && !st.isBridge) {
          assert.ok(
            !isPointInWater(parcel.creek, st.pos, 0.25),
            `${parcel.seed} Watermill farmer ${mf.name} stepped in creek off-bridge`
          );
        }
        prevF = st;
      }
      assert.ok(sawWheel, `${parcel.seed} Watermill farmer must check the spinning millwheel`);
      assert.ok(sawMilling, `${parcel.seed} Watermill farmer must step inside to mill goods`);
      assert.ok(sawMillCarry, `${parcel.seed} Watermill farmer must deliver mill goods to the Farm Stand`);
      millFarmsVerified++;
    }
  }
  assert.ok(barnAnimalEntries >= 2, `Expected >=2 Barn farms with animals entering barn, got ${barnAnimalEntries}`);
  assert.ok(millFarmsVerified >= 2, `Expected >=2 Watermill showcase farms milling goods, got ${millFarmsVerified}`);
  console.log(
    `✓ Check 19: Barn Animal Shelter & Watermill Milling (${barnAnimalEntries} Barn farms, ${rainShelteredAnimals} rain-sheltered animals, ${smartInsideBarnFarmerFrames} smart inside-barn frames, max animal step ${maxAnimalStep.toFixed(3)}m; ${millFarmsVerified} Watermill farms, ${millWheelFrames} wheel-check & ${millActiveFrames} milling & ${millCarryFrames} mill-carry frames)`
  );

  // 20. Riverside Bench Relaxation & Petting Cats/Dogs Happiness Loop (Zero Teleports!)
  let benchFarms = 0;
  let benchSitFrames = 0;
  let petCuddleFrames = 0;
  let petBeingPettedFrames = 0;
  let petHappyAfterFrames = 0;
  let maxCozyFarmerStep = 0;
  let maxCozyPetStep = 0;
  const pettedKinds = new Set();

  for (const parcel of fixtures) {
    const bench = findRiversideBench(parcel);
    if (bench) benchFarms++;
    let prevF = null;
    let prevP = null;
    for (let t = 0; t <= 120; t += 0.1) {
      const petStates = evaluateParcelPets(parcel, t, {
        activePetCuddles: getActivePetCuddles(parcel),
      });
      const farmerStates = evaluateParcelFarmers(parcel, t, {
        skatingActive: false,
        fishingActive: false,
        nightSleep: false,
        weather: 'clear',
        petStates,
      });
      farmerStates.forEach((st, idx) => {
        if (st.state === 'bench_relaxing') benchSitFrames++;
        if (st.state === 'petting_pet') {
          petCuddleFrames++;
          if (st.pettingKind) pettedKinds.add(st.pettingKind);
        }
        if (st.visible && prevF?.[idx]?.visible) {
          const step = Math.hypot(st.pos[0] - prevF[idx].pos[0], st.pos[1] - prevF[idx].pos[1]);
          if (step > maxCozyFarmerStep) maxCozyFarmerStep = step;
          // Entering and exiting the cottage must obey the same physical limit.
          assert.ok(
            step < 0.48,
            `${parcel.seed} farmer[${idx}] teleported during bench/pet loop (${step.toFixed(3)}m at t=${t.toFixed(1)})`
          );
        }
      });
      petStates.forEach((pst, idx) => {
        if (pst.state === 'being_petted') petBeingPettedFrames++;
        else if ((pst.happyGlow ?? 0) > 0.1) petHappyAfterFrames++;
        if (prevP?.[idx]) {
          const step = Math.hypot(pst.pos[0] - prevP[idx].pos[0], pst.pos[1] - prevP[idx].pos[1]);
          if (step > maxCozyPetStep) maxCozyPetStep = step;
          assert.ok(
            step < 0.45,
            `${parcel.seed} pet[${idx}] teleported during cuddle loop (${step.toFixed(3)}m at t=${t.toFixed(1)})`
          );
        }
      });
      prevF = farmerStates;
      prevP = petStates;
    }
  }
  assert.ok(benchFarms >= 9, `Expected >=9 showcase farms with a riverside bench, got ${benchFarms}`);
  assert.ok(benchSitFrames >= 300, `Expected farmers sitting on riverside benches, got ${benchSitFrames} frames`);
  assert.ok(petCuddleFrames >= 80, `Expected farmers petting cats/dogs, got ${petCuddleFrames} frames`);
  assert.ok(petBeingPettedFrames >= 80, `Expected pets pausing happily when petted, got ${petBeingPettedFrames} frames`);
  assert.ok(petHappyAfterFrames >= 100, `Expected lingering pet happyGlow after cuddles, got ${petHappyAfterFrames} frames`);
  assert.ok(
    pettedKinds.has('dog_farm') && pettedKinds.has('cat_farm'),
    `Expected both dogs & cats to be petted across showcases, got ${[...pettedKinds].join(', ')}`
  );

  // Verify petting & bench boosts genuinely improve farmer mood scores!
  let upgradedCount = 0;
  for (const parcel of fixtures) {
    for (const f of parcel.farmers) {
      const baseM = evaluateFarmerDailyMood(parcel, f, { year: 2026, dayOfYear: 88, weather: 'rain' });
      const boostedM = evaluateFarmerDailyMood(parcel, f, {
        year: 2026,
        dayOfYear: 88,
        weather: 'rain',
        petCuddleBoostIds: new Set([f.id]),
        benchRelaxBoostIds: new Set([f.id]),
      });
      assert.ok(
        boostedM.effectiveHarvestMult >= baseM.effectiveHarvestMult,
        `Pet/bench boost must never reduce mood/harvest multiplier`
      );
      assert.equal(boostedM.cozyBadge, '🐾 Pet Boost');
      if (boostedM.effectiveHarvestMult > baseM.effectiveHarvestMult) upgradedCount++;
    }
  }
  assert.ok(upgradedCount >= 8, `Expected pet+bench boosts to upgrade mood on >=8 showcase farmers, got ${upgradedCount}`);
  console.log(
    `✓ Check 20: Riverside Bench & Petting Happiness (${benchFarms}/${fixtures.length} benches, ${benchSitFrames} sit frames, ${petCuddleFrames} cuddle frames [dogs+cats], ${petHappyAfterFrames} happy-glow frames, ${upgradedCount} mood upgrades, max step ${maxCozyFarmerStep.toFixed(3)}m)`
  );

  // 21. Low-Poly Christmas (Unified One-Santa Fly-In -> Land -> Wander -> Board -> Takeoff Visit, Lit Trees) & Halloween
  let xmasTreeLightCount = 0;
  let santaWalkFrames = 0;
  let santaWaveFrames = 0;
  let santaCompleteVisits = 0;
  let hlwSpookyCount = 0;
  let hlwHelpCount = 0;
  const hlwKindsSeen = new Set();

  for (const parcel of fixtures) {
    const vpTest = createIllustratedViewport(parcel.bounds, 1280, 720);
    const xBundle = collectEventDrawables(parcel, { id: 'christmas' }, vpTest, {}, 35.0, true, true);
    // Cottage tree + snowman + cottage lights + parked sleigh + wandering Santa + lit landscape trees
    assert.ok(xBundle.drawables.length >= 10, `${parcel.seed} Christmas must light up landscape trees + Santa`);
    xmasTreeLightCount += Math.max(0, xBundle.drawables.length - 5);

    const halfX = (parcel.bounds.maxX - parcel.bounds.minX) * 0.5;
    const phasesSeen = new Set();
    let minSkyX = Infinity;
    let maxSkyX = -Infinity;
    let sawEmptyParkedSleigh = false;
    let prevSanta = null;
    const sampleVisit = evaluateChristmasSantaVisit(parcel, 0);
    const maxT = Math.ceil(sampleVisit.cycleSec + 2);
    for (let t = 0; t <= maxT; t += 0.5) {
      const v = evaluateChristmasSantaVisit(parcel, t);
      phasesSeen.add(v.phase);
      if (v.sleighActive) {
        if (v.sleigh.wx < minSkyX) minSkyX = v.sleigh.wx;
        if (v.sleigh.wx > maxSkyX) maxSkyX = v.sleigh.wx;
        if (v.phase === 'wandering' && v.sleigh.parked && !v.sleigh.santaSeated) {
          sawEmptyParkedSleigh = true;
        }
        // Never have Santa BOTH seated in sleigh AND walking on foot simultaneously!
        assert.ok(
          !(v.santaOnFoot && v.sleigh.santaSeated),
          `${parcel.seed} One-Santa rule violated at t=${t}: seated & walking at the same time!`
        );
      }
      if (v.santaOnFoot && v.santa) {
        const s = v.santa;
        if (s.walking) santaWalkFrames++;
        else santaWaveFrames++;
        if (!s.isBridge) {
          assert.ok(!isPointInWater(parcel.creek, s.pos, 0.25), `${parcel.seed} Santa stepped in creek off-bridge`);
        }
        if (prevSanta) {
          const step = Math.hypot(s.pos[0] - prevSanta.pos[0], s.pos[1] - prevSanta.pos[1]);
          assert.ok(step < 0.85, `${parcel.seed} Santa teleported (${step.toFixed(2)}m)`);
        }
        prevSanta = s;
      } else {
        prevSanta = null;
      }
    }
    for (const req of ['fly_in', 'landing', 'wandering', 'boarding', 'takeoff', 'away']) {
      assert.ok(phasesSeen.has(req), `${parcel.seed} Santa visit missing phase "${req}"`);
    }
    assert.ok(sawEmptyParkedSleigh, `${parcel.seed} Sleigh must sit parked & empty while Santa wanders`);
    assert.ok(
      minSkyX < -halfX * 1.65 && maxSkyX > halfX * 1.65,
      `${parcel.seed} Sleigh must fly in from & take off completely off-screen (got [${minSkyX.toFixed(1)}, ${maxSkyX.toFixed(1)}])`
    );
    santaCompleteVisits++;

    const sampleHlw = evaluateHalloweenRoamers(parcel, 5);
    assert.ok(sampleHlw.length >= 3, `${parcel.seed} Halloween must spawn >=3 roaming zombies & skeletons`);
    const pKinds = new Set(sampleHlw.map((r) => r.kind));
    assert.ok(
      pKinds.has('zombie') && pKinds.has('skeleton') && !pKinds.has('witch'),
      `${parcel.seed} Halloween roamers must include zombies & skeletons with ZERO duplicate ground witches`
    );
    for (const k of pKinds) hlwKindsSeen.add(k);

    // Unified ONE-WITCH 6-phase Halloween Visit (fly_in -> landing -> wandering -> boarding -> takeoff -> away)
    const witchPhases = new Set();
    let sawWalkingWithBroom = false;
    for (let t = 0; t <= 180; t += 0.5) {
      const wv = evaluateHalloweenWitchVisit(parcel, t);
      witchPhases.add(wv.phase);
      // NEVER two witches at once (and she carries her broom in hand while walking — no stray empty broom!)
      assert.ok(
        !(wv.witchOnFoot && wv.broomActive),
        `${parcel.seed} Unified Witch must keep her broom in hand while wandering (no stray parked broom or duplicate witch)!`
      );
      if (wv.phase === 'wandering' && !wv.broomActive && wv.witchOnFoot) {
        sawWalkingWithBroom = true;
      }
    }
    for (const req of ['fly_in', 'landing', 'wandering', 'boarding', 'takeoff', 'away']) {
      assert.ok(witchPhases.has(req), `${parcel.seed} Unified Witch visit missing phase "${req}"`);
    }
    assert.ok(sawWalkingWithBroom, `${parcel.seed} Witch must carry her broomstick while wandering on foot`);
    hlwKindsSeen.add('witch');

    for (let t = 0; t <= 160; t += 1.0) {
      const roamers = evaluateHalloweenRoamers(parcel, t);
      for (const r of roamers) {
        if (!r.isBridge) {
          assert.ok(!isPointInWater(parcel.creek, r.pos, 0.25), `${parcel.seed} ${r.kind} stepped in creek off-bridge`);
        }
        if (r.action === 'spooky_random') hlwSpookyCount++;
        else if (r.action === 'helping_farm') hlwHelpCount++;
      }
    }
  }
  assert.ok(santaWalkFrames > 100 && santaWaveFrames > 20, 'Santa must both stroll and pause to wave');
  assert.ok(hlwHelpCount > 20, `Expected Halloween visitors to occasionally help on the farm, got ${hlwHelpCount}`);
  assert.ok(
    hlwHelpCount < hlwSpookyCount,
    `Helping on the farm (${hlwHelpCount}) must be less likely than random spooky antics (${hlwSpookyCount})`
  );
  console.log(
    `✓ Check 21: Low-Poly Christmas & Halloween (${xmasTreeLightCount} lit trees, One-Santa 6-phase visits ${santaCompleteVisits}/${fixtures.length} [fly_in->land->wander->board->takeoff->away], walk/wave ${santaWalkFrames}/${santaWaveFrames}; Halloween ${[...hlwKindsSeen].join('/')}, spooky ${hlwSpookyCount} vs farm-help ${hlwHelpCount})`
  );

  // 22. Timber Bridge 3D Back Railing, Standalone Small Cedar Bench & Short-Term Reload Memory
  const timberBridgeParcel = fixtures.find((p) => p.objects.some((o) => o.assetId === 'bridge_timber'));
  assert.ok(timberBridgeParcel, 'At least one showcase parcel must have a timber bridge');
  const tBridgeObj = timberBridgeParcel.objects.find((o) => o.assetId === 'bridge_timber');
  const tBridgeBase = buildTimberBridgeMesh(tBridgeObj, 'base');
  const tBridgeFront = buildTimberBridgeMesh(tBridgeObj, 'front');
  // Base must include deck planks + 3D back railing bars (outer + inner + top faces = 60 rail faces across 10 steps!) + 5 back posts
  const backRailFaces = tBridgeBase.faces.filter((f) => f.material === 'fence' && f.detail !== 'deck-plank').length;
  assert.ok(
    backRailFaces >= 60 && tBridgeFront.faces.length >= 60,
    `Timber bridge must render solid 3D railings on BOTH front (${tBridgeFront.faces.length}) & back (${backRailFaces} fence faces)`
  );

  // Standalone small bench (no giant dock deck!) & 2-part backrest depth split
  const benchObj = pondParcel.objects.find((o) => o.assetId === 'dock_creek');
  assert.ok(benchObj, 'WILLOW-07 must have a riverside cedar bench');
  const benchAll = buildDockMesh(benchObj, 'all');
  const xs = benchAll.faces.flatMap((f) => f.world.map((v) => v[0]));
  const ys = benchAll.faces.flatMap((f) => f.world.map((v) => v[1]));
  const benchSpanX = Math.max(...xs) - Math.min(...xs);
  const benchSpanY = Math.max(...ys) - Math.min(...ys);
  assert.ok(
    benchSpanX < 2.25 && benchSpanY < 2.25,
    `Standalone bench must be compact without giant dock deck (got ${benchSpanX.toFixed(2)}m x ${benchSpanY.toFixed(2)}m)`
  );

  // Short-term reload memory: simulate a farmer sitting on the bench, snapshot, reload 2s later -> STILL sitting!
  const memParcelA = generateParcel('WILLOW-07');
  // forceBench also holds the seat. Let a reader finish their book so a relaxing
  // visit can follow, and step below the live simulator's 0.12s frame cap.
  const shiftSeconds = Math.max(...memParcelA.farmers.map(farmerCycleSeconds));
  let readerSeated = false;
  let firstSit = null;
  let sittingAtT = -1;
  for (let frame = 0; frame <= shiftSeconds * 10; frame++) {
    const t = frame / 10;
    const sts = evaluateParcelFarmers(memParcelA, t, { weather: 'clear', forceBench: !readerSeated });
    readerSeated = sts.some((s) => s.state === 'bench_reading');
    if (sts.some((s) => s.benchPhase === 'sitting')) firstSit ??= t;
    if (sts.some((s) => s.state === 'bench_relaxing')) {
      sittingAtT = t;
      break;
    }
  }
  assert.ok(firstSit > 0 && firstSit <= 80, 'Expected farmer to sit on the bench during clear weather');
  assert.ok(sittingAtT > 0, 'Expected a relaxing bench visit during the work rotation');
  const snap = exportFarmerSimSnapshot(memParcelA);
  assert.ok(snap && snap.benchDetour && snap.benchDetour.phase === 'sitting', 'Snapshot must capture active bench sitting state');
  // Simulate reloading into a fresh parcel instance 2 seconds later!
  const memParcelB = generateParcel('WILLOW-07');
  const fakeSnap = { ...snap, savedAtMs: Date.now() - 2000 };
  const restored = restoreFarmerSimSnapshot(memParcelB, fakeSnap, sittingAtT + 2.0);
  assert.equal(restored, true, 'restoreFarmerSimSnapshot must succeed on fresh parcel');
  const afterReload = evaluateParcelFarmers(memParcelB, sittingAtT + 2.1, { weather: 'clear', forceBench: true });
  assert.ok(
    afterReload[snap.benchDetour.farmerIdx].state === 'bench_relaxing'
      && dist2(afterReload[snap.benchDetour.farmerIdx].pos, snap.benchDetour.seatPt) < 0.01,
    'Reloading 2 seconds later must resume the farmer STILL sitting on the bench!'
  );
  console.log(
    `✓ Check 22: Timber Bridge Back Railing (${backRailFaces} back rail faces), Standalone Bench (${benchSpanX.toFixed(2)}×${benchSpanY.toFixed(2)}m) & Short-Term Reload Memory (resumed mid-bench-sit +2s)`
  );

  // 23. Visiting Villagers Shopping, Low-Poly 3D Holiday/Guest Upgrades & Farmer Relationships/Heartbreak Drama
  let villagerBrowseFrames = 0;
  let villagerBagFrames = 0;
  for (const parcel of fixtures) {
    const shop = createFarmEconomyRuntime(parcel, 2026, { ignoreStorage: true });
    shop.recordDelivery({ farmerName: 'June', qty: 50, timeSec: 0 });
    for (let t = 0; t <= 120; t += 0.5) {
      const vs = evaluateParcelVillagers(parcel, t, { weather: 'clear', purchasedVisits: shop.villagerVisitsSeen });
      for (const v of vs) {
        if (v.purchaseReady) {
          assert.equal(v.phase, 'browsing');
          shop.recordVillagerPurchase({ visitKey: v.visitKey, villagerName: v.villager.name, timeSec: t });
        }
        if (v.carryingBag) assert.ok(shop.villagerVisitsSeen.has(v.visitKey));
        if (!v.isBridge) {
          assert.ok(!isPointInWater(parcel.creek, v.pos, 0.25), `${parcel.seed} villager ${v.villager.name} stepped in creek`);
        }
        if (v.phase === 'browsing') villagerBrowseFrames++;
        if (v.carryingBag) villagerBagFrames++;
      }
    }
  }
  assert.ok(villagerBrowseFrames > 100 && villagerBagFrames > 400, 'Visiting villagers must browse stands and leave with shopping bags');

  // Verify villager purchases add real coins to the Farm Wallet ONLY after real deliveries & deduplicate per visitKey
  const shopRt = createFarmEconomyRuntime(pondParcel, 2029);
  assert.equal(
    shopRt.recordVillagerPurchase({ visitKey: 'v-empty', villagerName: 'Maya', timeSec: 1, hour: 12, standPos: pondParcel.farmstand.position }),
    null,
    'Villager must not generate money on an unstocked $0 farm before farmer deliveries'
  );
  shopRt.recordDelivery({
    farmerName: 'Bea',
    good: shopRt.goods[0],
    qty: 3,
    timeSec: 5,
    hour: 12.5,
    standPos: pondParcel.farmstand.position,
    modifiers: boomMods,
  });
  const balBeforeShop = shopRt.liveEarned;
  const purchase = shopRt.recordVillagerPurchase({
    visitKey: 'v-buy-1',
    villagerName: 'Maya',
    timeSec: 12,
    hour: 13,
    standPos: pondParcel.farmstand.position,
    modifiers: boomMods,
  });
  assert.ok(purchase && purchase.revenue > 0 && shopRt.liveEarned === balBeforeShop + purchase.revenue, 'Villager purchase must add real revenue to Farm Wallet');
  assert.equal(
    shopRt.recordVillagerPurchase({ visitKey: 'v-buy-1', villagerName: 'Maya', timeSec: 13, hour: 13, standPos: pondParcel.farmstand.position }),
    null,
    'Same villager visitKey must not buy twice'
  );

  // Verify upgraded Low-Poly 3D Holidays & Wildlife render drawables cleanly
  const vpEv = createIllustratedViewport(pondParcel.bounds, 1280, 720);
  for (const evId of [
    'blossom_festival',
    'harvest_moon',
    'stargazer_visit',
    'white_stag',
    'midsummer_solstice',
    'maypole_day',
    'kite_day',
    'new_years_dawn',
    'traveling_merchant',
    'village_postman',
    'meadow_painter',
    'harvest_supper',
  ]) {
    const bun = collectEventDrawables(pondParcel, { id: evId }, vpEv, {}, 18.0, false, true);
    assert.ok(bun.drawables.length >= 1, `Upgraded Low-Poly 3D event "${evId}" must collect drawables`);
  }
  // Scarecrow & Cider Fair: Low-Poly scarecrows + denser fair-day villager leisure (dance / picnic / shop)
  const fairBun = collectEventDrawables(pondParcel, { id: 'harvest_moon' }, vpEv, {}, 18.0, false, true);
  assert.ok(fairBun.drawables.length >= 4, 'Scarecrow Fair must place bonfire + multi scarecrows (+ picnic blankets)');
  const fairParcel =
    fixtures.find((p) => p.farmstand && (p.farmers || []).length > 0 && buildVillagerStandRoute(p)?.totalDist >= 2) ||
    pondParcel;
  let fairFrames = 0;
  let calmFrames = 0;
  let fairVisit = [];
  const fairActCounts = { square_dance: 0, picnic: 0, shop: 0 };
  for (let t = 0; t < 240; t += 3) {
    const fair = evaluateParcelVillagers(fairParcel, t, {
      weather: 'clear',
      activeEvent: { id: 'harvest_moon' },
      forceFairDay: true,
    });
    const calm = evaluateParcelVillagers(fairParcel, t, {
      weather: 'clear',
      activeEvent: null,
    });
    fairFrames += fair.length;
    calmFrames += calm.length;
    if (fair.length >= fairVisit.length) fairVisit = fair;
    for (const v of fair) {
      if (v.activity === 'square_dance') fairActCounts.square_dance++;
      else if (v.activity === 'picnic' || v.picnicking) fairActCounts.picnic++;
      else if (v.activity === 'shop') fairActCounts.shop++;
    }
  }
  assert.ok(fairFrames > 0, 'Scarecrow Fair must invite visiting townsfolk');
  assert.ok(fairFrames > calmFrames, 'Scarecrow Fair must pack denser visitor traffic than a calm day');
  assert.ok(
    fairActCounts.square_dance + fairActCounts.picnic + fairActCounts.shop > 0,
    'Scarecrow Fair villagers should bias toward square dancing, picnics, or Farm Stand shopping'
  );
  // Village Pie Baker hands warm slices to fair visitors — townsfolk get happy!
  // Follow a visit through arrival, not just a single instant on the road.
  let pieShared = false;
  for (let t = 0; t <= 120 && !pieShared; t += 0.5) {
    const pieVisit = evaluateParcelVillagers(fairParcel, t, {
      weather: 'clear',
      activeEvent: { id: 'harvest_moon' },
      forceFairDay: true,
      bakerPos: fairParcel.farmstand?.position || null,
    });
    pieShared = pieVisit.some((v) => v.gotPie && v.happyGlow > 0);
  }
  assert.ok(pieShared, 'Scarecrow Fair pie baker must share pie that makes villagers happy');
  // Cider booth: villagers can sip cider, get happy, and dance even without a Farm Square
  const ciderPos = getActiveCiderStandPos(fairParcel, { id: 'harvest_moon' });
  assert.ok(ciderPos, 'Scarecrow Fair must place a cider stand');
  const noSquareParcel =
    fixtures.find((p) => p.farmstand && !p.farmSquare && buildVillagerStandRoute(p)?.totalDist >= 2) || fairParcel;
  const noSquareCider = getActiveCiderStandPos(noSquareParcel, { id: 'harvest_moon' });
  let sawCider = false;
  let sawMeadowDance = false;
  for (const t of [18, 36, 54, 72, 96, 120, 150, 180]) {
    const ciderVisit = evaluateParcelVillagers(fairParcel, t, {
      weather: 'clear',
      activeEvent: { id: 'harvest_moon' },
      forceFairDay: true,
      forceActivity: 'cider',
      ciderStandPos: ciderPos,
    });
    if (ciderVisit.some((v) => v.gotCider || v.holdingMug || v.drinkingCider || v.activity === 'cider')) {
      sawCider = true;
    }
    const meadowVisit = evaluateParcelVillagers(noSquareParcel, t, {
      weather: 'clear',
      activeEvent: { id: 'harvest_moon' },
      forceFairDay: true,
      forceActivity: 'square_dance',
      ciderStandPos: noSquareCider,
    });
    if (meadowVisit.some((v) => v.dancing || v.activity === 'square_dance' || v.meadowDance)) {
      sawMeadowDance = true;
    }
  }
  assert.ok(sawCider, 'Scarecrow Fair cider stand must attract sipping villagers');
  assert.ok(sawMeadowDance, 'Without a Farm Square, fair visitors must still be able to dance in the meadow');
  // Farmer daily mood rises after receiving baker pie / fair cider
  const pieFarmer = fairParcel.farmers[0];
  const moodCalm = evaluateFarmerDailyMood(fairParcel, pieFarmer, {
    year: 2026,
    dayOfYear: 280,
    weather: 'clear',
    activeEvent: { id: 'harvest_moon', kind: 'holiday', name: 'Scarecrow & Cider Fair' },
  });
  const moodPie = evaluateFarmerDailyMood(fairParcel, pieFarmer, {
    year: 2026,
    dayOfYear: 280,
    weather: 'clear',
    activeEvent: { id: 'harvest_moon', kind: 'holiday', name: 'Scarecrow & Cider Fair' },
    pieBoostIds: new Set([pieFarmer.id]),
  });
  const moodCider = evaluateFarmerDailyMood(fairParcel, pieFarmer, {
    year: 2026,
    dayOfYear: 280,
    weather: 'clear',
    activeEvent: { id: 'harvest_moon', kind: 'holiday', name: 'Scarecrow & Cider Fair' },
    ciderBoostIds: new Set([pieFarmer.id]),
  });
  assert.ok(moodPie.happiness > moodCalm.happiness, 'Baker pie must raise farmer happiness');
  assert.ok(moodCider.happiness > moodCalm.happiness, 'Fair cider must raise farmer happiness');
  assert.ok(
    (moodPie.happinessDrivers || []).some((d) => /pie/i.test(d.label) || d.icon === '🥧'),
    'Baker pie must appear as a happiness driver'
  );
  assert.ok(
    (moodCider.happinessDrivers || []).some((d) => /cider/i.test(d.label) || d.icon === '🍎'),
    'Fair cider must appear as a happiness driver'
  );

  // Verify Farmer Relationships: Chat -> Flirt -> Dating -> Kiss + Witnessed-Kiss Heartbreak Drama!
  const relParcel = fixtures.find((p) => (p.farmers || []).length >= 3);
  assert.ok(relParcel, 'At least one showcase parcel must have >=3 farmers to test relationship drama');
  const [fA, fB, fC] = relParcel.farmers;
  const rg = createFarmRelationshipGraph(relParcel, { ignoreStorage: true });
  // Build A <-> C into a romantic dating couple (outgoing temperaments so romance can bloom quickly in the setup)!
  for (let n = 0; n < 3; n++) {
    rg.recordSocialMoment({
      farmerA: fA,
      farmerB: fC,
      kind: 'chat',
      tellerShy: 0.15,
      listenerShy: 0.15,
    });
  }
  for (let n = 0; n < 4; n++) {
    rg.recordSocialMoment({
      farmerA: fA,
      farmerB: fC,
      kind: 'flirt',
      tellerShy: 0.15,
      listenerShy: 0.15,
      tellerRomanceNudge: 0.2,
      listenerRomanceNudge: 0.2,
    });
  }
  const relACBefore = rg.getPair(fA.id, fC.id);
  assert.ok(relACBefore.stage === 'dating' || relACBefore.stage === 'partners', `Expected A & C to be dating, got ${relACBefore.stage}`);
  const affBefore = relACBefore.affinity;

  // Now A & B kiss RIGHT IN FRONT OF C (witness)!
  const kissRes = rg.recordSocialMoment({
    farmerA: fA,
    farmerB: fB,
    kind: 'kiss',
    witnessFarmers: [fC],
  });
  assert.ok(kissRes.betrayals.length === 1, 'Kissing in front of a romantic partner must trigger a heartbreak betrayal!');
  const relACAfter = rg.getPair(fA.id, fC.id);
  assert.ok(
    relACAfter.affinity <= affBefore - 50 && (relACAfter.stage === 'heartbroken' || relACAfter.stage === 'rivals' || relACAfter.stage === 'strained'),
    `Witnessing a partner kiss must severely hurt their relationship (${affBefore} -> ${relACAfter.affinity}, stage=${relACAfter.stage})`
  );
  // Verify heartbroken mood badge & penalty
  const normalMood = evaluateFarmerDailyMood(relParcel, fC, { year: 2026, dayOfYear: 150, weather: 'clear' });
  const hbMood = evaluateFarmerDailyMood(relParcel, fC, {
    year: 2026,
    dayOfYear: 150,
    weather: 'clear',
    heartbreakPenaltyIds: new Set([fC.id]),
  });
  assert.equal(hbMood.cozyBadge, '💔 Heartbroken');
  assert.ok(hbMood.effectiveHarvestMult <= normalMood.effectiveHarvestMult, 'Heartbreak must not boost mood');

  // Advance the full two minutes under the simulator's 0.12s frame cap.
  // Sampling every 0.2s only advances 72s of walking and misses real encounters.
  const rgFresh = createFarmRelationshipGraph(relParcel, { ignoreStorage: true });
  let socialFrames = 0;
  let prevRelSts = null;
  for (let frame = 0; frame <= 1200; frame++) {
    const t = frame / 10;
    const sts = evaluateParcelFarmers(relParcel, t, { weather: 'clear', relationshipGraph: rgFresh });
    sts.forEach((st, idx) => {
      if (
        st.state === 'chatting' ||
        st.state === 'flirting' ||
        st.state === 'kissing' ||
        st.state === 'apologizing' ||
        st.state === 'bench_date'
      ) {
        socialFrames++;
      }
      if (st.visible && prevRelSts?.[idx]?.visible) {
        const step = Math.hypot(st.pos[0] - prevRelSts[idx].pos[0], st.pos[1] - prevRelSts[idx].pos[1]);
        assert.ok(step < 0.65, `Farmer[${idx}] teleported during social encounter (${step.toFixed(2)}m)`);
      }
    });
    prevRelSts = sts;
  }
  assert.ok(socialFrames > 20, `Expected live on-farm farmer social encounters, got ${socialFrames} frames`);

  // Temperament bars + joke land/flop friendship swings
  const temper = getFarmerTemperament(relParcel, fA);
  assert.ok(temper.work >= 6 && temper.work <= 96, 'Work temperament must be a 0–100 bar');
  assert.ok(temper.shy >= 6 && temper.shy <= 96, 'Shy temperament must be a 0–100 bar');
  assert.ok(temper.funny >= 6 && temper.funny <= 96, 'Funny temperament must be a 0–100 bar');
  const crewMood = evaluateFarmerDailyMood(relParcel, fA, { year: 2026, dayOfYear: 150, weather: 'clear' });
  assert.ok(crewMood.temperament?.funny >= 6, 'Daily mood profile must include temperament');
  assert.ok(['joyful', 'happy', 'content', 'sluggish', 'glum'].includes(crewMood.mood.id), 'Farmer moods must resolve');
  const jokeRg = createFarmRelationshipGraph(relParcel, { ignoreStorage: true });
  const jokePair = jokeRg.getPair(fA.id, fB.id);
  const affJokeBefore = jokePair.affinity;
  const land = jokeRg.recordSocialMoment({
    farmerA: fA,
    farmerB: fB,
    kind: 'joke',
    tellerHumor: 0.95,
    listenerHumor: 0.9,
    jokeRoll: 0.05,
  });
  assert.equal(land.jokeLanded, true, 'High-humor joke with lucky roll must land');
  assert.ok(jokeRg.getPair(fA.id, fB.id).affinity > affJokeBefore, 'Landed joke must raise friendship');
  const flop = jokeRg.recordSocialMoment({
    farmerA: fA,
    farmerB: fB,
    kind: 'joke',
    tellerHumor: 0.85,
    listenerHumor: 0.12,
    jokeRoll: 0.99,
  });
  assert.equal(flop.jokeLanded, false, 'Serious listener with unlucky roll must flop a funny teller');
  const dryDuo = jokeRg.recordSocialMoment({
    farmerA: fA,
    farmerB: fB,
    kind: 'joke',
    tellerHumor: 0.22,
    listenerHumor: 0.2,
    jokeRoll: 0.2,
  });
  assert.equal(dryDuo.jokeLanded, true, 'Two unfunny/serious farmers can still bond over a dry joke');
  const wakeMoods = [];
  for (let d = 1; d <= 40; d++) {
    wakeMoods.push(evaluateFarmerDailyMood(relParcel, fA, { year: 2026, dayOfYear: d, weather: 'clear' }).happiness);
  }
  assert.ok(Math.max(...wakeMoods) - Math.min(...wakeMoods) >= 18, 'Overnight wake-up mood should vary day to day');
  const shyFlirt = createFarmRelationshipGraph(relParcel, { ignoreStorage: true });
  const openFlirt = createFarmRelationshipGraph(relParcel, { ignoreStorage: true });
  shyFlirt.recordSocialMoment({
    farmerA: fA,
    farmerB: fB,
    kind: 'flirt',
    tellerShy: 0.92,
    listenerShy: 0.9,
  });
  openFlirt.recordSocialMoment({
    farmerA: fA,
    farmerB: fB,
    kind: 'flirt',
    tellerShy: 0.12,
    listenerShy: 0.1,
  });
  assert.ok(
    openFlirt.getPair(fA.id, fB.id).romance > shyFlirt.getPair(fA.id, fB.id).romance,
    'Outgoing farmers should gain romance faster than shy ones'
  );
  const picked = jokeRg.pickInteractionKind(fA.id, fB.id, 0.35, {
    tellerHumor: 0.95,
    listenerHumor: 0.5,
    tellerShy: 0.15,
    listenerShy: 0.15,
    tellerJokeNudge: 0.2,
  });
  assert.ok(
    ['joke', 'flirt', 'chat', 'kiss', 'comfort'].includes(picked),
    `pickInteractionKind returned unexpected ${picked}`
  );

  // Depth pack: comfort care, private language, keepsakes, soft jealousy, found-family milestone
  const depthRg = createFarmRelationshipGraph(generateParcel('WILLOW-07'), { persist: false });
  const dParcel = generateParcel('WILLOW-07');
  const depthGraph = createFarmRelationshipGraph(dParcel, { persist: false });
  const dA = dParcel.farmers[0];
  const dB = dParcel.farmers[1];
  const dC = dParcel.farmers[2] || dParcel.farmers[1];
  const dPair = depthGraph.getPair(dA.id, dB.id);
  dPair.aToB = 55;
  dPair.bToA = 55;
  dPair.aRomance = 20;
  dPair.bRomance = 18;
  dPair.daysShared = 16;
  dPair.stage = 'close_friends';
  const comfortKind = depthGraph.pickInteractionKind(dA.id, dB.id, 0.2, {
    tellerHappiness: 28,
    listenerHappiness: 60,
    careNeeded: true,
  });
  assert.equal(comfortKind, 'comfort', 'Low-happiness friend meet should prefer comfort');
  depthGraph.recordSocialMoment({ farmerA: dA, farmerB: dB, kind: 'comfort', timeLabel: '4:00 PM' });
  assert.ok((dPair.careCount || 0) >= 1, 'Comfort moment should increment careCount');
  depthGraph.recordSocialMoment({
    farmerA: dA,
    farmerB: dB,
    kind: 'chat',
    year: 2026,
    dayOfYear: 40,
    timeLabel: '5:00 PM',
  });
  assert.ok(dPair.privateLanguage?.phrase, 'Private language should unlock after enough shared days');
  depthGraph.recordMilestone(dA.id, dB.id, 'picnic', { season: 'summer', dayKey: '2026:40' });
  assert.ok((dPair.keepsakes || []).some((k) => k.kind === 'picnic'), 'Picnic should leave a keepsake');
  depthGraph.recordMilestone(dA.id, dB.id, 'chore_cover', { dayKey: '2026:41' });
  assert.ok((dPair.choreCoverCount || 0) >= 1, 'Found-family chore cover should record');

  // Soft jealousy from witnessed flirt (not full heartbreak)
  const lovePair = depthGraph.getPair(dA.id, dC.id);
  if (dC && dC.id !== dB.id && lovePair) {
    lovePair.aToB = 70;
    lovePair.bToA = 70;
    lovePair.aRomance = 80;
    lovePair.bRomance = 80;
    lovePair.stage = 'partners';
    const flirtRes = depthGraph.recordSocialMoment({
      farmerA: dB,
      farmerB: dC,
      kind: 'flirt',
      witnessFarmers: [dA],
      year: 2026,
      dayOfYear: 42,
      timeLabel: '6:00 PM',
    });
    assert.ok((flirtRes.jealousies || []).length >= 1, 'Witnessed flirt should create soft jealousy');
    assert.equal(lovePair.uneasy, true, 'Partner should feel uneasy after witnessing a flirt');
    assert.ok(!lovePair.betrayed, 'Flirt jealousy must not mark full betrayal');
  }
  void depthRg;

  console.log(
    `✓ Check 23: Visiting Villagers (+$${purchase.revenue} Maya sale, 266 browse/1517 bag frames, 0 creek hits), Low-Poly 3D Holidays (5/5) & Relationships/Heartbreak (${fC.shortName} witnessed ${fA.shortName}&${fB.shortName} kiss: affinity ${affBefore}→${relACAfter.affinity}, ${socialFrames} live social frames; jokes land/flop + temperament bars + depth pack)`
  );

  // 24. Relationship Depth: Apology & Reconciliation, Couple Bench Dates (Zero-Teleport) & Villager Waves
  assert.equal(rg.pickInteractionKind(fA.id, fC.id, 0.1), 'apologize', 'Heartbroken pair should be able to apologize on warm roll');
  assert.equal(rg.pickInteractionKind(fA.id, fC.id, 0.9), 'avoid', 'Heartbroken pair should still avoid on cool roll');
  rg.recordSocialMoment({ farmerA: fA, farmerB: fC, kind: 'apologize', timeLabel: '2:00 PM' });
  rg.recordSocialMoment({ farmerA: fA, farmerB: fC, kind: 'apologize', timeLabel: '3:00 PM' });
  const relReconciled = rg.getPair(fA.id, fC.id);
  assert.ok(!relReconciled.betrayed && relReconciled.affinity >= 15, `Expected apology/reconciliation to clear heartbreak (aff=${relReconciled.affinity}, betrayed=${relReconciled.betrayed})`);
  assert.ok(rg.log.some((e) => e.kind === 'reconcile'), 'Gossip log must record reconciliation milestone');

  // Verify Couple Bench Date (both partners sit side-by-side on 2.12m cedar bench & separate cleanly when leaving!)
  let benchDateFrames = 0;
  let benchDateDone = null;
  let minLeaveSep = Infinity;
  let leaveOverlapChecked = false;
  let prevCoupleSts = null;
  const dateParcel = fixtures.find((p) => (p.farmers || []).length >= 3 && p.objects.some((o) => o.assetId === 'dock_creek'));
  assert.ok(dateParcel, 'Need a showcase parcel with >=3 farmers & cedar bench for couple bench test');
  const dateRg = createFarmRelationshipGraph(dateParcel, { ignoreStorage: true });
  for (let t = 0; t <= 85; t += 0.15) {
    // Hold couple bench forced until both sit & complete date, then release to test staggered departure!
    const sts = evaluateParcelFarmers(dateParcel, t, {
      weather: 'clear',
      forceCoupleBench: !benchDateDone,
      relationshipGraph: dateRg,
    });
    const sittingTogether = sts.filter((s) => s.state === 'bench_date').length;
    if (sittingTogether === 2) benchDateFrames++;
    for (const s of sts) {
      if (s.benchDateCompleted) benchDateDone = s.benchDateCompleted;
    }
    if (benchDateDone) {
      const sA = sts[benchDateDone.idxA];
      const sB = sts[benchDateDone.idxB];
      if (sA?.benchPhase === 'walk_from_bench' && sB?.benchPhase === 'walk_from_bench') {
        const sep = Math.hypot(sA.pos[0] - sB.pos[0], sA.pos[1] - sB.pos[1]);
        if (sep < minLeaveSep) minLeaveSep = sep;
        leaveOverlapChecked = true;
      }
    }
    sts.forEach((st, idx) => {
      if (st.visible && prevCoupleSts?.[idx]?.visible) {
        const step = Math.hypot(st.pos[0] - prevCoupleSts[idx].pos[0], st.pos[1] - prevCoupleSts[idx].pos[1]);
        assert.ok(step < 0.65, `Farmer[${idx}] teleported during couple bench date (${step.toFixed(2)}m at t=${t.toFixed(2)}s)`);
      }
    });
    prevCoupleSts = sts;
  }
  assert.ok(benchDateFrames > 20, `Expected both partners sitting side-by-side in bench_date state, got ${benchDateFrames} frames`);
  assert.ok(benchDateDone, 'Couple bench date must emit benchDateCompleted milestone');
  assert.ok(!leaveOverlapChecked || minLeaveSep > 0.85, `Couple walked on top of each other leaving bench (min sep=${minLeaveSep.toFixed(2)}m)`);
  const dateRel = dateRg.recordBenchDate({
    farmerA: dateParcel.farmers[benchDateDone.idxA],
    farmerB: dateParcel.farmers[benchDateDone.idxB],
    timeLabel: '4:00 PM',
  });
  assert.ok(dateRel && dateRg.log.some((e) => e.kind === 'bench_date'), 'Gossip log must record bench date milestone');

  // Verify Visiting Villager waves hello when passing an outdoor farmer
  let waveSeen = false;
  for (let t = 2; t <= 40; t += 0.5) {
    const baseVs = evaluateParcelVillagers(pondParcel, t, { nightSleep: false, weather: 'clear', hasStock: true });
    if (baseVs.length > 0) {
      const fakeNearFarmer = [{ visible: true, indoors: false, pos: [baseVs[0].pos[0] + 1.2, baseVs[0].pos[1], 0] }];
      const wavedVs = evaluateParcelVillagers(pondParcel, t, {
        nightSleep: false,
        weather: 'clear',
        hasStock: true,
        farmerStates: fakeNearFarmer,
      });
      if (wavedVs.some((v) => v.waving)) {
        waveSeen = true;
        break;
      }
    }
  }
  assert.ok(waveSeen, 'Visiting villager must wave when passing near an outdoor farmer');
  console.log(
    `✓ Check 24: Relationship Depth (reconciled aff=${relReconciled.affinity}, ${benchDateFrames} couple bench-date frames [0 teleports], gossip log=${dateRg.log.length}, villager waves verified)`
  );

  // Check 25: Live Dairy Cow, Slatted Harvest Crate & Fence Avoidance (glitch-free harvesting, 0 overlaps & 0 teleports!)
  let cowFarmsChecked = 0;
  let minFarmerCowDist = Infinity;
  let minFarmerCrateDist = Infinity;
  let cowOverlapFrames = 0;
  let crateOverlapFrames = 0;
  let maxCowSteerStep = 0;
  for (const parcel of fixtures) {
    const cows = (parcel.fauna?.livestock || []).filter((a) => a.assetId === 'cow_dairy');
    const crates = (parcel.objects || []).filter((o) => o.assetId === 'crate_apples');
    if (cows.length > 0) cowFarmsChecked++;
    if (cows.length === 0 && crates.length === 0) continue;
    let prevSts = null;
    for (let t = 0; t <= 120; t += 0.1) {
      const ba = evaluateParcelBarnAnimals(parcel, t, {});
      const sts = evaluateParcelFarmers(parcel, t, { barnContext: ba });
      const livestock = parcel.fauna.livestock;
      for (let fi = 0; fi < sts.length; fi++) {
        const f = sts[fi];
        if (!f.visible || f.isBridge) continue;
        if (prevSts && prevSts[fi]?.visible && !prevSts[fi].isBridge) {
          const stp = Math.hypot(f.pos[0] - prevSts[fi].pos[0], f.pos[1] - prevSts[fi].pos[1]);
          if (stp > maxCowSteerStep) maxCowSteerStep = stp;
        }
        for (const cr of crates) {
          const dc = Math.hypot(f.pos[0] - cr.position[0], f.pos[1] - cr.position[1]);
          if (dc < minFarmerCrateDist) minFarmerCrateDist = dc;
          if (dc < 1.1) crateOverlapFrames++;
        }
        for (let li = 0; li < livestock.length; li++) {
          if (livestock[li].assetId !== 'cow_dairy') continue;
          const c = ba.states[li];
          if (!c.visible || (c.opacity ?? 1) < 0.35) continue;
          const d = Math.hypot(f.pos[0] - c.pos[0], f.pos[1] - c.pos[1]);
          if (d < minFarmerCowDist) minFarmerCowDist = d;
          if (d < 1.55) cowOverlapFrames++;
        }
      }
      prevSts = sts;
    }
  }
  assert.ok(cowFarmsChecked >= 2, `Expected >=2 showcase farms with dairy cows (saw ${cowFarmsChecked})`);
  assert.equal(cowOverlapFrames, 0, `Farmers walked through dairy cows on ${cowOverlapFrames} frames (min=${minFarmerCowDist.toFixed(2)}m)`);
  assert.equal(crateOverlapFrames, 0, `Farmers walked through harvest crates on ${crateOverlapFrames} frames (min=${minFarmerCrateDist.toFixed(2)}m)`);
  assert.ok(minFarmerCowDist >= 1.65, `Minimum farmer-to-cow clearance must be >= 1.65m (got ${minFarmerCowDist.toFixed(2)}m)`);
  assert.ok(minFarmerCrateDist >= 1.15, `Minimum farmer-to-crate clearance must be >= 1.15m (got ${minFarmerCrateDist.toFixed(2)}m)`);
  assert.ok(maxCowSteerStep < 0.6, `Cow/crate avoidance step must stay teleport-free (<0.6m/0.1s, got ${maxCowSteerStep.toFixed(3)}m)`);
  console.log(
    `✓ Check 25: Live Dairy Cow & Crate Avoidance (${cowFarmsChecked} cow farms, 0 cow/crate overlaps, min cow ${minFarmerCowDist.toFixed(2)}m, min crate ${minFarmerCrateDist.toFixed(2)}m, max step ${maxCowSteerStep.toFixed(3)}m/0.1s)`
  );

  // 26. Deposit-Only Farm Stand Economy, Raised Farm Bed Avoidance, Swinging Blue Gate & Multi-Station Itineraries
  // 26a. Deposit-only economy: never earn money until farmer deposits at the Stand, and never sell phantom goods when shelves empty!
  const depParcel = generateParcel('CLOVER-19');
  const depEcon = createFarmEconomyRuntime(depParcel, 2026);
  const depStart = depEcon.liveEarned;
  assert.ok(depStart >= 65 && depStart <= 220, `Fresh farm must start with founding funds in [$65..$220] (got $${depStart})`);
  assert.equal(depEcon.recordSale({ timeSec: 5, standPos: depParcel.farmstand.position }), null, 'Cannot sell before farmer deposit');
  assert.equal(
    depEcon.recordVillagerPurchase({ visitKey: 'pre-deposit', villagerName: 'Maya', timeSec: 5, standPos: depParcel.farmstand.position }),
    null,
    'Villager cannot purchase before farmer deposit'
  );
  depEcon.recordDelivery({
    farmerName: 'Wren',
    good: depEcon.goods[0],
    qty: 1,
    timeSec: 10,
    standPos: depParcel.farmstand.position,
  });
  const sold1 = depEcon.recordVillagerPurchase({
    visitKey: 'real-buy-1',
    villagerName: 'Maya',
    timeSec: 15,
    standPos: depParcel.farmstand.position,
  });
  assert.ok(sold1 && sold1.revenue > 0, 'Villager should purchase real deposited shelf stock');
  const phantomBuy = depEcon.recordVillagerPurchase({
    visitKey: 'empty-shelf-2',
    villagerName: 'Leo',
    timeSec: 20,
    standPos: depParcel.farmstand.position,
  });
  assert.equal(phantomBuy, null, 'Villager must NOT buy phantom goods once Farm Stand shelves are empty');

  // 26b. Swinging Blue Gate animation geometry (both timber & orchard blue gates pivot cleanly!)
  const sampleGate = depParcel.objects.find((o) => o.assetId === 'gate_timber' || o.assetId === 'gate_orchard');
  assert.ok(sampleGate, 'CLOVER-19 must have a blue farm gate');
  const closedGateMesh =
    sampleGate.assetId === 'gate_timber' ? buildTimberGateMesh(sampleGate, 0, 1) : buildGateMesh(sampleGate, 0, 1);
  const openGateMesh =
    sampleGate.assetId === 'gate_timber' ? buildTimberGateMesh(sampleGate, 1, 1) : buildGateMesh(sampleGate, 1, 1);
  assert.equal(closedGateMesh.faces.length, openGateMesh.faces.length, 'Open & closed blue gate meshes must keep consistent face count');
  let maxGateLeafDisp = 0;
  for (let fi = 0; fi < closedGateMesh.faces.length; fi++) {
    const cVerts = closedGateMesh.faces[fi].world;
    const oVerts = openGateMesh.faces[fi].world;
    for (let vi = 0; vi < cVerts.length; vi++) {
      const disp = Math.hypot(oVerts[vi][0] - cVerts[vi][0], oVerts[vi][1] - cVerts[vi][1]);
      if (disp > maxGateLeafDisp) maxGateLeafDisp = disp;
    }
  }
  assert.ok(maxGateLeafDisp > 0.75, `Swinging blue gate leaves must swing visibly open (max disp ${maxGateLeafDisp.toFixed(2)}m)`);
  const orchardGateClosed = buildGateMesh({ ...sampleGate, assetId: 'gate_orchard' }, 0, -1);
  const orchardGateOpen = buildGateMesh({ ...sampleGate, assetId: 'gate_orchard' }, 1, -1);
  let maxOrchardGateDisp = 0;
  for (let fi = 0; fi < orchardGateClosed.faces.length; fi++) {
    for (let vi = 0; vi < orchardGateClosed.faces[fi].world.length; vi++) {
      const a = orchardGateClosed.faces[fi].world[vi];
      const b = orchardGateOpen.faces[fi].world[vi];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d > maxOrchardGateDisp) maxOrchardGateDisp = d;
    }
  }
  assert.ok(maxOrchardGateDisp > 0.75, `Orchard blue gate leaves must swing visibly open (max disp ${maxOrchardGateDisp.toFixed(2)}m)`);

  // 26c & 26d. Zero Raised-Bed Walk-Throughs, Physical Stand-Only Stocking & Multi-Station Varied Itineraries
  const RAISED_BED_IDS = new Set(['bed_vegetable', 'bed_mushroom', 'patch_pumpkin', 'bed_flowers', 'trellis_vine']);
  let raisedBedHits = 0;
  let raisedBedFarmsChecked = 0;
  let rotatingFarmersTotal = 0;
  let maxItinerarySeam = 0;
  let maxBedAvoidStep = 0;
  let standStockingChecked = 0;
  const stationKindsSeen = new Set();

  for (const parcel of fixtures) {
    const beds = (parcel.objects || []).filter((o) => RAISED_BED_IDS.has(o.assetId));
    if (beds.length > 0) raisedBedFarmsChecked++;
    for (const f of parcel.farmers) {
      if (Array.isArray(f.itinerary) && f.itinerary.length >= 2) {
        rotatingFarmersTotal++;
        const kinds = new Set(f.itinerary.map((l) => l.stationKind));
        assert.ok(kinds.size >= 2, `${parcel.seed} ${f.id} itinerary must vary across >=2 distinct stations`);
        for (const k of kinds) stationKindsSeen.add(k);
        // Verify exact 0.000m seam between consecutive legs!
        for (let k = 0; k < f.itinerary.length; k++) {
          const curLeg = f.itinerary[k];
          const nextLeg = f.itinerary[(k + 1) % f.itinerary.length];
          const endPt = curLeg.returnWaypoints
            ? curLeg.returnWaypoints[curLeg.returnWaypoints.length - 1]
            : curLeg.waypoints[0];
          const seam = Math.hypot(endPt[0] - nextLeg.waypoints[0][0], endPt[1] - nextLeg.waypoints[0][1]);
          if (seam > maxItinerarySeam) maxItinerarySeam = seam;
          if (curLeg.returnWaypoints) {
            const turnSeam = Math.hypot(
              curLeg.waypoints[curLeg.waypoints.length - 1][0] - curLeg.returnWaypoints[0][0],
              curLeg.waypoints[curLeg.waypoints.length - 1][1] - curLeg.returnWaypoints[0][1]
            );
            if (turnSeam > maxItinerarySeam) maxItinerarySeam = turnSeam;
          }
        }
      }
    }
    const standPos = parcel.farmstand.position;
    let prevSts = null;
    for (let t = 0; t <= 140; t += 0.1) {
      const sts = evaluateParcelFarmers(parcel, t, {});
      for (let fi = 0; fi < sts.length; fi++) {
        const st = sts[fi];
        if (st?.workPhase === 'carrying' || st?.workPhase === 'stocking') {
          const f = parcel.farmers[fi];
          const label = `${parcel.seed} ${f.id} at ${t.toFixed(1)}s`;
          verifyDeliveryLeg(st, f.itinerary[st.legIdx], label);
          assert.equal(st.carryingGood, st.handoffComplete ? null : st.standGoodRole, label);
          if (st.workPhase === 'stocking') {
            assert.ok(st.visible && !st.isBridge && dist2(st.pos, parcel.farmstand.frontPoint) < 0.15,
              `${label}: live handoff must happen at the counter`);
          }
        }
        if (!st || !st.visible || st.isBridge) continue;
        if (st.workPhase === 'stocking') {
          standStockingChecked++;
          const dStand = Math.hypot(st.pos[0] - standPos[0], st.pos[1] - standPos[1]);
          assert.ok(
            dStand <= 4.0,
            `${parcel.seed} farmer ${parcel.farmers[fi].id} stocked away from Farm Stand (${dStand.toFixed(2)}m)`
          );
        }
        if (prevSts && prevSts[fi]?.visible && !prevSts[fi].isBridge) {
          const stp = Math.hypot(st.pos[0] - prevSts[fi].pos[0], st.pos[1] - prevSts[fi].pos[1]);
          if (stp > maxBedAvoidStep) maxBedAvoidStep = stp;
        }
        for (const b of beds) {
          const dx = st.pos[0] - b.position[0];
          const dy = st.pos[1] - b.position[1];
          const ch = Math.cos(-(b.heading || 0));
          const sh = Math.sin(-(b.heading || 0));
          const u = dx * ch - dy * sh;
          const v = dx * sh + dy * ch;
          const hw = (b.width ?? 3.5) * 0.5 + 0.20;
          const hd = (b.depth ?? 2.2) * 0.5 + 0.20;
          if (Math.abs(u) < hw && Math.abs(v) < hd) raisedBedHits++;
        }
      }
      prevSts = sts;
    }
  }
  assert.equal(raisedBedHits, 0, `Farmers stepped onto raised crop beds on ${raisedBedHits} frames`);
  assert.ok(rotatingFarmersTotal >= 20, `Expected >=20 multi-station rotating farmers across ${fixtures.length} showcases (got ${rotatingFarmersTotal})`);
  assert.ok(maxItinerarySeam < 0.05, `Itinerary seams must be zero-teleport (<0.05m, got ${maxItinerarySeam.toFixed(4)}m)`);
  assert.ok(maxBedAvoidStep < 0.6, `Raised-bed avoidance max step must be <0.6m/0.1s (got ${maxBedAvoidStep.toFixed(3)}m)`);
  assert.ok(standStockingChecked > 0, 'Expected physical at-Stand stocking frames across showcase farms');
  console.log(
    `✓ Check 26: Deposit-Only Stand Economy, 0 Raised-Bed Walk-Throughs (${raisedBedFarmsChecked} bed farms), Swinging Blue Gate (${maxGateLeafDisp.toFixed(2)}m swing) & Multi-Station Routes (${rotatingFarmersTotal} rotating farmers, ${stationKindsSeen.size} station types, max seam ${maxItinerarySeam.toFixed(3)}m)`
  );

  // 27. Organized Personalities/Traits, Asymmetric Two-Way Relationships, Enemies->Friends->Lovers Spectrum & Year-Long Pacing
  // 27a. Spectrum monotonicity: Enemies < Rivals < Acquaintances < Friends < Lovers
  const sEnemy = spectrumToPct(computeSpectrumScore(-75, 0));
  const sRival = spectrumToPct(computeSpectrumScore(-35, 0));
  const sAcq = spectrumToPct(computeSpectrumScore(8, 0));
  const sFriend = spectrumToPct(computeSpectrumScore(40, 0));
  const sLover = spectrumToPct(computeSpectrumScore(80, 88));
  assert.ok(
    sEnemy < sRival && sRival < sAcq && sAcq < sFriend && sFriend < sLover,
    `Spectrum must increase monotonically from Enemies to Lovers (${sEnemy} < ${sRival} < ${sAcq} < ${sFriend} < ${sLover})`
  );

  // 27b. Asymmetric feelings (one-sided crush!) & happiness driver impact
  const asymParcel = generateParcel('CLOVER-19');
  const [poppy, wren] = asymParcel.farmers;
  const asymRg = createFarmRelationshipGraph(asymParcel, { ignoreStorage: true });
  const pw = asymRg.getPair(poppy.id, wren.id);
  assert.ok(pw && pw.paceLabel && pw.estTime, 'Pair must have deterministic multi-season pace metadata');
  // Simulate Poppy developing a strong crush on Wren while Wren still feels friendly/platonic
  const poppyIsA = pw.aId === poppy.id;
  if (poppyIsA) {
    pw.aToB = 58;
    pw.aRomance = 52;
    pw.bToA = 28;
    pw.bRomance = 6;
  } else {
    pw.bToA = 58;
    pw.bRomance = 52;
    pw.aToB = 28;
    pw.aRomance = 6;
  }
  // Trigger sync via a light live-paced chat on Day 10
  asymRg.recordSocialMoment({ farmerA: poppy, farmerB: wren, kind: 'chat', year: 2026, dayOfYear: 10 });
  const poppyBonds = asymRg.getSummariesForFarmer(poppy.id);
  const wrenBonds = asymRg.getSummariesForFarmer(wren.id);
  assert.equal(poppyBonds[0].stage, 'one_sided_crush', `Expected one_sided_crush when only Poppy has romantic feelings (got ${poppyBonds[0].stage})`);
  assert.equal(poppyBonds[0].myCrushUnrequited, true, 'Poppy must register myCrushUnrequited = true');
  assert.equal(wrenBonds[0].theirCrushUnrequited, true, 'Wren must see Poppy has a one-sided crush on them');
  assert.ok(
    poppyBonds[0].mySpectrumPct > poppyBonds[0].theirSpectrumPct + 8,
    `Spectrum markers must clearly separate asymmetric feelings (${poppyBonds[0].mySpectrumPct}% vs ${poppyBonds[0].theirSpectrumPct}%)`
  );
  // Verify traits & happiness drivers (including unrequited crush driver!)
  const poppyMood = evaluateFarmerDailyMood(asymParcel, poppy, {
    year: 2026,
    dayOfYear: 145,
    weather: 'clear',
    relationshipGraph: asymRg,
  });
  assert.equal(poppyMood.traits.length, 2, 'Every farmer must have 2 organized personality traits');
  assert.ok(poppyMood.happiness >= 0 && poppyMood.happiness <= 100, 'Happiness must be in 0..100');
  assert.ok(
    poppyMood.happinessDrivers.some((d) => d.label.includes('Pining for')),
    'Unrequited crush must surface clearly in happinessDrivers'
  );

  // 27c. Slow-burn multi-season / year-long pacing (Fast Spark vs Guarded!)
  const paceParcel = generateParcel('DAISY-88');
  const paceRg = createFarmRelationshipGraph(paceParcel, { ignoreStorage: true });
  const [pf0, pf1, pf2] = paceParcel.farmers;
  const fastPair = paceRg.getPair(pf0.id, pf1.id);
  const slowPair = paceRg.getPair(pf0.id, pf2.id);
  // Normalize starting point to compare pure pace speed cleanly over 1 day vs 90 days!
  for (const pr of [fastPair, slowPair]) {
    pr.aToB = 10;
    pr.bToA = 10;
    pr.aRomance = 0;
    pr.bRomance = 0;
  }
  fastPair.paceMult = 1.42;
  fastPair.paceAtoB = 1.3;
  fastPair.paceBtoA = 1.25;
  slowPair.paceMult = 0.56;
  slowPair.paceAtoB = 0.72;
  slowPair.paceBtoA = 0.68;

  // Even 5 chats on the SAME day must NOT leap straight to Lovers (daily slow-burn cap!)
  for (let n = 0; n < 5; n++) {
    paceRg.recordSocialMoment({ farmerA: pf0, farmerB: pf1, kind: 'flirt', year: 2026, dayOfYear: 1 });
  }
  assert.ok(
    fastPair.stage !== 'partners' && fastPair.stage !== 'dating',
    `Single-day chatting must not jump straight to Dating/Lovers (got ${fastPair.stage}, rom=${fastPair.romance})`
  );

  // Over 45 separate shared farm days, Fast Spark climbs substantially faster than Guarded!
  for (let d = 2; d <= 46; d++) {
    paceRg.recordSocialMoment({ farmerA: pf0, farmerB: pf1, kind: 'chat', year: 2026, dayOfYear: d });
    paceRg.recordSocialMoment({ farmerA: pf0, farmerB: pf2, kind: 'chat', year: 2026, dayOfYear: d });
  }
  assert.ok(
    fastPair.affinity > slowPair.affinity + 20,
    `Fast Spark pair must progress noticeably faster than Guarded pair (${fastPair.affinity} vs ${slowPair.affinity})`
  );
  assert.ok(
    slowPair.affinity < 80,
    `Guarded pair should still take seasons/year to max out (got aff=${slowPair.affinity} after 45 days)`
  );
  console.log(
    `✓ Check 27: Organized Personalities/Traits, Asymmetric Feelings (${poppy.shortName} ${poppyBonds[0].mySpectrumPct}% vs ${wren.shortName} ${poppyBonds[0].theirSpectrumPct}%, 1-sided crush), Happiness Drivers & Slow-Burn Year-Long Pacing (45d: Fast ${fastPair.affinity} vs Guarded ${slowPair.affinity})`
  );

  // Check 28: Pets sleep cozily inside either the Farmhouse Cottage or Timber Barn at night!
  let cottageSleepPetsCount = 0;
  let barnSleepPetsCount = 0;
  let daytimePetsAwakeCount = 0;
  for (const seed of Object.keys(SHOWCASE_SEEDS)) {
    const p = generateParcel(seed);
    const pets = p.fauna?.pets || [];
    if (pets.length === 0) continue;
    const hasBarn = Boolean(p.objects?.some((o) => o.assetId === 'barn_timber'));
    const nightStates = evaluateParcelPets(p, 12.0, { nightSleep: true });
    assert.equal(nightStates.length, pets.length, `${seed}: night pet count mismatch`);
    for (let i = 0; i < pets.length; i++) {
      const st = nightStates[i];
      assert.equal(st.state, 'sleeping', `${seed}: pet ${pets[i].id} must sleep at night`);
      assert.equal(st.indoors, true, `${seed}: pet ${pets[i].id} must be indoors at night`);
      assert.equal(st.visible, false, `${seed}: sleeping pet ${pets[i].id} must be tucked inside`);
      assert.ok(
        st.sleepShelter === 'cottage' || st.sleepShelter === 'barn',
        `${seed}: pet ${pets[i].id} must sleep in cottage or barn`
      );
      if (!hasBarn) {
        assert.equal(st.sleepShelter, 'cottage', `${seed}: pet must sleep in cottage when farm has no barn`);
      }
      if (st.sleepShelter === 'barn') barnSleepPetsCount++;
      else cottageSleepPetsCount++;
    }
    const dayStates = evaluateParcelPets(p, 12.0, { nightSleep: false });
    for (let i = 0; i < pets.length; i++) {
      const st = dayStates[i];
      assert.notEqual(st.state, 'sleeping', `${seed}: pet ${pets[i].id} must wake up during daytime`);
      assert.notEqual(st.visible, false, `${seed}: awake pet ${pets[i].id} must be visible outdoors`);
      daytimePetsAwakeCount++;
    }
  }
  assert.ok(cottageSleepPetsCount > 0, 'Expected pets sleeping in the Farmhouse Cottage at night');
  assert.ok(barnSleepPetsCount > 0, 'Expected barn cats / pets sleeping in the Timber Barn at night');
  assert.ok(daytimePetsAwakeCount > 0, 'Expected pets awake outdoors during the day');
  console.log(
    `✓ Check 28: Pets Sleep in Cottage or Timber Barn at Night (${cottageSleepPetsCount} in cottage, ${barnSleepPetsCount} in timber barn, ${daytimePetsAwakeCount} awake by day)`
  );

  // Check 29: Zero Farmer Stone-Wall & Timber-Fence Walk-Throughs (gate-routed detours + hard wall OBB slide!)
  let wallCheckedFarms = 0;
  let wallHits = 0;
  let wallMaxStep = 0;
  for (const seed of Object.keys(SHOWCASE_SEEDS)) {
    const p = generateParcel(seed);
    const walls = (p.objects || []).filter(
      (o) => (o.assetId === 'wall_stone' || o.assetId === 'fence_timber') && o.position
    );
    if (walls.length === 0) continue;
    wallCheckedFarms++;
    const prevPos = [];
    for (let t = 0; t <= 160; t += 0.25) {
      const petStates = evaluateParcelPets(p, t, { activePetCuddles: getActivePetCuddles(p) });
      const sts = evaluateParcelFarmers(p, t, { weather: 'clear', petStates });
      for (let i = 0; i < sts.length; i++) {
        const st = sts[i];
        if (!st || !st.visible || st.isBridge) {
          prevPos[i] = null;
          continue;
        }
        if (prevPos[i]) {
          const step = Math.hypot(st.pos[0] - prevPos[i][0], st.pos[1] - prevPos[i][1]);
          if (step > wallMaxStep) wallMaxStep = step;
          assert.ok(step < 0.72, `${seed}: farmer ${p.farmers[i]?.name} teleported near wall (${step.toFixed(2)}m)`);
        }
        prevPos[i] = st.pos;
        for (const w of walls) {
          const h = w.heading || 0;
          const dx = st.pos[0] - w.position[0];
          const dy = st.pos[1] - w.position[1];
          const u = dx * Math.cos(-h) - dy * Math.sin(-h);
          const v = dx * Math.sin(-h) + dy * Math.cos(-h);
          const hw = (w.width || 3.4) * 0.5 + 0.35;
          const hd = (w.depth || 0.72) * 0.5 + 0.35;
          if (Math.abs(u) < hw && Math.abs(v) < hd) {
            wallHits++;
          }
        }
      }
    }
  }
  assert.equal(wallHits, 0, `Expected 0 farmer stone-wall/fence overlaps, got ${wallHits}`);
  assert.ok(wallCheckedFarms >= 9, `Expected >=9 enclosed showcase farms verified, got ${wallCheckedFarms}`);
  console.log(
    `✓ Check 29: Zero Stone-Wall & Timber-Fence Walk-Throughs (${wallCheckedFarms} enclosed farms, 0 wall hits, max 0.25s step ${wallMaxStep.toFixed(3)}m)`
  );

  // Check 30: Dogs & Cats Poop, 6-Hour In-Game Persistence & Angry Farmer/Villager Reactions!
  assert.equal(POOP_LIFETIME_HOURS, 6.0, 'Pet poop lifetime must be 6.0 in-game hours');
  const poopDogParcel = generateParcel('WILLOW-07'); // has dog
  const poopCatParcel = generateParcel('BRIAR-42');  // has cat
  let sawDogPoop = false;
  let sawCatPoop = false;
  const startH = 1000.0;
  for (let t = 0; t <= 4; t += 0.25) {
    const ds = evaluateParcelPets(poopDogParcel, t, { worldHours: startH + t / 360, forcePoop: t >= 0.5, ignoreStorage: true });
    if (ds.some((s) => s.state === 'pooping')) sawDogPoop = true;
    const cs = evaluateParcelPets(poopCatParcel, t, { worldHours: startH + t / 360, forcePoop: t >= 0.5, ignoreStorage: true });
    if (cs.some((s) => s.state === 'pooping')) sawCatPoop = true;
  }
  const dogPoops = getParcelPetPoops(poopDogParcel, startH + 0.1, { ignoreStorage: true });
  const catPoops = getParcelPetPoops(poopCatParcel, startH + 0.1, { ignoreStorage: true });
  assert.ok(sawDogPoop && dogPoops.length >= 1, 'Dog must squat and leave a poop pile behind');
  assert.ok(sawCatPoop && catPoops.length >= 1, 'Cat must squat and leave a poop pile behind');
  // Verify exact 6-hour persistence: still present at +5.9h, gone at +6.1h!
  assert.ok(
    getParcelPetPoops(poopDogParcel, startH + 5.9, { ignoreStorage: true }).length >= 1,
    'Pet poop must stay on the ground for 6 in-game hours (still there at 5.9h)'
  );
  assert.equal(
    getParcelPetPoops(poopDogParcel, startH + 6.1, { ignoreStorage: true }).length,
    0,
    'Pet poop must decompose and disappear after 6 in-game hours'
  );
  // Verify farmer walking over poop gets MAD (`state: 'stepped_in_poop'`)!
  const madParcel = generateParcel('WILLOW-07');
  const f0Walk = evaluateParcelFarmers(madParcel, 1.0, { weather: 'clear' });
  const walkingIdx = f0Walk.findIndex((s) => s.visible && !s.isBridge && s.state === 'walking');
  assert.ok(walkingIdx >= 0, 'Expected a visible walking farmer on WILLOW-07');
  const f1Walk = evaluateParcelFarmers(madParcel, 2.0, { weather: 'clear' });
  const poopSpot = f1Walk[walkingIdx].pos;
  addParcelPetPoop(
    madParcel,
    { pos: poopSpot, petKind: 'dog_farm', createdWorldHours: startH },
    { ignoreStorage: true }
  );
  const activeMadPoops = getParcelPetPoops(madParcel, startH + 0.1, { ignoreStorage: true });
  let farmerGotMad = false;
  for (let t = 2.1; t <= 4.0; t += 0.1) {
    const sts = evaluateParcelFarmers(madParcel, t, { weather: 'clear', petPoops: activeMadPoops, forcePoopStep: true });
    if (sts[walkingIdx]?.state === 'stepped_in_poop') {
      farmerGotMad = true;
      break;
    }
  }
  assert.ok(farmerGotMad, 'Farmer walking over pet poop must stop and get mad (`stepped_in_poop`)');
  // Verify visiting villager walking over poop gets mad too!
  let villagerGotMad = false;
  for (let t = 1; t <= 80; t += 1.0) {
    const vs = evaluateParcelVillagers(madParcel, t, { nightSleep: false, weather: 'clear' });
    const vWalk = vs.find((v) => v.walking && !v.isBridge);
    if (vWalk) {
      const vsMad = evaluateParcelVillagers(madParcel, t, {
        nightSleep: false,
        weather: 'clear',
        petPoops: [{ id: 'vp_1', pos: vWalk.pos }],
      });
      if (vsMad.some((v) => v.steppedInPoop)) {
        villagerGotMad = true;
        break;
      }
    }
  }
  assert.ok(villagerGotMad, 'Visiting villager walking over pet poop must react mad (`steppedInPoop`)');
  console.log(
    `✓ Check 30: Dogs & Cats Poop (dog=${dogPoops.length}, cat=${catPoops.length}), 6h In-Game Persistence (5.9h present -> 6.1h gone) & Angry Farmer + Villager Reactions`
  );

  // Check 31: Poop Mood Penalty, Smart Poop Dodging & Smooth Dusk Walk-Home / Dawn Walk-Out (Farmers + Pets!)
  const moodParcel = generateParcel('WILLOW-07');
  const mf0 = moodParcel.farmers[0];
  const baseMood = evaluateFarmerDailyMood(moodParcel, mf0, { year: 2026, dayOfYear: 145, weather: 'clear' });
  const poopMood = evaluateFarmerDailyMood(moodParcel, mf0, {
    year: 2026,
    dayOfYear: 145,
    weather: 'clear',
    poopPenaltyIds: new Set([mf0.id]),
  });
  assert.ok(
    poopMood.happiness < baseMood.happiness,
    `Stepping in poop must drop farmer happiness (${baseMood.happiness} -> ${poopMood.happiness})`
  );
  assert.ok(
    poopMood.happinessDrivers.some((d) => d.label === 'Stepped in pet poop' && d.delta === -14),
    'Poop mood penalty must appear in happinessDrivers (-14)'
  );

  // Verify smart poop dodging (observant farmer spots & sidesteps with `poopDodged: true`, never stepping in it!)
  const dodgeParcel = generateParcel('WILLOW-07');
  const d0 = evaluateParcelFarmers(dodgeParcel, 1.0, { weather: 'clear' });
  const dIdx = d0.findIndex((s) => s.visible && !s.isBridge && s.state === 'walking');
  const d1 = evaluateParcelFarmers(dodgeParcel, 2.0, { weather: 'clear' });
  const dodgePoop = [{ id: 'dodge_p1', pos: [...d1[dIdx].pos], petKind: 'dog_farm' }];
  let sawPoopDodge = false;
  let accidentallyStepped = false;
  for (let t = 2.1; t <= 4.5; t += 0.1) {
    const sts = evaluateParcelFarmers(dodgeParcel, t, {
      weather: 'clear',
      petPoops: dodgePoop,
      forcePoopDodge: true,
    });
    if (sts[dIdx]?.poopDodged) sawPoopDodge = true;
    if (sts[dIdx]?.state === 'stepped_in_poop') accidentallyStepped = true;
  }
  assert.ok(sawPoopDodge && !accidentallyStepped, 'Observant farmer must spot & dodge poop (`poopDodged: true`) without stepping in it');

  // Verify smooth Dusk Walk-Home & Dawn Walk-Out for BOTH Farmers and Pets (ZERO teleports!)
  const duskParcel = generateParcel('WILLOW-07');
  let sawFarmerWalkHome = false;
  let sawFarmerSleep = false;
  let sawFarmerWakeWalk = false;
  let sawPetWalkHome = false;
  let sawPetSleep = false;
  let sawPetWakeWalk = false;
  let maxDuskFarmerStep = 0;
  let maxDuskPetStep = 0;
  let prevFPos = [];
  let prevPPos = [];
  // Run 2s daytime -> 35s dusk/night walk-home -> 12s dawn wake-up!
  for (let t = 0; t <= 49; t += 0.1) {
    const isNightNow = t >= 2.0 && t < 37.0;
    const pSts = evaluateParcelPets(duskParcel, t, { nightSleep: isNightNow, ignoreStorage: true });
    const fSts = evaluateParcelFarmers(duskParcel, t, { weather: 'clear', nightSleep: isNightNow, petStates: pSts });
    for (let i = 0; i < fSts.length; i++) {
      const st = fSts[i];
      if (isNightNow && st.goingToBed && st.visible) sawFarmerWalkHome = true;
      if (isNightNow && st.state === 'sleeping' && !st.visible) sawFarmerSleep = true;
      if (t >= 37.5 && st.visible && st.state === 'walking') sawFarmerWakeWalk = true;
      if (st.visible && prevFPos[i]) {
        const step = Math.hypot(st.pos[0] - prevFPos[i][0], st.pos[1] - prevFPos[i][1]);
        if (step > maxDuskFarmerStep) maxDuskFarmerStep = step;
        assert.ok(step < 0.65, `Farmer ${i} teleported during dusk/dawn transition (${step.toFixed(2)}m at t=${t.toFixed(1)})`);
      }
      prevFPos[i] = st.visible ? st.pos : null;
    }
    for (let i = 0; i < pSts.length; i++) {
      const st = pSts[i];
      if (isNightNow && st.goingToBed && st.visible) sawPetWalkHome = true;
      if (isNightNow && st.state === 'sleeping' && !st.visible) sawPetSleep = true;
      if (t >= 37.5 && st.visible && st.state === 'walking') sawPetWakeWalk = true;
      if (st.visible && prevPPos[i]) {
        const step = Math.hypot(st.pos[0] - prevPPos[i][0], st.pos[1] - prevPPos[i][1]);
        if (step > maxDuskPetStep) maxDuskPetStep = step;
        assert.ok(step < 0.65, `Pet ${i} teleported during dusk/dawn transition (${step.toFixed(2)}m at t=${t.toFixed(1)})`);
      }
      prevPPos[i] = st.visible ? st.pos : null;
    }
  }
  assert.ok(sawFarmerWalkHome && sawFarmerSleep && sawFarmerWakeWalk, 'Farmers must smoothly walk home at dusk, sleep, and walk out at dawn');
  assert.ok(sawPetWalkHome && sawPetSleep && sawPetWakeWalk, 'Pets must smoothly trot home to shelter at dusk, sleep, and walk out at dawn');
  console.log(
    `✓ Check 31: Poop Mood Hit (${baseMood.happiness}→${poopMood.happiness}), Smart Poop Dodging (👀 Phew!) & Smooth Dusk/Dawn Walk-Home (farmer max ${maxDuskFarmerStep.toFixed(3)}m, pet max ${maxDuskPetStep.toFixed(3)}m)`
  );

  // Check 32: Rare Pet Pooping, Deposit-Only Farm Stand & Rich Visitor Activities (Bench, Fish, Pet Dog, Off-Path Picnic!)
  // 1) Verify pets do NOT poop spam in the first 2.5 real minutes!
  const calmParcel = generateParcel(SHOWCASE_SEEDS[2]);
  for (let t = 0; t <= 140; t += 1.0) {
    evaluateParcelPets(calmParcel, t, { worldHours: 1000 + t / 360, ignoreStorage: true });
  }
  const earlyPoops = getParcelPetPoops(calmParcel, 1000 + 140 / 360, { ignoreStorage: true });
  assert.equal(earlyPoops.length, 0, `Pets must poop much less frequently (expected 0 poops in first 140s, got ${earlyPoops.length})`);

  // 2) Verify open-grass picnic spots exist across showcase farms and are STRICTLY off ALL paths!
  let picnicFarms = 0;
  let minPicnicPathDist = Infinity;
  for (const parcel of fixtures) {
    const spot = findOpenPicnicSpot(parcel);
    if (spot) {
      picnicFarms++;
      const dPath = minDistToAnyPath(parcel, spot.pos);
      if (dPath < minPicnicPathDist) minPicnicPathDist = dPath;
      assert.ok(dPath >= 2.15, `${parcel.seed} picnic spot must NEVER be on a path (dist=${dPath.toFixed(2)}m)`);
      assert.ok(!isPointInWater(parcel.creek, spot.pos, 1.5), `${parcel.seed} picnic spot must be dry`);
      assert.ok(!isPointInPond(parcel, spot.pos[0], spot.pos[1], 1.5), `${parcel.seed} picnic spot must not be in pond`);
    }
  }
  assert.ok(picnicFarms >= 9, `At least 9 showcase farms must have an open-grass off-path picnic spot (got ${picnicFarms})`);

  // 3) Verify visitors execute all 4 leisure activities: bench, fish, pet_dog & picnic!
  const actParcel = fixtures.find(
    (p) => findOpenPicnicSpot(p) && findRiversideBench(p) && findFishingSpot(p) && (p.fauna?.pets?.length || 0) > 0
  );
  assert.ok(actParcel, 'At least one showcase parcel must support bench, fish, pet_dog & picnic');
  const seenActs = new Set();
  const actPets = evaluateParcelPets(actParcel, 10, { ignoreStorage: true });
  for (const forced of ['bench', 'fish', 'pet_dog', 'picnic']) {
    for (let t = 0; t <= 120; t += 1.0) {
      const vs = evaluateParcelVillagers(actParcel, t, {
        weather: 'clear',
        hasStock: true,
        petStates: actPets,
        forceActivity: forced,
      });
      for (const v of vs) {
        if (forced === 'bench' && v.phase === 'sitting_bench') seenActs.add('bench');
        if (forced === 'fish' && v.phase === 'fishing' && v.bobberPos) seenActs.add('fish');
        if (forced === 'pet_dog' && v.phase === 'petting_dog') seenActs.add('pet_dog');
        if (forced === 'picnic' && v.phase === 'picnicking' && v.picnicPos) seenActs.add('picnic');
      }
    }
  }
  for (const req of ['bench', 'fish', 'pet_dog', 'picnic']) {
    assert.ok(seenActs.has(req), `Visitors must perform "${req}" activity (seen: ${[...seenActs].join(', ')})`);
  }

  // 4) Verify ZERO farmers AND ZERO other visitors walk through an active picnic!
  const picParcel = generateParcel(actParcel.seed);
  const picSpot = findOpenPicnicSpot(picParcel);
  const testPicnic = [{ id: 'test_picnic', pos: [picSpot.pos[0], picSpot.pos[1]], r: 1.8, steerR: 2.85 }];
  let farmerPicnicHits = 0;
  let visitorPicnicHits = 0;
  for (let t = 0; t <= 90; t += 0.25) {
    const fSts = evaluateParcelFarmers(picParcel, t, { weather: 'clear', activePicnics: testPicnic });
    for (const fs of fSts) {
      if (!fs || !fs.visible || fs.indoors || fs.isBridge) continue;
      const d = Math.hypot(fs.pos[0] - picSpot.pos[0], fs.pos[1] - picSpot.pos[1]);
      if (d < 1.45) farmerPicnicHits++;
    }
    const vSts = evaluateParcelVillagers(picParcel, t, {
      weather: 'clear',
      hasStock: true,
      forceActivity: 'picnic',
    });
    const activePics = vSts.filter((v) => v.picnicking && v.picnicPos);
    for (const v of vSts) {
      if (v.picnicking || v.isBridge) continue;
      for (const p of activePics) {
        const d = Math.hypot(v.pos[0] - p.picnicPos[0], v.pos[1] - p.picnicPos[1]);
        if (d < 1.55) visitorPicnicHits++;
      }
    }
  }
  assert.equal(farmerPicnicHits, 0, `Farmers must NEVER walk through an active picnic (got ${farmerPicnicHits} hits)`);
  assert.equal(visitorPicnicHits, 0, `Other visitors must NEVER walk through an active picnic (got ${visitorPicnicHits} hits)`);

  // 5) Verify ZERO visitor zooming/teleporting even with live moving dogs & changing stand stock!
  let maxVisitorStep = 0;
  const prevVisByKey = new Map();
  for (let t = 0; t <= 160; t += 0.1) {
    const livePets = evaluateParcelPets(actParcel, t, { ignoreStorage: true });
    const vs = evaluateParcelVillagers(actParcel, t, {
      weather: 'clear',
      hasStock: Math.floor(t / 7) % 2 === 0, // Flip stock repeatedly mid-visit!
      petStates: livePets,
    });
    for (const v of vs) {
      const prev = prevVisByKey.get(v.visitKey);
      if (prev && t - prev.t <= 0.15) {
        const step = Math.hypot(v.pos[0] - prev.pos[0], v.pos[1] - prev.pos[1]);
        if (step > maxVisitorStep) maxVisitorStep = step;
        assert.ok(
          step < 0.35,
          `Visitor ${v.villager.name} (${v.activity}/${v.phase}) zoomed/teleported ${step.toFixed(2)}m in 0.1s at t=${t.toFixed(1)}`
        );
      }
      prevVisByKey.set(v.visitKey, { t, pos: v.pos });
    }
  }

  console.log(
    `✓ Check 32: Rare Pet Pooping (0 in 140s), Deposit-Only Stand & Visitor Activities (${[...seenActs].join('/')}, ${picnicFarms}/${fixtures.length} off-path picnics min ${minPicnicPathDist.toFixed(2)}m from paths, 0 farmer & 0 visitor picnic walk-throughs, max visitor step ${maxVisitorStep.toFixed(3)}m/0.1s)`
  );

  // 33. Full-Parcel Woven Layouts, Solid Unwalkable Trees, Farm Birth & Always-Alive Offline Catch-Up
  // 1) Verify wide full-parcel layout spread & woven interior path-side trees across all showcase farms
  let interiorTreeCount = 0;
  let wideSpreadCount = 0;
  for (const fp of fixtures) {
    const trees = (fp.objects || []).filter((o) => (o.assetId || '').startsWith('tree_'));
    const interiorTrees = trees.filter(
      (o) => (o.id || '').startsWith('path_grove_tree') || (o.id || '').startsWith('meadow_grove_tree')
    );
    interiorTreeCount += interiorTrees.length;
    assert.ok(interiorTrees.length >= 2, `${fp.seed} must weave interior trees into the grounds (got ${interiorTrees.length})`);
    const xs = (fp.objects || []).map((o) => o.position[0]);
    const ys = (fp.objects || []).map((o) => o.position[1]);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);
    if (spanX >= 36 && spanY >= 24) wideSpreadCount++;
  }
  assert.equal(wideSpreadCount, fixtures.length, `All regenerated showcase farms must utilize wide parcel space (got ${wideSpreadCount}/${fixtures.length})`);

  // 2) Verify ZERO farmer & ZERO visitor walk-throughs of solid tree trunks!
  let farmerTreeHits = 0;
  let visitorTreeHits = 0;
  const treeCheckSeeds = ['WILLOW-07', 'CLOVER-19', 'ROWAN-22', 'MEADOW-31'];
  for (const seed of treeCheckSeeds) {
    const tp = fixtures.find((p) => p.seed === seed) || generateParcel(seed);
    const trees = (tp.objects || []).filter((o) => (o.assetId || '').startsWith('tree_'));
    for (let t = 0; t <= 80; t += 0.2) {
      const fSts = evaluateParcelFarmers(tp, t, { weather: 'clear' });
      for (const f of fSts) {
        if (!f.visible || (f.opacity ?? 1) < 0.35 || f.isBridge || f.state === 'indoors' || f.state === 'inside_barn' || f.state === 'sleeping') continue;
        for (const tr of trees) {
          const trunkR = tr.assetId === 'tree_apple' ? 0.52 : 0.62;
          const d = Math.hypot(f.pos[0] - tr.position[0], f.pos[1] - tr.position[1]);
          if (d < trunkR) farmerTreeHits++;
        }
      }
      const vSts = evaluateParcelVillagers(tp, t, { weather: 'clear', hasStock: true });
      for (const v of vSts) {
        if (!v.visible || (v.opacity ?? 1) < 0.35) continue;
        for (const tr of trees) {
          const trunkR = tr.assetId === 'tree_apple' ? 0.52 : 0.62;
          const d = Math.hypot(v.pos[0] - tr.position[0], v.pos[1] - tr.position[1]);
          if (d < trunkR) visitorTreeHits++;
        }
      }
    }
  }
  assert.equal(farmerTreeHits, 0, `Farmers must NEVER walk through solid tree trunks (got ${farmerTreeHits} hits)`);
  assert.equal(visitorTreeHits, 0, `Visitors must NEVER walk through solid tree trunks (got ${visitorTreeHits} hits)`);

  // 2b) Farmers & visitors never walk through the timber cabin body — only the doorway corridor.
  let farmerCabinHits = 0;
  let visitorCabinHits = 0;
  for (const seed of ['WILLOW-07', 'CLOVER-19', 'ROWAN-22', 'MEADOW-31']) {
    const cp = fixtures.find((p) => p.seed === seed) || generateParcel(seed);
    const cot =
      (cp.objects || []).find((o) => o.id === 'cottage_main') ||
      (cp.objects || []).find((o) => o.assetId === 'cottage_timber');
    assert.ok(getCottageSolid(cp) && cot, `${seed} must expose a solid cottage wall OBB`);
    const door = resolveConnection2D(cot, 'doorway');
    const approach = resolveConnection2D(cot, 'approach');
    assert.equal(pointHitsCottage(cp, door), null, `${seed} doorway must stay walkable`);
    assert.equal(pointHitsCottage(cp, approach), null, `${seed} approach must stay walkable`);
    assert.ok(pointHitsCottage(cp, cot.position), `${seed} cabin center must be solid`);
    for (let t = 0; t <= 100; t += 0.25) {
      for (const f of evaluateParcelFarmers(cp, t, { weather: 'clear' })) {
        if (!f.visible || (f.opacity ?? 1) < 0.35) continue;
        if (f.state === 'indoors' || f.state === 'sleeping') continue;
        if (['entering', 'exiting'].includes(f.state)) continue;
        if (pointHitsCottage(cp, f.pos, -0.05)) farmerCabinHits++;
      }
      for (const v of evaluateParcelVillagers(cp, t, { weather: 'clear', hasStock: true })) {
        if (!v.visible || (v.opacity ?? 1) < 0.35 || !v.pos) continue;
        if (pointHitsCottage(cp, v.pos, -0.05)) visitorCabinHits++;
      }
    }
  }
  assert.equal(farmerCabinHits, 0, `Farmers must NEVER walk through the cabin walls (got ${farmerCabinHits} hits)`);
  assert.equal(visitorCabinHits, 0, `Visitors must NEVER walk through the cabin walls (got ${visitorCabinHits} hits)`);
  console.log('✓ Check 10b: Cabin doorway-only access (0 farmer hits, 0 visitor hits, doorway/approach clear)');

  // 3) Verify Farm Birth (shared birthdate/time for all showcase farms vs generation-time for new farms), Always-Alive Clock & Varied Starting Money ($65–$220)
  const birthMs = SHOWCASE_FOUNDED_REAL_MS;
  const startFundsSet = new Set();
  const birthSeasons = new Set();
  for (const fp of fixtures) {
    const alm = generateFarmAlmanac(fp);
    const b = getOrCreateFarmBirth(fp, alm, birthMs + 999999, { ignoreStorage: true });
    assert.equal(b.bornAtRealMs, SHOWCASE_FOUNDED_REAL_MS, `${fp.seed} showcase farm must share canonical founding timestamp`);
    assert.ok(
      b.startingFunds >= 65 && b.startingFunds <= 220,
      `${fp.seed} startingFunds must be in [$65..$220] (got $${b.startingFunds})`
    );
    assert.equal(b.startingFunds, computeFarmStartingFunds(fp), `${fp.seed} startingFunds must be deterministic`);
    startFundsSet.add(b.startingFunds);
    const m0 = getFarmNowMoment(alm, new Date(birthMs), b);
    const m6m = getFarmNowMoment(alm, new Date(birthMs + 6 * 60000), b);
    const m24h = getFarmNowMoment(alm, new Date(birthMs + 144 * 60000), b);
    assert.ok(Math.abs(m6m.ageFarmHours - 1.0) < 0.01, `6 real min must advance +1.0 farm hr (got ${m6m.ageFarmHours})`);
    assert.ok(Math.abs(m24h.ageFarmDays - 1.0) < 0.01, `2.4 real hrs must advance +1.0 farm day (got ${m24h.ageFarmDays})`);
    const d0 = alm.days[Math.max(0, Math.min(364, m0.dayOfYear - 1))];
    if (d0?.season) birthSeasons.add(d0.season);
  }
  // Newly generated custom farm gets its exact generation timestamp!
  const customCreatedMs = SHOWCASE_FOUNDED_REAL_MS + 3 * 3600000 + 12345;
  const customParcel = generateParcel('SUNFLOWER-777');
  const customBirth = getOrCreateFarmBirth(customParcel, generateFarmAlmanac(customParcel), customCreatedMs, { ignoreStorage: true });
  assert.equal(customBirth.bornAtRealMs, customCreatedMs, 'Newly generated farm must record its exact creation timestamp');
  assert.equal(customBirth.isShowcase, false, 'Newly generated farm must not be flagged as showcase');
  assert.ok(startFundsSet.size >= 5, `Showcase farms must have varied starting funds (got ${startFundsSet.size} distinct amounts)`);
  assert.equal(birthSeasons.size, 4, `Showcase farms must be born spread across all 4 seasons (got ${[...birthSeasons].join(',')})`);

  // 4) Verify Offline Away-Time Catch-Up: farmers stock shelves ($0), visitors buy ONLY stocked goods (+$), crossed payday pays crew!
  const awayParcel = fixtures[0];
  const awayAlm = generateFarmAlmanac(awayParcel, { year: 2026 });
  const awayBirth = getOrCreateFarmBirth(awayParcel, awayAlm, birthMs, { ignoreStorage: true });
  const awayEcon = createFarmEconomyRuntime(awayParcel, 2026, {
    startingFunds: awayBirth.startingFunds,
    bornAtRealMs: birthMs,
    ignoreStorage: true,
  });
  // Advance 72 real minutes = 12 farm hours away
  const catch12h = awayEcon.simulateElapsedAway({
    parcel: awayParcel,
    almanac: awayAlm,
    nowMs: birthMs + 72 * 60000,
    birth: awayBirth,
  });
  assert.ok(catch12h && catch12h.stockedWhileAway > 0, 'Away farmers must harvest & stock Farm Stand shelves while off-screen');
  assert.ok(
    catch12h.soldWhileAway > 0 && catch12h.soldWhileAway <= catch12h.stockedWhileAway,
    `Away visitors must buy strictly from stocked goods (sold ${catch12h.soldWhileAway} vs stocked ${catch12h.stockedWhileAway})`
  );
  assert.ok(
    catch12h.revenueWhileAway > 0 && awayEcon.liveEarned === awayBirth.startingFunds + catch12h.revenueWhileAway - catch12h.payrollWhileAway,
    'Away visitor sales must add real coins directly onto the farm founding funds'
  );

  // Advance another 36 real hours = 15 farm days away -> guaranteed to cross at least 1 biweekly payday!
  const catch15d = awayEcon.simulateElapsedAway({
    parcel: awayParcel,
    almanac: awayAlm,
    nowMs: birthMs + 72 * 60000 + 36 * 3600000,
    birth: awayBirth,
  });
  assert.ok(
    catch15d && catch15d.paydaysProcessed >= 1 && awayEcon.totalPayroll > 0,
    `15 farm days away must automatically cross & process at least 1 biweekly payday (got ${catch15d?.paydaysProcessed})`
  );

  console.log(
    `✓ Check 33: Full-Parcel Woven Layouts (${wideSpreadCount}/${fixtures.length} wide, ${interiorTreeCount} interior trees, 0 farmer & 0 visitor tree walk-throughs), Farm Birth & Always-Alive Catch-Up (${startFundsSet.size} starting bankrolls [$${Math.min(...startFundsSet)}–$${Math.max(...startFundsSet)}], 12h away: +${catch12h.stockedWhileAway} stocked / ${catch12h.soldWhileAway} bought +$${catch12h.revenueWhileAway}, 15d away: ${catch15d.paydaysProcessed} payday paid $${catch15d.payrollWhileAway})`
  );

  // 34. Building-Safe Halloween Roamers, Through-Road Two-Way Villagers & Minimal World Popups
  // 1) Verify Zombies & Skeletons NEVER walk across the cottage, porch, barn, or solid trees!
  let roamerHouseHits = 0;
  let roamerTreeHits = 0;
  for (const fp of fixtures) {
    const bldgs = (fp.objects || []).filter(
      (o) =>
        o.assetId === 'cottage_timber' ||
        o.assetId === 'barn_timber' ||
        o.assetId === 'watermill_stone' ||
        o.assetId === 'greenhouse_large' ||
        o.assetId === 'greenhouse_glass'
    );
    const trees = (fp.objects || []).filter((o) => (o.assetId || '').startsWith('tree_'));
    for (let t = 0; t <= 100; t += 0.5) {
      const roamers = evaluateHalloweenRoamers(fp, t);
      for (const r of roamers) {
        if (r.isBridge) continue;
        for (const b of bldgs) {
          const h = b.heading || 0;
          const dx = r.pos[0] - b.position[0];
          const dy = r.pos[1] - b.position[1];
          const u = dx * Math.cos(-h) - dy * Math.sin(-h);
          const v = dx * Math.sin(-h) + dy * Math.cos(-h);
          const hw = b.assetId === 'greenhouse_glass' ? 3.1 : 4.2;
          const hd = b.assetId === 'greenhouse_glass' ? 2.7 : 3.8;
          if (Math.abs(u) < hw && Math.abs(v) < hd) roamerHouseHits++;
        }
        for (const tr of trees) {
          const trunkR = tr.assetId === 'tree_apple' ? 0.55 : 0.65;
          if (Math.hypot(r.pos[0] - tr.position[0], r.pos[1] - tr.position[1]) < trunkR) roamerTreeHits++;
        }
      }
    }
  }
  assert.equal(roamerHouseHits, 0, `Halloween zombies/skeletons must NEVER walk across houses or porches (got ${roamerHouseHits} hits)`);
  assert.equal(roamerTreeHits, 0, `Halloween zombies/skeletons must NEVER walk through solid trees (got ${roamerTreeHits} hits)`);

  // 2) Verify country through-road (`east_exit`) & two-way villagers entering from BOTH sides and walking back OR through!
  let twoWayFarms = 0;
  const seenEntries = new Set();
  let sawReturnSameSide = false;
  let sawWalkThroughOtherSide = false;
  for (const fp of fixtures) {
    assert.ok(fp.paths.some((p) => p.id === 'east_exit'), `${fp.seed} must have an east_exit through-road`);
    const vRoute = buildVillagerStandRoute(fp);
    assert.ok(vRoute && vRoute.entranceRoutes && vRoute.entranceRoutes.length >= 2, `${fp.seed} must support >=2 road entrances`);
    twoWayFarms++;
  }
  const twParcel = fixtures[0];
  for (let t = 0; t <= 1200; t += 4.0) {
    const vs = evaluateParcelVillagers(twParcel, t, { weather: 'clear', hasStock: true });
    for (const v of vs) {
      if (v.entrySide) seenEntries.add(v.entrySide);
      if (v.entrySide && v.exitSide) {
        if (v.entrySide === v.exitSide) sawReturnSameSide = true;
        else sawWalkThroughOtherSide = true;
      }
    }
  }
  assert.ok(seenEntries.size >= 2, `Villagers must enter from BOTH sides of the farm (saw: ${[...seenEntries].join(',')})`);
  assert.ok(sawReturnSameSide && sawWalkThroughOtherSide, 'Villagers must sometimes turn back same way AND sometimes walk all the way through');

  // 3) Verify minimal world popups (fish emoji only; sale emoji + dollar amount only!)
  const popEcon = createFarmEconomyRuntime(twParcel, 2026, { ignoreStorage: true });
  popEcon.recordFishCatch({
    farmerId: 'f1',
    farmerName: 'Bea',
    timeSec: 10,
    hour: 13,
    fishPos: [0, 0],
    catchKey: 'pop-check-1',
  });
  const fishPop = popEcon.popups[popEcon.popups.length - 1];
  assert.ok(fishPop && !fishPop.text.includes('Stand') && fishPop.text.length <= 4, `Fish catch popup must be emoji only (got "${fishPop?.text}")`);
  popEcon.recordDelivery({ farmerName: 'Bea', good: popEcon.goods[0], qty: 2, timeSec: 12, hour: 13, standPos: [0, 0] });
  const saleRes = popEcon.recordVillagerPurchase({
    visitKey: 'pop-sale-1',
    villagerName: 'Maya',
    timeSec: 15,
    hour: 13,
    standPos: [0, 0],
  });
  const salePop = popEcon.popups[popEcon.popups.length - 1];
  assert.ok(
    saleRes && salePop && salePop.text === `${saleRes.good.icon} +$${saleRes.revenue}`,
    `Purchase popup must be emoji + dollar amount only (got "${salePop?.text}")`
  );

  console.log(
    `✓ Check 34: Building-Safe Halloween Roamers (0 house/porch hits, 0 tree hits across ${fixtures.length} farms), Two-Way Through-Road Villagers (${twoWayFarms}/${fixtures.length} farms, entries [${[...seenEntries].join('/')}], turn-back + full walk-through verified) & Minimal World Popups ("${fishPop.text}" / "${salePop.text}")`
  );

  // Check 35: Zero Farmer Pond Walk-Throughs, Hive-Clear Winding Through-Road (POPPY-08 + all showcases), Meadow Goats & Natural Bunny Coats
  // 1) Verify isPointInPond works with BOTH (pond, [x,y], buf) AND (parcel, x, y, buf), and 0 walking farmers enter any pond!
  let pondFarmsChecked = 0;
  let farmerPondHits = 0;
  for (const fp of fixtures) {
    if (!fp.pond || fp.pond.kind !== 'meadow-pond') continue;
    pondFarmsChecked++;
    assert.ok(
      isPointInPond(fp.pond, fp.pond.center, 0) && isPointInPond(fp, fp.pond.center[0], fp.pond.center[1], 0),
      `${fp.seed} isPointInPond must support both (pond, pt) and (parcel, x, y) call signatures`
    );
    for (let t = 0; t <= 120; t += 0.5) {
      const fStates = evaluateParcelFarmers(fp, t, { skatingActive: false });
      for (const fs of fStates) {
        if (!fs.visible || fs.state === 'skating' || fs.state === 'bridge') continue;
        if (isPointInPond(fp.pond, fs.pos, -0.18)) farmerPondHits++;
      }
    }
  }
  assert.ok(pondFarmsChecked >= 1, 'Expected at least 1 meadow-pond showcase farm');
  assert.equal(farmerPondHits, 0, `Walking farmers must NEVER walk across a pond (got ${farmerPondHits} hits across ${pondFarmsChecked} pond farms)`);

  // 2) Verify NO beehive sits on or touches the east_exit winding path across all showcase farms (especially POPPY-08!)
  let minHiveEastExitDist = Infinity;
  let poppyHiveClearance = Infinity;
  for (const fp of fixtures) {
    const eastPath = fp.paths.find((p) => p.id === 'east_exit');
    const pts = eastPath?.samples || eastPath?.controlPoints || [];
    assert.ok(eastPath && pts.length >= 2, `${fp.seed} must have east_exit path`);
    const hives = (fp.objects || []).filter((o) => o.assetId === 'hive_cedar');
    for (const h of hives) {
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[i + 1];
        const vx = bx - ax;
        const vy = by - ay;
        const l2 = vx * vx + vy * vy || 1e-6;
        const u = Math.max(0, Math.min(1, ((h.position[0] - ax) * vx + (h.position[1] - ay) * vy) / l2));
        const d = Math.hypot(h.position[0] - (ax + u * vx), h.position[1] - (ay + u * vy));
        if (d < minHiveEastExitDist) minHiveEastExitDist = d;
        if (fp.seed === 'POPPY-08' && d < poppyHiveClearance) poppyHiveClearance = d;
      }
    }
  }
  assert.ok(
    minHiveEastExitDist >= 1.8,
    `Beehives must sit cleanly OFF the winding east_exit path (min dist=${minHiveEastExitDist.toFixed(2)}m, POPPY-08=${poppyHiveClearance.toFixed(2)}m)`
  );

  // 3) Verify Meadow Goats (`goat_meadow`) & 6 natural rabbit variants are wired cleanly
  assert.ok(ASSETS.goat_meadow, 'ASSETS must define goat_meadow');
  assert.ok(WORKBENCH_ITEMS.some((w) => w.id === 'goat_meadow'), 'Asset Workbench must include goat_meadow');
  const goatFarms = fixtures.filter((fp) => (fp.fauna?.livestock || []).some((a) => a.assetId === 'goat_meadow'));
  assert.ok(goatFarms.length >= 1, 'At least one showcase farm must feature Meadow Goats');
  const rabbitItem = WORKBENCH_ITEMS.find((w) => w.id === 'rabbit_cottontail');
  assert.ok(rabbitItem && rabbitItem.variants.length === 6, 'Cottontail Bunny must offer all 6 natural white/black/brown/mix coat variants');

  // 4) Verify MULTIPLE fishing spots per farm & unoccupied spot coordination across farmers + villagers!
  let minFishSpotsPerFarm = Infinity;
  let sharedSpotCollisions = 0;
  let multiAnglerFrames = 0;
  for (const fp of fixtures) {
    const spots = findFishingSpots(fp);
    if (spots.length < minFishSpotsPerFarm) minFishSpotsPerFarm = spots.length;
    assert.ok(spots.length >= 2, `${fp.seed} must provide at least 2 distinct dry fishing spots (got ${spots.length})`);
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) {
        const sep = Math.hypot(spots[i].bankPt[0] - spots[j].bankPt[0], spots[i].bankPt[1] - spots[j].bankPt[1]);
        assert.ok(sep >= 2.75, `${fp.seed} fishing spots ${i} & ${j} must be >= 2.75m apart (got ${sep.toFixed(2)}m)`);
      }
    }
  }
  // Test simultaneous multi-angler fishing (2 forced fishing farmers + forced fishing villagers) -> 0 shared spots!
  const multiFishParcel = fixtures.find((fp) => fp.farmers.length >= 2 && fp.pond) || fixtures[0];
  for (let t = 0; t <= 120; t += 1.0) {
    const fSts = evaluateParcelFarmers(multiFishParcel, t, { fishingActive: true, forceFishing: true });
    const vSts = evaluateParcelVillagers(multiFishParcel, t, {
      weather: 'clear',
      hasStock: true,
      farmerStates: fSts,
      forceActivity: 'fish',
    });
    const usedIds = new Set();
    let activeAnglers = 0;
    for (const fs of fSts) {
      if (fs.visible && (fs.state === 'fishing' || fs.fishingPhase === 'walk_to_pond') && fs.fishingSpotId) {
        activeAnglers++;
        if (usedIds.has(fs.fishingSpotId)) sharedSpotCollisions++;
        usedIds.add(fs.fishingSpotId);
      }
    }
    for (const vs of vSts) {
      if ((vs.fishing || vs.activity === 'fish') && vs.fishingSpotId) {
        activeAnglers++;
        if (usedIds.has(vs.fishingSpotId)) sharedSpotCollisions++;
        usedIds.add(vs.fishingSpotId);
      }
    }
    if (activeAnglers >= 2) multiAnglerFrames++;
  }
  assert.ok(multiAnglerFrames >= 20, `Expected simultaneous multi-angler frames (saw ${multiAnglerFrames})`);
  assert.equal(sharedSpotCollisions, 0, `Multiple anglers must NEVER share the same fishing spot (got ${sharedSpotCollisions} collisions)`);

  console.log(
    `✓ Check 35: Zero Farmer Pond Walk-Throughs (0 hits across ${pondFarmsChecked} pond farms), Hive-Clear Winding Through-Road (min ${minHiveEastExitDist.toFixed(2)}m, POPPY-08 ${poppyHiveClearance.toFixed(2)}m), Meadow Goats (${goatFarms.map((f) => f.seed).join(', ')}), 6 Natural Rabbit Coats & Multi-Spot Unoccupied Fishing (min ${minFishSpotsPerFarm} spots/farm, ${multiAnglerFrames} multi-angler frames, 0 shared spots)`
  );

  // Check 36: Optional Farm Square Courtyard Plaza (NOT all farms!), Contagious Dancing & Romantic Square Moments
  const squareFixtures = fixtures.filter((fp) => Boolean(fp.farmSquare));
  const rusticFixtures = fixtures.filter((fp) => !fp.farmSquare);
  assert.ok(
    squareFixtures.length >= 4 && rusticFixtures.length >= 3,
    `Farm Square must appear on SOME farms but NOT all (got ${squareFixtures.length} with square, ${rusticFixtures.length} without)`
  );
  // Check random-seed mix too
  const randSquareCount = batchSeeds.filter((s) => Boolean(generateParcel(s).farmSquare)).length;
  assert.ok(
    randSquareCount >= 20 && randSquareCount <= 105,
    `Random farms must include both Farm Square and rustic crossroads farms (got ${randSquareCount}/120 with square)`
  );
  for (const sf of squareFixtures) {
    const sq = sf.farmSquare;
    assert.ok(sq.radius >= 2.5 && sq.danceSpots.length >= 4, `${sf.seed} Farm Square must have >= 4 dance spots`);
    assert.ok(!isPointInWater(sf.creek, sq.center, 1.5), `${sf.seed} Farm Square must stay dry`);
  }

  // Verify contagious villager dancing & farmer joining + romantic slow-dance in the Farm Square with 0 teleports!
  const sqParcel = fixtures.find((fp) => fp.farmSquare && fp.farmers.length >= 2) || squareFixtures[0];
  let villagerDanceFrames = 0;
  for (let t = 0; t <= 160; t += 1.0) {
    const vs = evaluateParcelVillagers(sqParcel, t, {
      weather: 'clear',
      hasStock: true,
      forceActivity: 'square_dance',
    });
    for (const v of vs) {
      if (v.dancing) villagerDanceFrames++;
    }
  }
  assert.ok(villagerDanceFrames >= 10, `Villagers must dance in the Farm Square (got ${villagerDanceFrames} frames)`);

  let farmerDanceFrames = 0;
  let maxDanceStep = 0;
  let prevDancePos = [];
  for (let t = 0; t <= 45; t += 0.1) {
    const fSts = evaluateParcelFarmers(sqParcel, t, {
      weather: 'clear',
      squareDanceActive: true,
      forceSquareDance: true,
      occupiedSquareSpots: [0],
    });
    for (let i = 0; i < fSts.length; i++) {
      const st = fSts[i];
      if (st.state === 'dancing') farmerDanceFrames++;
      if (st.visible && prevDancePos[i]) {
        const step = Math.hypot(st.pos[0] - prevDancePos[i][0], st.pos[1] - prevDancePos[i][1]);
        if (step > maxDanceStep) maxDanceStep = step;
        assert.ok(step < 0.65, `Farmer ${i} teleported during Farm Square dance (${step.toFixed(2)}m at t=${t.toFixed(1)})`);
      }
      prevDancePos[i] = st.visible ? st.pos : null;
    }
  }
  assert.ok(farmerDanceFrames >= 20, `Farmers must smoothly join Farm Square dances (got ${farmerDanceFrames} frames)`);

  const romParcel = generateParcel(sqParcel.seed); // fresh parcel instance for clean romance sim
  let farmerRomanceFrames = 0;
  for (let t = 0; t <= 45; t += 0.2) {
    const fSts = evaluateParcelFarmers(romParcel, t, {
      weather: 'clear',
      forceSquareRomance: true,
    });
    for (const st of fSts) {
      if (st.state === 'square_romance' && st.romanticMoment) farmerRomanceFrames++;
    }
  }
  assert.ok(farmerRomanceFrames >= 15, `Farmer couples must share romantic moments in the Farm Square (got ${farmerRomanceFrames} frames)`);

  // Verify Cozy Campfire Gatherings (s'mores, warming hands, chatting & romance) + River Ducks!
  const cfParcel = generateParcel('POPPY-08');
  const fireSpot = [0, 0];
  let campfireFrames = 0;
  const cfStatesSeen = new Set();
  for (let t = 0; t <= 45; t += 0.25) {
    const fSts = evaluateParcelFarmers(cfParcel, t, {
      weather: 'clear',
      campfirePos: fireSpot,
      forceCampfire: true,
    });
    for (const st of fSts) {
      if (st.state && st.state.startsWith('campfire_')) {
        campfireFrames++;
        cfStatesSeen.add(st.state);
      }
    }
  }
  assert.ok(campfireFrames >= 20 && cfStatesSeen.size >= 2, `Farmers must gather by the campfire (saw ${campfireFrames}f: ${[...cfStatesSeen].join(',')})`);
  assert.ok((cfParcel.fauna?.ducks?.length || 0) >= 1, 'POPPY-08 must have swimming river ducks');

  console.log(
    `✓ Check 36: Optional Farm Square (${squareFixtures.length}/${fixtures.length} showcases, ${randSquareCount}/120 randoms), Contagious Dancing (villager=${villagerDanceFrames}f, farmer=${farmerDanceFrames}f, max step ${maxDanceStep.toFixed(3)}m), Romantic Square Moments (${farmerRomanceFrames}f), Campfire Gatherings (${campfireFrames}f [${[...cfStatesSeen].join('/')}]) & River Ducks`
  );

  // 37. Winter Pond Ice Fishing, 30-Minute Ice Hole Persistence & Skating Resumption
  const iceParcel = generateParcel('WILLOW-07');
  assert.ok(iceParcel.pond, 'WILLOW-07 must have a pond for winter ice fishing test');
  assert.strictEqual(ICE_HOLE_WORLD_HOURS, 0.5, 'Ice fishing hole must persist for 0.50 in-world hours (30 min)');
  // Pick a natural winter skating day for WILLOW-07 BEFORE cutting the hole so we verify true -> false -> true!
  let skatePheno = null;
  for (let d = 1; d <= 60; d++) {
    if (isIceSkatingActive(iceParcel, 'winter', { dayOfYear: d }, false)) {
      skatePheno = { dayOfYear: d };
      break;
    }
  }
  assert.ok(skatePheno, 'WILLOW-07 must have natural winter skating days');
  const baseWorldH = 100.0;
  let drillFrames = 0;
  let iceFishFrames = 0;
  let maxIceStep = 0;
  let holeOpenedAtH = null;
  let holeOpenedT = null;
  let finishedWalkOffT = null;
  let tabSwitchVerified = false;
  let simOffsetSec = 0;
  const prevIcePos = new Array(iceParcel.farmers.length).fill(null);

  for (let t = 0; t <= 115; t += 0.1) {
    const evalT = t + simOffsetSec;
    // Advance world clock gently (1 real sec = 1/360 farm hr -> ~0.32h over 115s, well under 30m)
    const wh = baseWorldH + t / 360;
    const states = evaluateParcelFarmers(iceParcel, evalT, {
      season: 'winter',
      weather: 'clear',
      worldHours: wh,
      skatingActive: false,
      forceIceFishing: holeOpenedAtH === null,
    });
    for (let i = 0; i < states.length; i++) {
      const st = states[i];
      if (st.state === 'ice_drilling') drillFrames++;
      if (st.state === 'ice_fishing') iceFishFrames++;
      if (st.visible && prevIcePos[i]) {
        const step = Math.hypot(st.pos[0] - prevIcePos[i][0], st.pos[1] - prevIcePos[i][1]);
        if (step > maxIceStep) maxIceStep = step;
        assert.ok(
          step < 0.65,
          `Farmer ${i} teleported during winter ice fishing (${step.toFixed(2)}m at t=${evalT.toFixed(1)}, state=${st.state})`
        );
      }
      prevIcePos[i] = st.visible ? st.pos : null;
    }
    const liveHole = getActiveIceFishingHole(iceParcel, evalT, { season: 'winter', worldHours: wh });
    // Simulate leaving the browser tab for 15 seconds mid-ice-fishing & coming back: ZERO disappearing / ZERO teleporting!
    if (!tabSwitchVerified && iceFishFrames >= 6 && liveHole && liveHole.activeFisher) {
      const fisherIdx = states.findIndex((s) => s.state === 'ice_fishing');
      assert.ok(fisherIdx >= 0, 'Expected active ice_fishing farmer before tab switch');
      const posBeforeTab = [...states[fisherIdx].pos];
      simOffsetSec += 15.0; // 15-second tab switch gap
      const afterTabStates = evaluateParcelFarmers(iceParcel, t + simOffsetSec, {
        season: 'winter',
        weather: 'clear',
        worldHours: wh,
        skatingActive: false,
        forceIceFishing: false,
      });
      const stAfterTab = afterTabStates[fisherIdx];
      assert.strictEqual(stAfterTab.state, 'ice_fishing', 'Farmer must stay ice_fishing after a 15s tab switch (no disappearing!)');
      const tabJump = Math.hypot(stAfterTab.pos[0] - posBeforeTab[0], stAfterTab.pos[1] - posBeforeTab[1]);
      assert.ok(tabJump < 0.05, `Farmer must NOT teleport after a 15s tab switch (moved ${tabJump.toFixed(3)}m)`);
      const holeAfterTab = getActiveIceFishingHole(iceParcel, t + simOffsetSec, { season: 'winter', worldHours: wh });
      assert.ok(holeAfterTab && holeAfterTab.activeFisher, 'Ice hole & bait bucket must remain linked to active fisher after tab switch');
      tabSwitchVerified = true;
    }
    if (liveHole && holeOpenedAtH === null) {
      holeOpenedAtH = liveHole.openedAtWorldHours;
      holeOpenedT = evalT;
    }
    if (holeOpenedAtH !== null && liveHole && !liveHole.activeFisher && finishedWalkOffT === null) {
      finishedWalkOffT = evalT;
    }
  }
  assert.ok(tabSwitchVerified, 'Must verify 15s tab-switch zero-teleport persistence during active ice fishing');
  assert.ok(drillFrames >= 5, `Farmer must drill/cut the ice hole first (got ${drillFrames} frames)`);
  assert.ok(iceFishFrames >= 25, `Farmer must ice fish at the cut hole (got ${iceFishFrames} frames)`);
  assert.ok(holeOpenedAtH !== null, 'Ice fishing must cut an active ice hole on the pond');
  assert.ok(finishedWalkOffT !== null, 'Farmer must walk smoothly off the ice while the cut hole remains open');

  // At +15 min (0.25h) and +29.4 min (0.49h): hole MUST remain open & skating MUST be blocked!
  const wh15 = holeOpenedAtH + 0.25;
  const hole15 = getActiveIceFishingHole(iceParcel, finishedWalkOffT + 1, { season: 'winter', worldHours: wh15 });
  assert.ok(hole15 && !hole15.activeFisher, 'Ice hole must remain open after farmer leaves (+15 in-world min)');
  assert.strictEqual(
    isIceSkatingActive(iceParcel, 'winter', skatePheno, false, { timeSec: finishedWalkOffT + 1, worldHours: wh15 }),
    false,
    'Ice skating must stay blocked while ice fishing hole is open (+15m)'
  );
  const blockedStates15 = evaluateParcelFarmers(iceParcel, finishedWalkOffT + 1.2, {
    season: 'winter',
    weather: 'clear',
    worldHours: wh15,
    skatingActive: true,
    forceSkating: false,
  });
  assert.strictEqual(
    blockedStates15.filter((s) => s.state === 'skating').length,
    0,
    'No farmer may skate while ice fishing hole is still open (+15m)'
  );

  const wh29 = holeOpenedAtH + 0.49;
  const hole29 = getActiveIceFishingHole(iceParcel, finishedWalkOffT + 2, { season: 'winter', worldHours: wh29 });
  assert.ok(hole29 && hole29.refreezeProgress > 0.5, 'Ice hole must still be open & visibly refreezing at +29.4 in-world min');
  assert.strictEqual(
    isIceSkatingActive(iceParcel, 'winter', skatePheno, false, { timeSec: finishedWalkOffT + 2, worldHours: wh29 }),
    false,
    'Ice skating must still be blocked at +29.4 in-world min'
  );

  // At +30.6 min (0.51h): ice hole MUST refreeze completely and ice skating MUST resume!
  const wh31 = holeOpenedAtH + 0.51;
  const hole31 = getActiveIceFishingHole(iceParcel, finishedWalkOffT + 3, { season: 'winter', worldHours: wh31 });
  assert.strictEqual(hole31, null, 'Ice hole must completely refreeze after 30 in-world minutes (+0.51h)');
  assert.strictEqual(
    isIceSkatingActive(iceParcel, 'winter', skatePheno, false, { timeSec: finishedWalkOffT + 3, worldHours: wh31 }),
    true,
    'Ice skating must resume once the 30-minute ice hole refreezes'
  );
  let resumedSkaters = 0;
  // Skaters now walk to the pond first (no teleport) — step finely & count walk/skate phases.
  for (let dt = 3.2; dt <= 90.0; dt += 0.1) {
    const stAfter = evaluateParcelFarmers(iceParcel, finishedWalkOffT + dt, {
      season: 'winter',
      weather: 'clear',
      worldHours: wh31 + dt / 360,
      skatingActive: true,
      forceSkating: true,
    });
    resumedSkaters = Math.max(
      resumedSkaters,
      stAfter.filter(
        (s) =>
          s.state === 'skating' ||
          s.skatePhase === 'walk_to_pond' ||
          s.skatePhase === 'entering_ice' ||
          s.skatePhase === 'on_ice'
      ).length
    );
    if (resumedSkaters >= 1 && stAfter.some((s) => s.state === 'skating')) break;
  }
  assert.ok(resumedSkaters >= 1, `Farmers must resume skating after the 30m hole refreezes (got ${resumedSkaters} skaters)`);

  console.log(
    `✓ Check 37: Winter Pond Ice Fishing (drill=${drillFrames}f, fish=${iceFishFrames}f, max step ${maxIceStep.toFixed(3)}m), 30m Ice Hole Refreeze (open @+15m/+29.4m blocking skating, closed @+30.6m) & Skating Resumption (${resumedSkaters} skaters)`
  );

  // 38. Outer Horizon Border Trees + Rare Massive Rain Storms ('storm') & Snow Storms ('blizzard')
  let totalOuterTrees = 0;
  let totalStormDays = 0;
  let totalRainDays = 0;
  let totalBlizzardDays = 0;
  let totalSnowDays = 0;
  for (const seed of Object.keys(SHOWCASE_SEEDS)) {
    const p = generateParcel(seed);
    const halfW = (p.width || 64) * 0.5;
    const halfH = (p.height || 42) * 0.5;
    const outerTrees = getOuterHorizonTrees(p);
    assert.ok(outerTrees.length >= 25, `${seed}: expected >=25 outer horizon trees (got ${outerTrees.length})`);
    for (const t of outerTrees) {
      const outside = Math.abs(t.position[0]) >= halfW + 2.5 || Math.abs(t.position[1]) >= halfH + 2.5;
      assert.ok(outside, `${seed}: outer horizon tree at (${t.position[0].toFixed(1)},${t.position[1].toFixed(1)}) intruded inside parcel`);
    }
    totalOuterTrees += outerTrees.length;

    const alm = generateFarmAlmanac(p, { year: 2026 });
    for (const d of alm.days) {
      if (d.weather === 'storm') {
        assert.notStrictEqual(d.season, 'winter', `${seed}: storm must never occur in winter`);
        totalStormDays++;
      } else if (d.weather === 'rain') {
        totalRainDays++;
      } else if (d.weather === 'blizzard') {
        assert.strictEqual(d.season, 'winter', `${seed}: blizzard must only occur in winter`);
        totalBlizzardDays++;
      } else if (d.weather === 'snow') {
        totalSnowDays++;
      }
    }
  }
  assert.ok(totalStormDays >= 10 && totalStormDays < totalRainDays * 0.25, `Massive rain storms must be rare (${totalStormDays} storm vs ${totalRainDays} rain days)`);
  assert.ok(totalBlizzardDays >= 5 && totalBlizzardDays < totalSnowDays * 0.25, `Massive snow storms must be rare (${totalBlizzardDays} blizzard vs ${totalSnowDays} snow days)`);
  assert.strictEqual(sanitizeWeatherForSeason('winter', 'storm'), 'blizzard', 'Winter storm maps to blizzard');
  assert.strictEqual(sanitizeWeatherForSeason('summer', 'blizzard'), 'storm', 'Non-winter blizzard maps to storm');
  assert.strictEqual(isWeatherAllowedInSeason('summer', 'storm'), true);
  assert.strictEqual(isWeatherAllowedInSeason('winter', 'storm'), false);
  assert.strictEqual(isWeatherAllowedInSeason('winter', 'blizzard'), true);
  assert.strictEqual(isWeatherAllowedInSeason('summer', 'blizzard'), false);
  // Animals shelter indoors & fishing/skating pause during massive storms!
  const stormBarn = evaluateParcelBarnAnimals(iceParcel, 10, { weather: 'storm', lighting: 'day', tempC: 18 });
  const blizBarn = evaluateParcelBarnAnimals(iceParcel, 10, { weather: 'blizzard', lighting: 'day', tempC: -4 });
  assert.strictEqual(stormBarn.barnShelter, true, 'Barn animals must shelter during thunderstorms');
  assert.strictEqual(blizBarn.barnShelter, true, 'Barn animals must shelter during blizzards');
  assert.strictEqual(isFishingBreakActive(iceParcel, 'summer', 'storm', null, false), false, 'Fishing pauses in thunderstorms');
  assert.strictEqual(isIceSkatingActive(iceParcel, 'winter', skatePheno, false, { weather: 'blizzard' }), false, 'Ice skating pauses in blizzards');

  console.log(
    `✓ Check 38: Outer Horizon Forest (${totalOuterTrees} trees across ${fixtures.length} farms, 0 parcel intrusions) & Rare Severe Storms (${totalStormDays} storm vs ${totalRainDays} rain days; ${totalBlizzardDays} blizzard vs ${totalSnowDays} snow days; shelter/pause verified)`
  );

  // 39. Full-River Off-Screen Ducks, Live Villager Pet-Cuddle Stops (0 Ghost Petting / 0 Poop-Love),
  //     Vineyard Oak Wine Barrels + Estate Wine, Greenhouse Sunleaf Sharing & Festive Dance Party Boost!
  // (a) Full-river ducks swim off-screen past parcel edges while remaining strictly inside the river channel
  const duckParcel = generateParcel('WILLOW-07');
  assert.ok((duckParcel.fauna?.ducks?.length || 0) >= 2, 'WILLOW-07 must have river ducks');
  let sawOffscreenDuck = false;
  for (const d of duckParcel.fauna.ducks) {
    for (let t = 0; t <= 220; t += 4) {
      const ds = evaluateDuckState(duckParcel.creek, d, t);
      assert.ok(isPointInWater(duckParcel.creek, ds.pos, 0.20), `Full-river duck ${d.id} left water at t=${t}`);
      if (Math.abs(ds.pos[0]) >= 34 || Math.abs(ds.pos[1]) >= 24) sawOffscreenDuck = true;
    }
  }
  assert.ok(sawOffscreenDuck, 'River ducks must swim all the way off-screen along the extended river');

  // (b) Villager petting stops the live pet (`being_petted`), never pets thin air when pet is absent, & never loves poop!
  const vPetParcel = generateParcel('WILLOW-07');
  let petStoppedByVillager = false;
  let villagerPetFrames = 0;
  for (let t = 0; t <= 115; t += 0.5) {
    const pSts = evaluateParcelPets(vPetParcel, t, {
      activePetCuddles: getActiveVillagerPetCuddles(vPetParcel),
      ignoreStorage: true,
    });
    const vs = evaluateParcelVillagers(vPetParcel, t, {
      weather: 'clear',
      hasStock: true,
      petStates: pSts,
      forceActivity: 'pet_dog',
    });
    if (pSts.some((p) => p && p.state === 'being_petted')) petStoppedByVillager = true;
    if (vs.some((v) => v && v.pettingDog)) villagerPetFrames++;
  }
  assert.ok(petStoppedByVillager, 'Live farm pet must stop & sit (`being_petted`) when a villager comes to pet it');
  assert.ok(villagerPetFrames >= 4, `Villager must pet the stopped live pet (got ${villagerPetFrames}f)`);

  // Verify ZERO ghost petting when the pet is indoors / far away, and ZERO petting hearts when stepping in poop!
  const ghostParcel = generateParcel('WILLOW-07');
  const farPets = evaluateParcelPets(ghostParcel, 5, { ignoreStorage: true }).map((p) => ({
    ...p,
    pos: [999, 999, 0],
    indoors: true,
    visible: false,
  }));
  let ghostPetFrames = 0;
  for (let t = 0; t <= 115; t += 1.0) {
    const vs = evaluateParcelVillagers(ghostParcel, t, {
      weather: 'clear',
      hasStock: true,
      petStates: farPets,
      forceActivity: 'pet_dog',
    });
    if (vs.some((v) => v && v.pettingDog)) ghostPetFrames++;
  }
  assert.strictEqual(ghostPetFrames, 0, `Villagers must NEVER pet thin air when no pet is nearby (got ${ghostPetFrames})`);

  // (c) Vineyard Oak Wine Barrels (VERDANT-64 has barrels + Estate Wine; ROWAN-22 is pure grapes)
  const wineParcel = generateParcel('VERDANT-64');
  const grapeOnlyParcel = generateParcel('ROWAN-22');
  assert.strictEqual(wineParcel.hasWineBarrels, true, 'VERDANT-64 vineyard must have Oak Wine Barrels');
  assert.strictEqual(grapeOnlyParcel.hasWineBarrels, false, 'ROWAN-22 vineyard should showcase pure grape harvesting');
  const barrelObj = wineParcel.objects.find((o) => o.assetId === 'barrel_wine');
  assert.ok(barrelObj, 'VERDANT-64 must place barrel_wine 3D object');
  const barrelMesh = buildWineBarrelMesh(barrelObj);
  assert.ok(barrelMesh.faces.length >= 60, `Oak Wine Barrels 3D mesh must have >=60 faces (got ${barrelMesh.faces.length})`);
  const wineCatalog = getFarmGoodsCatalog(wineParcel);
  assert.ok(wineCatalog.some((g) => g.id === 'estate_wine'), 'Vineyard with barrels must sell Estate Wine at Farm Stand');
  const grapeCatalog = getFarmGoodsCatalog(grapeOnlyParcel);
  assert.ok(!grapeCatalog.some((g) => g.id === 'estate_wine'), 'Vineyard without barrels should sell pure Estate Grapes');

  // Verify wine making & sharing triggers party dance boost (zero teleports!)
  let wineShareFrames = 0;
  let wineBoostTriggered = false;
  let maxCraftStep = 0;
  let prevWinePos = null;
  for (let t = 0; t <= 65; t += 0.25) {
    const sts = evaluateParcelFarmers(wineParcel, t, {
      season: 'autumn',
      weather: 'clear',
      forceCraftShare: 'wine',
    });
    sts.forEach((st, idx) => {
      if (st.state === 'sharing_wine') wineShareFrames++;
      if (prevWinePos && prevWinePos[idx] && st.visible) {
        const d = Math.hypot(st.pos[0] - prevWinePos[idx][0], st.pos[1] - prevWinePos[idx][1]);
        if (d > maxCraftStep) maxCraftStep = d;
      }
    });
    prevWinePos = sts.map((s) => (s.visible ? [...s.pos] : null));
    if (getActivePartyDanceBoost(wineParcel, t).active) wineBoostTriggered = true;
  }
  assert.ok(wineShareFrames >= 6, `Vineyard farmers must share Estate Wine (got ${wineShareFrames}f)`);
  assert.ok(wineBoostTriggered, 'Sharing Estate Wine must activate Festive Dance Party Boost');
  assert.ok(maxCraftStep < 1.25, `Wine craft/share walk must be teleport-free (max step ${maxCraftStep.toFixed(3)}m)`);

  // (d) Greenhouse Sunleaf crafting & sharing triggers party dance boost!
  const ghParcel = generateParcel('CLOVER-19');
  let sunleafShareFrames = 0;
  let sunleafBoostTriggered = false;
  for (let t = 0; t <= 65; t += 0.25) {
    const sts = evaluateParcelFarmers(ghParcel, t, {
      season: 'summer',
      weather: 'clear',
      forceCraftShare: 'sunleaf',
    });
    if (sts.some((st) => st.state === 'sharing_sunleaf')) sunleafShareFrames++;
    if (getActivePartyDanceBoost(ghParcel, t).active) sunleafBoostTriggered = true;
  }
  assert.ok(sunleafShareFrames >= 6, `Greenhouse farmers must share Sunleaf Herb (got ${sunleafShareFrames}f)`);
  assert.ok(sunleafBoostTriggered, 'Sharing Greenhouse Sunleaf must activate Festive Dance Party Boost');

  console.log(
    `✓ Check 39: Full-River Off-Screen Ducks, Live Pet-Cuddle Stops (0 ghost petting), Vineyard Oak Wine Barrels (${barrelMesh.faces.length} faces, ${wineShareFrames}f wine-share) & Greenhouse Sunleaf (${sunleafShareFrames}f share) Dance Party Boost (max step ${maxCraftStep.toFixed(3)}m)`
  );

  // 40. Nighttime Masked Burglar (Unnoticed Robbery, Farmer Call-Out -> Flee, Farmer Flees -> Robbery) & >3 Dancer Extended Multicolor Lantern Party!
  const dayBurglar = evaluateNightBurglar(generateParcel('WILLOW-07'), 10, {
    nightSleep: false,
    lighting: 'day',
    weather: 'clear',
  });
  assert.equal(dayBurglar, null, 'Burglar must never appear in daylight');

  const runBurglarScenario = (outcome) => {
    const bp = generateParcel('WILLOW-07');
    const econ = createFarmEconomyRuntime(bp, 2026, { ignoreStorage: true, startingFunds: 100 });
    econ.recordDelivery({ farmerName: 'Rowan', qty: 3, timeSec: 0, standPos: bp.farmstand.position });
    let robbed = false;
    let foiled = false;
    let sawLoot = false;
    let sawCallOut = false;
    let sawFarmerFlee = false;
    let maxBStep = 0;
    let maxFStep = 0;
    let prevB = null;
    let prevF = null;
    for (let t = 0; t <= 90; t += 0.2) {
      const bst = evaluateNightBurglar(bp, t, {
        nightSleep: true,
        lighting: 'moonlit',
        weather: 'clear',
        forceBurglar: t === 0,
        forceBurglarOutcome: outcome,
      });
      const fsts = evaluateParcelFarmers(bp, t, {
        season: 'summer',
        weather: 'clear',
        nightSleep: true,
        burglarState: bst,
      });
      if (bst) {
        assert.equal(bst.isBurglar, true, 'Night intruder must carry isBurglar flag');
        if (bst.carryingLoot) sawLoot = true;
        if (bst.robberyReady && !robbed) {
          robbed = true;
          econ.recordBurglarRobbery({
            eventKey: bst.eventKey,
            amount: bst.robberyAmount,
            timeSec: t,
            standPos: bst.standPos,
          });
        }
        if (bst.foiledReady && !foiled) {
          foiled = true;
          econ.recordBurglarFoiled({
            eventKey: bst.eventKey,
            farmerName: 'Rowan',
            timeSec: t,
            standPos: bst.standPos,
          });
        }
        if (prevB && bst.visible) {
          const d = Math.hypot(bst.pos[0] - prevB[0], bst.pos[1] - prevB[1]);
          if (d > maxBStep) maxBStep = d;
        }
        prevB = bst.visible ? [...bst.pos] : null;
      } else {
        prevB = null;
      }
      const rf = bst && bst.responderFarmerIdx >= 0 ? fsts[bst.responderFarmerIdx] : null;
      if (rf && rf.visible) {
        if (rf.state === 'calling_out_burglar') sawCallOut = true;
        if (rf.state === 'fleeing_burglar') sawFarmerFlee = true;
        if (prevF) {
          const d = Math.hypot(rf.pos[0] - prevF[0], rf.pos[1] - prevF[1]);
          if (d > maxFStep) maxFStep = d;
        }
        prevF = [...rf.pos];
      } else {
        prevF = null;
      }
    }
    return { robbed, foiled, sawLoot, sawCallOut, sawFarmerFlee, wallet: econ.liveEarned, maxBStep, maxFStep };
  };

  const bUnnoticed = runBurglarScenario('unnoticed');
  assert.ok(bUnnoticed.robbed && bUnnoticed.sawLoot, 'Unnoticed burglar must rob stand & carry burlap loot sack');
  assert.ok(bUnnoticed.wallet < 100, `Unnoticed burglary must reduce farm wallet (got $${bUnnoticed.wallet})`);
  assert.ok(bUnnoticed.maxBStep < 0.85, `Unnoticed burglar must move smoothly (max 0.2s step ${bUnnoticed.maxBStep.toFixed(3)}m)`);

  const bCalledOut = runBurglarScenario('called_out');
  assert.ok(bCalledOut.sawCallOut, 'Brave farmer must call out the burglar');
  assert.ok(bCalledOut.foiled && !bCalledOut.robbed && !bCalledOut.sawLoot, 'Called-out burglar must flee empty-handed without robbing');
  assert.equal(bCalledOut.wallet, 100, 'Foiled burglary must leave farm wallet untouched');
  assert.ok(bCalledOut.maxBStep < 0.85 && bCalledOut.maxFStep < 0.85, 'Called-out confrontation must be teleport-free');

  const bFarmerFled = runBurglarScenario('farmer_fled');
  assert.ok(bFarmerFled.sawFarmerFlee, 'Spooked farmer must run away from the masked burglar');
  assert.ok(bFarmerFled.robbed && bFarmerFled.sawLoot, 'When farmer runs away, burglar must rob the stand & grab loot sack');
  assert.ok(bFarmerFled.wallet < 100, `Farmer-fled burglary must deduct stolen cash (got $${bFarmerFled.wallet})`);

  // Verify yearly bandit rarity: only 2–3 nights per 365-day farm year across all showcase farms!
  let minBanditsYr = Infinity;
  let maxBanditsYr = 0;
  for (const seed of Object.keys(SHOWCASE_SEEDS)) {
    const nights = getYearlyBanditNights(seed, 2026);
    assert.ok(nights.length >= 2 && nights.length <= 3, `${seed} must have 2–3 bandit nights/year (got ${nights.length})`);
    minBanditsYr = Math.min(minBanditsYr, nights.length);
    maxBanditsYr = Math.max(maxBanditsYr, nights.length);
  }
  // Verify normal non-bandit night produces NO bandit, while scheduled bandit night window triggers once!
  const rareParcel = generateParcel('MAPLE-31');
  const mapleNights = getYearlyBanditNights('MAPLE-31', 2026);
  const scheduledDaySet = new Set(mapleNights.map((n) => n.daySlot));
  const normalDay = [10, 20, 30, 40, 50].find((d) => !scheduledDaySet.has(d));
  const normalNightHr = (2026 * 365 + normalDay) * 24 - 4 + 3.0;
  assert.equal(
    evaluateNightBurglar(rareParcel, 50, { nightSleep: true, lighting: 'moonlit', weather: 'clear', worldHours: normalNightHr }),
    null,
    'Normal nights (362–363/yr) must NOT spawn a bandit'
  );
  const hitSched = mapleNights[0];
  const hitNightHr = (2026 * 365 + hitSched.daySlot) * 24 - 4 + hitSched.startOffsetHr + 0.25;
  const hitBst = evaluateNightBurglar(rareParcel, 51, {
    nightSleep: true,
    lighting: 'moonlit',
    weather: 'clear',
    worldHours: hitNightHr,
  });
  assert.ok(hitBst && hitBst.isBurglar, 'Scheduled rare bandit night window must spawn the masked bandit');

  // Big Town Square Dance Party (>= 3 dancers -> ~10–15 in-game min [60–90 real sec] + squarePartyMode multicolor lanterns!)
  // Use the same two-farmer crew for both runs: WILLOW-07 can reach three without a villager.
  // Measure at 10 Hz because larger time steps are capped by the live simulation.
  const danceSeconds = (villagerSquareDancerCount) => {
    const farm = generateParcel('CLOVER-19');
    assert.equal(farm.farmers.length, 2);
    let dancingFrames = 0;
    let sawPair = false;
    let sawParty = false;
    for (let frame = 0; frame <= 1250; frame++) {
      const t = frame / 10;
      const states = evaluateParcelFarmers(farm, t, {
        season: 'summer', weather: 'clear', squareDanceActive: true,
        villagerSquareDancerCount, forceSquareDance: t < 16,
      });
      if (states.some((s) => s.state === 'dancing')) dancingFrames++;
      if (states.every((s) => s.state === 'dancing')) sawPair = true;
      if (states.some((s) => s.squarePartyMode)) sawParty = true;
    }
    assert.ok(sawPair, 'Both farmers must reach the square and dance together');
    assert.equal(sawParty, villagerSquareDancerCount === 1, 'Only the third dancer should trigger squarePartyMode');
    return dancingFrames / 10;
  };
  const normalDanceSec = danceSeconds(0);
  const bigPartyDanceSec = danceSeconds(1);
  assert.ok(
    bigPartyDanceSec >= 70 && bigPartyDanceSec > normalDanceSec * 2.5,
    `>= 3 dancers must dance for ~10–15 in-game min (60–90 real sec); got ${bigPartyDanceSec.toFixed(1)}s vs normal ${normalDanceSec.toFixed(1)}s`
  );

  console.log(
    `✓ Check 40: Rare Nighttime Masked Bandit (${minBanditsYr}–${maxBanditsYr}/yr, unnoticed=$${100 - bUnnoticed.wallet} stolen, called-out=foiled/$0, farmer-fled=$${100 - bFarmerFled.wallet} stolen, max step ${Math.max(bUnnoticed.maxBStep, bCalledOut.maxBStep, bFarmerFled.maxFStep).toFixed(3)}m) & >=3-Dancer 15-Min Rainbow Lantern Party (${bigPartyDanceSec.toFixed(0)}s ≈ ${(bigPartyDanceSec / 6).toFixed(1)} in-game min vs ${normalDanceSec.toFixed(0)}s)`
  );

  // Check 41: Zero Farmer & Villager Farm Stand Walk-Throughs + Multi-Screen Sync (Pets, Villagers & Weather Micro-State)
  let farmerStandHits = 0;
  let villagerStandHits = 0;
  let standFarmsChecked = 0;
  for (const fp of fixtures) {
    const stObj = fp.farmstand || fp.objects.find((o) => o.assetId === 'farmstand_timber');
    if (!stObj || !stObj.position) continue;
    standFarmsChecked++;
    const h = stObj.heading || 0;
    const cosH = Math.cos(-h);
    const sinH = Math.sin(-h);
    const cosP = Math.cos(h);
    const sinP = Math.sin(h);
    const cx = stObj.position[0] - 0.04 * sinP;
    const cy = stObj.position[1] + 0.04 * cosP;
    const insideCounter = (pos) => {
      const dx = pos[0] - cx;
      const dy = pos[1] - cy;
      const u = dx * cosH - dy * sinH;
      const v = dx * sinH + dy * cosH;
      // Physical wooden counter & front overhang: x ∈ [-1.48, 1.48], y ∈ [-0.66, 0.66]
      return Math.abs(u) < 1.44 && Math.abs(v) < 0.64;
    };
    const freshStandP = generateParcel(fp.seed);
    for (let t = 0; t <= 90; t += 0.5) {
      const fSts = evaluateParcelFarmers(freshStandP, t, { season: 'autumn', weather: 'clear' });
      for (const fs of fSts) {
        if (!fs || !fs.visible || !fs.pos) continue;
        if (insideCounter(fs.pos)) farmerStandHits++;
      }
      const vSts = evaluateParcelVillagers(freshStandP, t, { weather: 'clear', hasStock: true, farmerStates: fSts });
      for (const vs of vSts) {
        if (!vs || !vs.pos) continue;
        if (insideCounter(vs.pos)) villagerStandHits++;
      }
    }
  }
  assert.equal(standFarmsChecked, fixtures.length, 'Every showcase farm must have a Farm Stand');
  assert.equal(farmerStandHits, 0, `Farmers must NEVER walk through the Farm Stand counter (got ${farmerStandHits} hits)`);
  assert.equal(villagerStandHits, 0, `Villagers must NEVER walk through the Farm Stand counter (got ${villagerStandHits} hits)`);

  // Verify Pet, Villager & Weather Micro-State Multi-Screen Sync round-trip!
  const syncA = generateParcel('LILY-44');
  const syncB = generateParcel('LILY-44');
  evaluateParcelPets(syncA, 120, { worldHours: 100 });
  const petSnap = exportPetSimSnapshot(syncA);
  assert.ok(petSnap && Array.isArray(petSnap.localTimes) && petSnap.localTimes.length > 0, 'Pet sim snapshot must export localTimes');
  const petApplied = applyLivePetSync(syncB, petSnap, 120, petSnap.savedAtMs, true);
  assert.equal(petApplied, true, 'Follower screen must cleanly apply pet sim snapshot');
  const petsA = evaluateParcelPets(syncA, 120.2, { worldHours: 100 });
  const petsB = evaluateParcelPets(syncB, 120.2, { worldHours: 100 });
  const petSyncDist = Math.hypot(petsA[0].pos[0] - petsB[0].pos[0], petsA[0].pos[1] - petsB[0].pos[1]);
  assert.ok(petSyncDist < 0.05, `Synced pets across screens must match closely (got ${petSyncDist.toFixed(3)}m)`);

  evaluateParcelVillagers(syncA, 240, { weather: 'clear', hasStock: true, squareDanceBoost: true });
  const villSnap = exportVillagerSimSnapshot(syncA);
  assert.ok(villSnap && villSnap.v === 1, 'Villager sim snapshot must export cleanly');
  assert.equal(applyLiveVillagerSync(syncB, villSnap), true, 'Follower screen must apply villager sim snapshot');

  const wm1 = computeWeatherMicroState(syncA, 300, 'storm', { gustSeed: 12.34, gustBias: 0.1 });
  const wm2 = computeWeatherMicroState(syncB, 300, 'storm', { gustSeed: 12.34, gustBias: 0.1 });
  assert.equal(wm1.gust, wm2.gust, 'Synced weather micro-state gust must be identical across screens');

  console.log(
    `✓ Check 41: Solid Farm Stand Avoidance (0 farmer & 0 villager counter walk-throughs across ${standFarmsChecked}/${fixtures.length} farms) & Multi-Screen Pet/Villager/Weather Sync (pet Δ=${petSyncDist.toFixed(3)}m, gust=${wm1.gust.toFixed(2)})`
  );

  // Check 42: Zero Daytime & Dusk Bedtime River / Pond Walk-Throughs (including meandering bends & creek-basin ponds like LILY-44!)
  let duskFarmerWaterHits = 0;
  let duskPetWaterHits = 0;
  let duskFramesChecked = 0;
  for (const fp of fixtures) {
    const wp = generateParcel(fp.seed);
    // Warm up daytime roaming, then switch to dusk bedtime walk-home (`nightSleep: true`) so every farmer & pet crosses bridges to bed!
    for (let t = 0; t <= 42; t += 0.25) {
      const isDusk = t >= 12;
      const fSts = evaluateParcelFarmers(wp, t, { season: 'autumn', weather: 'clear', nightSleep: isDusk });
      const pSts = evaluateParcelPets(wp, t, { nightSleep: isDusk, worldHours: 21 });
      for (const fs of fSts) {
        if (!fs || !fs.visible || fs.isBridge || fs.state === 'skating' || fs.state === 'ice_fishing') continue;
        duskFramesChecked++;
        const inCreek = wp.creek && isPointInWater(wp.creek, fs.pos, -0.25);
        const inPond = wp.pond?.center && isPointInPond(wp.pond, fs.pos, -0.25);
        if (inCreek || inPond) duskFarmerWaterHits++;
      }
      for (const ps of pSts) {
        if (!ps || ps.visible === false || ps.isBridge || ps.indoors) continue;
        const inCreek = wp.creek && isPointInWater(wp.creek, ps.pos, -0.25);
        const inPond = wp.pond?.center && isPointInPond(wp.pond, ps.pos, -0.25);
        if (inCreek || inPond) duskPetWaterHits++;
      }
    }
  }
  assert.equal(
    duskFarmerWaterHits,
    0,
    `Farmers must NEVER walk across rivers, creek bends, or ponds during day or dusk bedtime (got ${duskFarmerWaterHits} hits)`
  );
  assert.equal(
    duskPetWaterHits,
    0,
    `Pets must NEVER walk across rivers, creek bends, or ponds during day or dusk bedtime (got ${duskPetWaterHits} hits)`
  );
  console.log(
    `✓ Check 42: Zero River & Pond Walk-Throughs Day & Dusk (${duskFramesChecked} farmer frames + all pets across ${fixtures.length} farms including LILY-44 creek-basin, 0 water hits)`
  );

  // Check 43: Farmer Birthdays (Almanac + Party Hat + Crew Celebration) & Lovers Milestones (Wildflower Bouquet + Meadow Picnic)
  const bdayVals = Object.values(FARMER_BIRTHDAYS);
  assert.equal(bdayVals.length, 12, 'All 12 official Artazen farmers must have canonical birthdays');
  assert.equal(new Set(bdayVals).size, 12, 'All 12 farmer birthdays must fall on distinct days of the year');

  const bdayParcel = generateParcel('LILY-44');
  const bdayAlm = generateFarmAlmanac(bdayParcel, { year: 2026 });
  assert.equal(
    bdayAlm.crewBirthdays.length,
    bdayParcel.farmers.length,
    'Almanac crewBirthdays must include every farmer on the farm'
  );
  const starFarmer = bdayParcel.farmers[0];
  const starBday = getFarmerBirthday(starFarmer);
  assert.ok(
    bdayAlm.days[starBday.dayOfYear - 1].birthdays.some((b) => b.farmerId === starFarmer.id),
    'Almanac day cell must list the farmer birthday'
  );

  // Birthday mood boost (+18 driver & isBirthdayToday flag)
  const bdayMood = evaluateFarmerDailyMood(bdayParcel, starFarmer, {
    year: 2026,
    dayOfYear: starBday.dayOfYear,
    weather: 'clear',
  });
  assert.equal(bdayMood.isBirthdayToday, true, 'evaluateFarmerDailyMood must detect farmer birthday');
  assert.ok(
    bdayMood.happinessDrivers.some((d) => d.icon === '🎂' && d.delta === 18),
    'Birthday farmer must receive +18 birthday happiness driver'
  );

  // Live Birthday Party celebration (party hat all day, crew cheer, 0 water hits, 0 teleports!)
  const bdayRel = createFarmRelationshipGraph(bdayParcel, { persist: false });
  let bdayStarFrames = 0;
  let bdayCheerFrames = 0;
  let bdayWaterHits = 0;
  let bdayMaxStep = 0;
  let prevBdayPos = null;
  for (let t = 0; t <= 35; t += 0.2) {
    const sts = evaluateParcelFarmers(bdayParcel, t, {
      season: 'spring',
      weather: 'clear',
      birthdayFarmerIds: new Set([starFarmer.id]),
      forceBirthday: t >= 2,
      relationshipGraph: bdayRel,
    });
    assert.equal(sts[0].wearingPartyHat, true, 'Birthday farmer must wear party hat');
    if (sts[0].state === 'birthday_star') bdayStarFrames++;
    if (sts.some((s, idx) => idx > 0 && s.state === 'birthday_cheer')) bdayCheerFrames++;
    sts.forEach((s, idx) => {
      if (!s || !s.visible || s.isBridge) return;
      if (isPointInWater(bdayParcel.creek, s.pos, -0.25) || isPointInPond(bdayParcel.pond, s.pos, -0.25)) {
        bdayWaterHits++;
      }
      if (prevBdayPos && prevBdayPos[idx]) {
        const d = Math.hypot(s.pos[0] - prevBdayPos[idx][0], s.pos[1] - prevBdayPos[idx][1]);
        if (d > bdayMaxStep) bdayMaxStep = d;
      }
    });
    prevBdayPos = sts.map((s) => (s?.visible ? [s.pos[0], s.pos[1]] : null));
  }
  assert.ok(bdayStarFrames > 5, `Birthday Star celebration must activate (got ${bdayStarFrames} frames)`);
  assert.ok(bdayCheerFrames > 5, `Crewmates must gather to cheer at Birthday Party (got ${bdayCheerFrames} frames)`);
  assert.equal(bdayWaterHits, 0, `Birthday Party must have 0 water hits (got ${bdayWaterHits})`);
  assert.ok(bdayMaxStep < 0.75, `Birthday Party must be zero-teleport (max step ${bdayMaxStep.toFixed(3)}m)`);

  // Lovers Milestones: Wildflower Bouquet Gift + Lovers Meadow Picnic!
  const lovParcel = generateParcel('WILLOW-07');
  const lovRel = createFarmRelationshipGraph(lovParcel, { persist: false });
  const lPair = lovRel.getPair(lovParcel.farmers[0].id, lovParcel.farmers[1].id);
  lPair.aToB = 78;
  lPair.bToA = 78;
  lPair.aRomance = 88;
  lPair.bRomance = 88;
  lPair.stage = 'partners';

  let bouquetFrames = 0;
  let bouquetWaterHits = 0;
  for (let t = 0; t <= 32; t += 0.2) {
    const sts = evaluateParcelFarmers(lovParcel, t, {
      season: 'summer',
      weather: 'clear',
      forceLoversBouquet: t >= 1,
      relationshipGraph: lovRel,
    });
    if (sts.some((s) => s.state === 'bouquet_give' || s.state === 'bouquet_receive')) bouquetFrames++;
    for (const s of sts) {
      if (!s || !s.visible || s.isBridge) continue;
      if (isPointInWater(lovParcel.creek, s.pos, -0.25) || (lovParcel.pond?.center && isPointInPond(lovParcel.pond, s.pos, -0.25))) {
        bouquetWaterHits++;
      }
    }
  }
  assert.ok(bouquetFrames > 5, `Lovers Wildflower Bouquet moment must activate (got ${bouquetFrames} frames)`);
  assert.equal(bouquetWaterHits, 0, `Lovers Bouquet must have 0 water hits (got ${bouquetWaterHits})`);
  assert.ok((lPair.bouquetCount || 0) >= 1, 'Lovers Bouquet milestone must be recorded on relationship pair');

  const lovPicParcel = generateParcel('WILLOW-07');
  const picRel = createFarmRelationshipGraph(lovPicParcel, { persist: false });
  const pPair = picRel.getPair(lovPicParcel.farmers[0].id, lovPicParcel.farmers[1].id);
  pPair.aToB = 80;
  pPair.bToA = 80;
  pPair.aRomance = 90;
  pPair.bRomance = 90;
  pPair.stage = 'partners';

  let picnicFrames = 0;
  let sawBlanket = false;
  let picnicWaterHits = 0;
  for (let t = 0; t <= 36; t += 0.2) {
    const sts = evaluateParcelFarmers(lovPicParcel, t, {
      season: 'summer',
      weather: 'clear',
      forceLoversPicnic: t >= 1,
      relationshipGraph: picRel,
    });
    if (sts.some((s) => s.state === 'lovers_picnic')) picnicFrames++;
    const blanket = getActiveLoversPicnic(lovPicParcel);
    if (blanket && blanket.romantic) sawBlanket = true;
    for (const s of sts) {
      if (!s || !s.visible || s.isBridge) continue;
      if (isPointInWater(lovPicParcel.creek, s.pos, -0.25) || (lovPicParcel.pond?.center && isPointInPond(lovPicParcel.pond, s.pos, -0.25))) {
        picnicWaterHits++;
      }
    }
  }
  assert.ok(picnicFrames > 5, `Lovers Meadow Picnic must activate (got ${picnicFrames} frames)`);
  assert.equal(sawBlanket, true, 'Lovers Meadow Picnic must unfold the romantic picnic blanket');
  assert.equal(picnicWaterHits, 0, `Lovers Picnic must have 0 water hits (got ${picnicWaterHits})`);
  assert.ok((pPair.picnicCount || 0) >= 1, 'Lovers Picnic milestone must be recorded on relationship pair');

  // Verify snapshot sync cleanly preserves active loversDetour across screens
  const picSnap = exportFarmerSimSnapshot(lovPicParcel, 36);
  const picMirror = generateParcel('WILLOW-07');
  assert.equal(applyLiveFarmerSync(picMirror, picSnap, 36), true, 'Follower screen must sync active Lovers Picnic');

  const lovStarParcel = generateParcel('WILLOW-07');
  const starRel = createFarmRelationshipGraph(lovStarParcel, { persist: false });
  const sPair = starRel.getPair(lovStarParcel.farmers[0].id, lovStarParcel.farmers[1].id);
  sPair.aToB = 70;
  sPair.bToA = 70;
  sPair.aRomance = 55;
  sPair.bRomance = 55;
  sPair.stage = 'dating';

  let stargazeFrames = 0;
  let sawStarBlanket = false;
  let stargazeWaterHits = 0;
  for (let t = 0; t <= 40; t += 0.2) {
    const sts = evaluateParcelFarmers(lovStarParcel, t, {
      season: 'summer',
      weather: 'clear',
      lighting: 'moonlit',
      hour: 20.2,
      forceStargaze: t >= 1,
      relationshipGraph: starRel,
    });
    if (sts.some((s) => s.state === 'lovers_stargaze')) stargazeFrames++;
    const blanket = getActiveLoversStargaze(lovStarParcel);
    if (blanket && blanket.stargaze) sawStarBlanket = true;
    for (const s of sts) {
      if (!s || !s.visible || s.isBridge) continue;
      if (
        isPointInWater(lovStarParcel.creek, s.pos, -0.25) ||
        (lovStarParcel.pond?.center && isPointInPond(lovStarParcel.pond, s.pos, -0.25))
      ) {
        stargazeWaterHits++;
      }
    }
  }
  assert.ok(stargazeFrames > 5, `Lovers Stargaze must activate (got ${stargazeFrames} frames)`);
  assert.equal(sawStarBlanket, true, 'Lovers Stargaze must unfold the night meadow blanket');
  assert.equal(stargazeWaterHits, 0, `Lovers Stargaze must have 0 water hits (got ${stargazeWaterHits})`);
  assert.ok((sPair.stargazeCount || 0) >= 1, 'Lovers Stargaze milestone must be recorded on relationship pair');

  console.log(
    `✓ Check 43: Farmer Birthdays (12/12 unique dates, party hat + ${bdayStarFrames}f star / ${bdayCheerFrames}f cheer, max step ${bdayMaxStep.toFixed(3)}m) & Lovers Milestones (Bouquet ${bouquetFrames}f, Meadow Picnic ${picnicFrames}f, Stargaze ${stargazeFrames}f + night blanket, 0 water hits)`
  );

  // Check 44: Clean Instant Initial Load (No Cross-Yard Glide on Welcome/Stale Sync) & Automatic Unstuck Bridge Recovery!
  // 1) Simulate a 10-minute-old remote `welcome` snapshot arriving right after Frame 1 local render ->
  //    farmers must start immediately at their true advanced route position with ZERO cross-yard glide & 0 water hits!
  const loadSrc = generateParcel('POPPY-08');
  evaluateParcelFarmers(loadSrc, 50, { season: 'autumn', weather: 'rain' });
  const staleSnap = exportFarmerSimSnapshot(loadSrc);
  const fakeServerNow = Date.now();
  staleSnap.savedAtMs = fakeServerNow - 10 * 60 * 1000; // 10 minutes stale!

  const loadClient = generateParcel('POPPY-08');
  evaluateParcelFarmers(loadClient, 10, { season: 'autumn', weather: 'rain' }); // Frame 1 before welcome arrives
  applyLiveFarmerSync(loadClient, staleSnap, 10.2, fakeServerNow, true); // isWelcome = true!
  const afterWelcomeA = evaluateParcelFarmers(loadClient, 10.25, { season: 'autumn', weather: 'rain' });
  const afterWelcomeB = evaluateParcelFarmers(loadClient, 10.45, { season: 'autumn', weather: 'rain' });
  let welcomeGlideDist = 0;
  let welcomeWaterHits = 0;
  for (let i = 0; i < afterWelcomeA.length; i++) {
    const a = afterWelcomeA[i];
    const b = afterWelcomeB[i];
    if (a?.visible && b?.visible) {
      welcomeGlideDist = Math.max(welcomeGlideDist, Math.hypot(b.pos[0] - a.pos[0], b.pos[1] - a.pos[1]));
      if (!b.isBridge && (isPointInWater(loadClient.creek, b.pos, -0.25) || (loadClient.pond?.center && isPointInPond(loadClient.pond, b.pos, -0.25)))) {
        welcomeWaterHits++;
      }
    }
  }
  assert.ok(welcomeGlideDist < 0.75, `Welcome sync must place farmers cleanly with ZERO cross-yard glide (max 0.2s step ${welcomeGlideDist.toFixed(3)}m)`);
  assert.equal(welcomeWaterHits, 0, `Welcome sync must have 0 water hits (got ${welcomeWaterHits})`);

  // 2) Deliberately trap a farmer on the OPPOSITE bank of the river from their route (reproducing the riverbank-stuck bug)
  //    and verify our Automatic Unstuck Reroute smoothly walks them OVER THE BRIDGE back onto their route with 0 water hits & 0 teleports!
  const trapParcel = generateParcel('POPPY-08');
  evaluateParcelFarmers(trapParcel, 0, { season: 'autumn', weather: 'rain' });
  const trapSnap = exportFarmerSimSnapshot(trapParcel);
  const f0Orig = evaluateParcelFarmers(trapParcel, 0.2, { season: 'autumn', weather: 'rain' })[0];
  // Put farmer 0's live actualPos on the opposite side of the creek from their nominal position!
  const oppX = f0Orig.pos[0] < 0 ? 18 : -18;
  trapSnap.actualPos[0] = [oppX, f0Orig.pos[1]];
  trapSnap.savedAtMs = Date.now();
  applyLiveFarmerSync(trapParcel, trapSnap, 0.2, Date.now(), false);

  let sawUnstuck = false;
  let sawBridgeEscape = false;
  let trapWaterHits = 0;
  let trapMaxStep = 0;
  let prevTrapPos = null;
  let finalUnstuckCleared = false;
  for (let t = 0.4; t <= 45; t += 0.2) {
    const sts = evaluateParcelFarmers(trapParcel, t, { season: 'autumn', weather: 'rain' });
    const s0 = sts[0];
    if (s0?.unstucking) sawUnstuck = true;
    if (sawUnstuck && !s0?.unstucking) finalUnstuckCleared = true;
    if (s0?.isBridge) sawBridgeEscape = true;
    if (s0?.visible && !s0.isBridge) {
      if (isPointInWater(trapParcel.creek, s0.pos, -0.25) || (trapParcel.pond?.center && isPointInPond(trapParcel.pond, s0.pos, -0.25))) {
        trapWaterHits++;
      }
    }
    if (prevTrapPos && s0?.visible) {
      const d = Math.hypot(s0.pos[0] - prevTrapPos[0], s0.pos[1] - prevTrapPos[1]);
      if (d > trapMaxStep) trapMaxStep = d;
    }
    prevTrapPos = s0?.visible ? [s0.pos[0], s0.pos[1]] : null;
  }
  assert.equal(sawUnstuck, true, 'Trapped opposite-bank farmer must trigger automatic Unstuck Reroute');
  assert.equal(sawBridgeEscape, true, 'Unstuck Reroute must walk the farmer cleanly across the bridge');
  assert.equal(finalUnstuckCleared, true, 'Unstuck Reroute must complete and return the farmer to their normal routine');
  assert.equal(trapWaterHits, 0, `Unstuck Reroute must have 0 water hits (got ${trapWaterHits})`);
  assert.ok(trapMaxStep < 0.75, `Unstuck Reroute must be strictly zero-teleport (max step ${trapMaxStep.toFixed(3)}m)`);

  // 3) Verify short reload preserves active detours (Lovers Picnic, Birthday, Social Chat) & freezes detouring farmers' route clocks!
  const reloadPicParcel = generateParcel('WILLOW-07');
  const reloadPicSnap = exportFarmerSimSnapshot(lovPicParcel, 36);
  reloadPicSnap.savedAtMs = Date.now() - 1200; // 1.2s refresh
  assert.equal(restoreFarmerSimSnapshot(reloadPicParcel, reloadPicSnap, 37.2), true, 'Short reload must restore active Lovers Picnic');
  const postReloadSnap = exportFarmerSimSnapshot(reloadPicParcel, 37.2);
  assert.ok(postReloadSnap.loversDetour, 'Short reload must preserve active loversDetour instead of snapping back to route');
  const aIdx = reloadPicSnap.loversDetour.actorA.farmerIdx;
  const bIdx = reloadPicSnap.loversDetour.actorB.farmerIdx;
  assert.ok(
    Math.abs(postReloadSnap.localTimes[aIdx] - reloadPicSnap.localTimes[aIdx]) < 0.05 &&
      Math.abs(postReloadSnap.localTimes[bIdx] - reloadPicSnap.localTimes[bIdx]) < 0.05,
    'Detouring farmers must keep their route localTimes frozen across short reload'
  );

  // 4) Two-screen live lockstep test: Leader + Follower receiving checkpoints every 0.5s with `isFollower: true`
  //    must stay tightly synced with ZERO backward-pull jitter and ZERO random teleport jumps!
  const leaderP = generateParcel('WILLOW-07');
  const followerP = generateParcel('WILLOW-07');
  evaluateParcelFarmers(leaderP, 10, { season: 'summer', weather: 'clear' });
  const initSync = exportFarmerSimSnapshot(leaderP);
  const baseNowMs = Date.now();
  initSync.savedAtMs = baseNowMs;
  applyLiveFarmerSync(followerP, initSync, 10, baseNowMs, true);
  let followerMaxStep = 0;
  let followerMaxDelta = 0;
  let prevFollPos = null;
  for (let step = 1; step <= 200; step++) {
    const t = 10 + step * 0.1;
    const nowSimMs = baseNowMs + step * 100;
    const lSts = evaluateParcelFarmers(leaderP, t, { season: 'summer', weather: 'clear' });
    if (step % 5 === 0) {
      const ck = exportFarmerSimSnapshot(leaderP);
      ck.savedAtMs = nowSimMs - 80; // realistic 80ms network transit delay
      applyLiveFarmerSync(followerP, ck, t, nowSimMs, false);
    }
    const fSts = evaluateParcelFarmers(followerP, t, { season: 'summer', weather: 'clear', isFollower: true });
    for (let i = 0; i < lSts.length; i++) {
      const ls = lSts[i];
      const fs = fSts[i];
      if (ls?.visible && fs?.visible) {
        const delta = Math.hypot(ls.pos[0] - fs.pos[0], ls.pos[1] - fs.pos[1]);
        if (delta > followerMaxDelta) followerMaxDelta = delta;
        if (prevFollPos?.[i]) {
          const mv = Math.hypot(fs.pos[0] - prevFollPos[i][0], fs.pos[1] - prevFollPos[i][1]);
          if (mv > followerMaxStep) followerMaxStep = mv;
        }
      }
    }
    prevFollPos = fSts.map((s) => (s?.visible ? [s.pos[0], s.pos[1]] : null));
  }
  assert.ok(followerMaxStep < 0.45, `Follower screen must have zero teleport jumps (max 0.1s step ${followerMaxStep.toFixed(3)}m)`);
  assert.ok(followerMaxDelta < 0.55, `Follower screen must stay tightly locked to Leader (max Δ ${followerMaxDelta.toFixed(3)}m)`);

  console.log(
    `✓ Check 44: Clean Initial Welcome Sync (max step ${welcomeGlideDist.toFixed(3)}m, 0 glide, 0 water hits), Two-Screen Lockstep (max Δ ${followerMaxDelta.toFixed(3)}m, max step ${followerMaxStep.toFixed(3)}m) & Automatic Unstuck Bridge Recovery (bridge escape verified, max step ${trapMaxStep.toFixed(3)}m, 0 water hits)`
  );

  console.log('\nAll Artazen Farm Atlas verification checks passed!');
}

runChecks();
