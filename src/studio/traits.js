import { FARM_RECIPES } from '../catalog/recipes.js';
import { generateFarmAlmanac } from '../core/almanac.js';

const ARCHETYPE_LABELS = {
  'center-creek': 'Center Creek',
  'edge-creek': 'Edge Creek',
  'upstream-crossing': 'Upstream Crossing',
  'oxbow-bend': 'Oxbow Bend',
  'pond-meadow': 'Lily Pond',
  'winding-brook': 'Winding Brook',
};

const ROOF_LABELS = {
  slate: 'Slate',
  terracotta: 'Terracotta',
  moss: 'Moss',
};

const LANDMARK_LABELS = {
  well_stone: 'Wishing well',
  cart_wooden: 'Harvest cart',
  dock_creek: 'Creek bench',
  farmstand_timber: 'Farmstand',
};

const HERO_BUILDING_LABELS = {
  watermill_stone: 'Watermill',
  greenhouse_glass: 'Greenhouse',
  greenhouse_large: 'Conservatory',
  barn_timber: 'Gambrel barn',
};

const LIGHTING_LABELS = {
  day: 'Sunlit Day',
  golden: 'Golden Hour',
  moonlit: 'Moonlit Dusk',
};

const SEASON_LABELS = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

const WEATHER_LABELS = {
  clear: 'Clear',
  rain: 'Rain',
  blossoms: 'Petals',
  snow: 'Snow',
};

/**
 * Extracts deterministic collector traits and summary metrics from a parcel.
 * Pure read-only derivation — never mutates parcel state.
 */
export function extractParcelTraits(
  parcel,
  lighting = 'day',
  season = 'summer',
  weather = 'clear',
  activeEvent = null,
  phenology = null
) {
  const recipe = FARM_RECIPES[parcel.primaryFarmId] || FARM_RECIPES.orchard;
  const primaryArea = parcel.farmAreas.find((f) => f.role === 'primary' || f.farmId === parcel.primaryFarmId);
  const honeyArea = parcel.farmAreas.find((f) => f.farmId === 'honey');

  const counts = {
    apples: 0,
    vegBeds: 0,
    flowerBeds: 0,
    vineRows: 0,
    mushroomBeds: 0,
    pumpkinBeds: 0,
    cows: (parcel.fauna?.livestock || []).filter((a) => a.assetId === 'cow_dairy').length,
    hives: 0,
    oaks: 0,
    pines: 0,
    willows: 0,
    rocks: 0,
  };

  for (const obj of parcel.objects) {
    if (obj.assetId === 'tree_apple') counts.apples++;
    else if (obj.assetId === 'bed_vegetable') counts.vegBeds++;
    else if (obj.assetId === 'bed_flowers') counts.flowerBeds++;
    else if (obj.assetId === 'trellis_vine') counts.vineRows++;
    else if (obj.assetId === 'bed_mushroom') counts.mushroomBeds++;
    else if (obj.assetId === 'patch_pumpkin') counts.pumpkinBeds++;
    else if (obj.assetId === 'hive_cedar') counts.hives++;
    else if (obj.assetId === 'tree_oak' || obj.assetId === 'tree_pine') {
      const [x, y] = obj.position;
      if (
        x >= parcel.bounds.minX &&
        x <= parcel.bounds.maxX &&
        y >= parcel.bounds.minY &&
        y <= parcel.bounds.maxY
      ) {
        if (obj.assetId === 'tree_pine') counts.pines++;
        else counts.oaks++;
      }
    } else if (obj.assetId === 'tree_willow') counts.willows++;
    else if (obj.assetId === 'rock_mossy') counts.rocks++;
  }

  let primaryYield = '';
  let primaryShort = '';
  if (parcel.primaryFarmId === 'orchard') {
    primaryYield = `${counts.apples} apple trees`;
    primaryShort = `Orchard · ${counts.apples} trees`;
  } else if (parcel.primaryFarmId === 'vegetable') {
    primaryYield = `${counts.vegBeds} raised beds`;
    primaryShort = `Vegetables · ${counts.vegBeds} beds`;
  } else if (parcel.primaryFarmId === 'vineyard') {
    primaryYield = parcel.hasWineBarrels
      ? `${counts.vineRows} vine trellises + Oak Wine Barrels`
      : `${counts.vineRows} vine trellises`;
    primaryShort = parcel.hasWineBarrels
      ? `Winery · ${counts.vineRows} rows`
      : `Vineyard · ${counts.vineRows} rows`;
  } else if (parcel.primaryFarmId === 'mushroom') {
    primaryYield = `${counts.mushroomBeds} mushroom beds`;
    primaryShort = `Mushrooms · ${counts.mushroomBeds} beds`;
  } else if (parcel.primaryFarmId === 'dairy') {
    primaryYield = `${counts.cows} dairy cows`;
    primaryShort = `Dairy · ${counts.cows} cows`;
  } else if (parcel.primaryFarmId === 'pumpkin') {
    primaryYield = `${counts.pumpkinBeds} pumpkin & berry beds`;
    primaryShort = `Pumpkins · ${counts.pumpkinBeds} beds`;
  } else {
    primaryYield = `${counts.flowerBeds} bloom beds`;
    primaryShort = `Flowers · ${counts.flowerBeds} beds`;
  }

  const isTimberBridge = parcel.bridge?.assetId === 'bridge_timber';
  const bridgeKind = isTimberBridge ? 'cedar bridge' : 'stone arch';
  const bridgeSpan = parcel.bridge ? `${parcel.bridge.span.toFixed(1)}m ${bridgeKind}` : 'None';

  const roofName = ROOF_LABELS[parcel.style?.roofStyle] || 'Slate';
  const heroName = HERO_BUILDING_LABELS[parcel.style?.heroBuilding] || null;
  const archSummary = heroName
    ? `${heroName} · ${roofName}`
    : `${roofName} · ${isTimberBridge ? 'Cedar' : 'Stone'}`;

  const landmarkNames = (parcel.landmarks || [])
    .map((id) => LANDMARK_LABELS[id] || id)
    .filter(Boolean);
  const landmarkText = landmarkNames.length ? landmarkNames.join(' · ') : 'Open meadow';

  const watershedBase = ARCHETYPE_LABELS[parcel.archetype] || parcel.archetype;
  const watershedWithBank = parcel.mirrored ? `${watershedBase} (East)` : watershedBase;
  const watershedLabel =
    parcel.pond?.kind === 'meadow-pond'
      ? `${watershedWithBank} + Meadow Pond`
      : watershedWithBank;

  const woodlandLabel = `${counts.oaks} oaks · ${counts.pines} pines`;

  const almanac = generateFarmAlmanac(parcel);
  const climateLabel = almanac
    ? `${almanac.isRare ? '★ ' : ''}${almanac.climateName} · ${almanac.regionTag || almanac.latitudeLabel}`
    : 'Temperate Valley';

  const lightingLabel = LIGHTING_LABELS[lighting] || 'Sunlit Day';
  const seasonLabel = SEASON_LABELS[season] || 'Summer';
  const weatherLabel =
    weather === 'blossoms' && season === 'autumn'
      ? 'Falling Leaves'
      : WEATHER_LABELS[weather] || 'Clear';
  const tempSuffix =
    phenology && Number.isFinite(phenology.tempF) ? ` · ${phenology.tempF}°F` : '';
  const atmosphereLabel = activeEvent
    ? `★ ${activeEvent.shortName} · ${seasonLabel}${tempSuffix}`
    : weather === 'clear'
    ? `${seasonLabel} · ${lightingLabel}${tempSuffix}`
    : `${seasonLabel} · ${weatherLabel} · ${lightingLabel}${tempSuffix}`;

  const pets = parcel.fauna?.pets || [];
  const dogCount = pets.filter((p) => p.assetId === 'dog_farm').length;
  const catCount = pets.filter((p) => p.assetId === 'cat_farm').length;
  let companionsLabel = '1 Farm Dog';
  if (pets.length === 1) {
    companionsLabel = dogCount === 1 ? '1 Farm Dog' : '1 Barn Cat';
  } else if (pets.length === 2) {
    const mix =
      dogCount === 1 && catCount === 1
        ? 'Dog & Cat'
        : dogCount === 2
        ? '2 Farm Dogs'
        : '2 Barn Cats';
    companionsLabel = `★ ${mix} (Rare)`;
  } else if (pets.length >= 3) {
    companionsLabel = `★★ ${pets.length} Pets (Ultra-Rare)`;
  } else {
    companionsLabel = 'None';
  }

  const farmers = parcel.farmers || [];
  const fullNames = farmers.map((f) => f.name || f.assetId);
  const shortNames = farmers.map((f) => f.shortName || (f.name || 'Farmer').split(' ')[0]);
  let crewLabel = 'Unattended';
  if (farmers.length === 1) {
    crewLabel = fullNames[0];
  } else if (farmers.length === 2) {
    crewLabel = `${shortNames[0]} & ${shortNames[1]}`;
  } else if (farmers.length >= 3) {
    crewLabel = `${farmers.length} · ${shortNames.join(', ')}`;
  }

  return {
    seed: parcel.seed,
    title: parcel.title,
    version: parcel.generatorVersion || '1.2.0',
    dimensions: `${parcel.bounds.width}m × ${parcel.bounds.depth}m`,
    archetype: watershedLabel,
    primaryFarm: recipe.name,
    primaryYield,
    apiary: (() => {
      const n = counts.hives || honeyArea?.pattern?.count || 0;
      return n > 0 ? `${n} cedar hives` : 'no apiary';
    })(),
    bridge: bridgeSpan,
    architecture: archSummary,
    landmarks: landmarkText,
    woodland: woodlandLabel,
    climate: climateLabel,
    lighting: lightingLabel,
    season: seasonLabel,
    weather: weatherLabel,
    atmosphere: atmosphereLabel,
    companions: companionsLabel,
    crew: crewLabel,
    enclosure: parcel.primaryFarmId === 'orchard' ? 'Dry-stone wall' : 'Split-rail cedar',
    gateSide: primaryArea?.gateSide ? `${primaryArea.gateSide} gate` : '',
    counts,
    rows: [
      { label: 'Watershed', value: watershedLabel },
      { label: 'Primary Farm', value: primaryShort },
      { label: 'Architecture', value: archSummary },
      { label: 'Climate DNA', value: climateLabel },
      { label: 'Homestead Crew', value: crewLabel },
      { label: 'Companions', value: companionsLabel },
      { label: 'Woodland', value: woodlandLabel },
      { label: 'Atmosphere', value: atmosphereLabel },
    ],
  };
}
