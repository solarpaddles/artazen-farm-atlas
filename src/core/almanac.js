import { createRng } from './prng.js';

/**
 * Deterministic 365-Day Microclimate, Solar Astronomy & Farmer's Almanac Engine.
 *
 * Every seeded parcel deterministically derives its own Climate DNA:
 *  - Asymmetric season lengths emerging organically from a continuous circular temperature wave
 *  - Real spherical solar declination -> exact sunrise, sunset, golden-hour & daylight length per day
 *  - Coherent 2-5 day weather fronts via circular 1D fractal noise (no static coin-flip jitter)
 *  - Multi-day snowpack accumulation & spring thaw memory
 *  - Seasonal phenology windows (spring cherry blossom peak, autumn foliage turn, frost dates)
 *  - Annual collector milestones (First Blossom, Solstices, Harvest Peak, First Snowfall)
 */

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTH_STARTS = [];
{
  let acc = 0;
  for (let m = 0; m < 12; m++) {
    MONTH_STARTS.push(acc);
    acc += MONTH_LENGTHS[m];
  }
}

export const CLIMATE_PROFILES = {
  temperate_valley: {
    id: 'temperate_valley',
    name: 'Temperate Valley',
    shortName: 'Temperate',
    rare: false,
    latRange: [42, 49],
    meanTemp: 11.4,
    tempAmp: 12.6,
    winterThresh: 3.0,
    summerThresh: 17.6,
    moistureBias: 0.0,
    windBias: 0.0,
    blossomBoost: 0,
    autumnBoost: 0,
  },
  sunlit_coast: {
    id: 'sunlit_coast',
    name: 'Sunlit Coast',
    shortName: 'Sunlit Coast',
    rare: false,
    latRange: [31, 38],
    meanTemp: 15.6,
    tempAmp: 10.4,
    winterThresh: 6.4,
    summerThresh: 17.4,
    moistureBias: -0.14,
    windBias: 0.04,
    blossomBoost: 0.05,
    autumnBoost: -0.05,
  },
  alpine_highland: {
    id: 'alpine_highland',
    name: 'Alpine Highland',
    shortName: 'Alpine',
    rare: false,
    latRange: [52, 60],
    meanTemp: 5.8,
    tempAmp: 14.2,
    winterThresh: 2.8,
    summerThresh: 14.8,
    moistureBias: 0.07,
    windBias: 0.06,
    blossomBoost: -0.04,
    autumnBoost: 0.06,
  },
  misty_lowlands: {
    id: 'misty_lowlands',
    name: 'Misty Lowlands',
    shortName: 'Misty',
    rare: false,
    latRange: [46, 53],
    meanTemp: 10.6,
    tempAmp: 9.8,
    winterThresh: 3.4,
    summerThresh: 16.0,
    moistureBias: 0.22,
    windBias: 0.08,
    blossomBoost: 0.02,
    autumnBoost: 0.02,
  },
  blossom_hollow: {
    id: 'blossom_hollow',
    name: 'Blossom Hollow',
    shortName: 'Blossom Hollow',
    rare: true,
    latRange: [37, 44],
    meanTemp: 12.5,
    tempAmp: 10.8,
    winterThresh: 3.0,
    summerThresh: 18.8,
    moistureBias: 0.02,
    windBias: 0.14,
    blossomBoost: 0.34,
    autumnBoost: -0.05,
  },
  amber_vale: {
    id: 'amber_vale',
    name: 'Amber Vale',
    shortName: 'Amber Vale',
    rare: true,
    latRange: [44, 51],
    meanTemp: 10.2,
    tempAmp: 12.4,
    winterThresh: 1.8,
    summerThresh: 18.6,
    moistureBias: -0.06,
    windBias: 0.14,
    blossomBoost: -0.05,
    autumnBoost: 0.34,
  },
};

const FARM_CLIMATE_WEIGHTS = {
  orchard: [
    ['temperate_valley', 44],
    ['blossom_hollow', 18],
    ['amber_vale', 14],
    ['alpine_highland', 12],
    ['sunlit_coast', 12],
  ],
  vineyard: [
    ['sunlit_coast', 46],
    ['amber_vale', 20],
    ['temperate_valley', 22],
    ['blossom_hollow', 6],
    ['misty_lowlands', 6],
  ],
  mushroom: [
    ['misty_lowlands', 44],
    ['alpine_highland', 24],
    ['temperate_valley', 18],
    ['amber_vale', 10],
    ['blossom_hollow', 4],
  ],
  flower: [
    ['blossom_hollow', 24],
    ['sunlit_coast', 32],
    ['temperate_valley', 28],
    ['misty_lowlands', 12],
    ['amber_vale', 4],
  ],
  dairy: [
    ['alpine_highland', 34],
    ['temperate_valley', 34],
    ['misty_lowlands', 20],
    ['amber_vale', 8],
    ['blossom_hollow', 4],
  ],
  pumpkin: [
    ['amber_vale', 28],
    ['temperate_valley', 36],
    ['alpine_highland', 18],
    ['misty_lowlands', 12],
    ['sunlit_coast', 6],
  ],
  vegetable: [
    ['temperate_valley', 42],
    ['sunlit_coast', 22],
    ['misty_lowlands', 18],
    ['blossom_hollow', 10],
    ['amber_vale', 8],
  ],
};

// Showcase seeds get curated showcase climates so every iconic seed displays a distinct annual ribbon!
const SHOWCASE_CLIMATES = {
  'WILLOW-07': 'temperate_valley',
  'CLOVER-19': 'misty_lowlands',
  'POPPY-08': 'blossom_hollow',
  'VERDANT-64': 'sunlit_coast',
  'MAPLE-31': 'amber_vale',
  'MOREL-52': 'misty_lowlands',
  'DAISY-88': 'alpine_highland',
  'HARVEST-95': 'amber_vale',
  'LILY-44': 'blossom_hollow',
  'CEDAR-14': 'alpine_highland',
  'ROWAN-22': 'sunlit_coast',
};

// Curated global coordinates (hemisphere + UTC offset + calendar dayOffset) for showcase farms so the live Gallery
// naturally spans 11 distinct months, all 4 seasons, and day/golden/moonlit skies at any moment of the real year!
const SHOWCASE_GEO = {
  'WILLOW-07': { hemisphere: 'N', utcOffsetHours: -5, dayOffset: 170 },
  'CLOVER-19': { hemisphere: 'S', utcOffsetHours: 10, dayOffset: 245 },
  'POPPY-08': { hemisphere: 'S', utcOffsetHours: -4, dayOffset: 34 },
  'VERDANT-64': { hemisphere: 'S', utcOffsetHours: -3, dayOffset: 98 },
  'MAPLE-31': { hemisphere: 'N', utcOffsetHours: -8, dayOffset: 318 },
  'LILY-44': { hemisphere: 'S', utcOffsetHours: 2, dayOffset: 345 },
  'CEDAR-14': { hemisphere: 'N', utcOffsetHours: 1, dayOffset: 42 },
  'ROWAN-22': { hemisphere: 'N', utcOffsetHours: -6, dayOffset: 130 },
  'MOREL-52': { hemisphere: 'N', utcOffsetHours: 7, dayOffset: 205 },
  'DAISY-88': { hemisphere: 'N', utcOffsetHours: 9, dayOffset: 65 },
  'HARVEST-95': { hemisphere: 'N', utcOffsetHours: -1, dayOffset: 265 },
};

export const RARE_EVENTS = {
  // ---- CLASSIC COZY HOLIDAYS (Fixed Calendar Dates on Every Farm) ----
  new_years_dawn: {
    id: 'new_years_dawn',
    kind: 'holiday',
    name: "New Year's Dawn",
    shortName: "New Year's",
    recommendedHour: 17.5,
    accent: '#d99b1e',
    description: 'Golden sky-sparklers, festive confetti & a village bell-ringer ring in the new year.',
  },
  sweetheart_day: {
    id: 'sweetheart_day',
    kind: 'holiday',
    name: 'Sweetheart Rose Day',
    shortName: 'Rose Day',
    recommendedHour: 15.5,
    accent: '#d9486d',
    description: 'Rose petals drift over the cottage heart-wreath as rosy lovebirds flutter nearby.',
  },
  maypole_day: {
    id: 'maypole_day',
    kind: 'holiday',
    name: 'Maypole Ribbon Day',
    shortName: 'Maypole Day',
    recommendedHour: 14.0,
    accent: '#e06b98',
    description: 'A tall painted maypole with fluttering pastel ribbons & a lute bard celebrate May.',
  },
  halloween: {
    id: 'halloween',
    kind: 'holiday',
    name: "All Hallows' Eve",
    shortName: 'Halloween',
    recommendedHour: 18.25,
    accent: '#d95b1e',
    description: 'Glowing jack-o’-lanterns, shy bedsheet ghosts, twilight bats & a broomstick witch!',
  },
  harvest_supper: {
    id: 'harvest_supper',
    kind: 'holiday',
    name: 'Harvest Supper',
    shortName: 'Harvest Supper',
    recommendedHour: 16.5,
    accent: '#b85c24',
    description: 'A cozy doorstep cider feast & steaming lattice pies brought by the village baker.',
  },
  christmas: {
    id: 'christmas',
    kind: 'holiday',
    name: 'Yuletide',
    shortName: 'Yuletide',
    recommendedHour: 17.75,
    accent: '#c43131',
    description: 'Twinkling holiday pine tree, cottage wreath, snowman & a glowing sleigh across the sky!',
  },

  // ---- ORIGINAL ARTAZEN FOLK HOLIDAYS (Climate-Timed to Each Plot's Own Year) ----
  kite_day: {
    id: 'kite_day',
    kind: 'holiday',
    name: 'First Thaw Kite Day',
    shortName: 'Kite Day',
    recommendedHour: 14.5,
    accent: '#2c96b8',
    description: 'Colorful diamond paper kites with fluttering ribbon tails soar over the spring meadow.',
  },
  blossom_festival: {
    id: 'blossom_festival',
    kind: 'holiday',
    name: 'Blossom Lantern Festival',
    shortName: 'Blossom Fest',
    recommendedHour: 18.75,
    accent: '#e85d8a',
    description: 'Floating paper sky-lanterns & a wandering lute bard celebrate peak orchard bloom.',
  },
  midsummer_solstice: {
    id: 'midsummer_solstice',
    kind: 'holiday',
    name: 'Midsummer Firefly Gala',
    shortName: 'Midsummer',
    recommendedHour: 20.5,
    accent: '#d6981c',
    description: 'Golden firefly swarms, warm cottage fairy lights & snowy creek swans mark the solstice.',
  },
  rainbow_day: {
    id: 'rainbow_day',
    kind: 'holiday',
    name: 'Sun-Shower Rainbow Day',
    shortName: 'Rainbow Day',
    recommendedHour: 15.0,
    accent: '#4898c8',
    description: 'A luminous storybook rainbow arches across the creek after a warm summer sun-shower.',
  },
  harvest_moon: {
    id: 'harvest_moon',
    kind: 'holiday',
    name: 'Scarecrow & Cider Fair',
    shortName: 'Scarecrow Fair',
    recommendedHour: 17.25,
    accent: '#cc6428',
    description:
      'Patchwork scarecrows fill the meadow, a warm cider booth pours mugs that spark happy dances (in the Farm Square or right in the grass!), open-grass picnics & Farm Stand shopping around a crackling bonfire — and the Village Pie Baker hands warm slices to everyone!',
  },
  winter_starlight: {
    id: 'winter_starlight',
    kind: 'holiday',
    name: 'Winter Starlight Eve',
    shortName: 'Starlight Eve',
    recommendedHour: 19.5,
    accent: '#3b73b8',
    description: 'Shimmering Northern Aurora curtains, glowing cottage lights & doorstep snowman.',
  },

  // ---- PLOT-UNIQUE TRAVELING VISITORS (3-4 Signature Guests Rolled per Farm Seed!) ----
  traveling_merchant: {
    id: 'traveling_merchant',
    kind: 'guest',
    name: 'Traveling Peddler & Pony',
    shortName: 'Peddler & Pony',
    recommendedHour: 13.5,
    accent: '#2c8a66',
    description: 'A feathered-hat peddler and dappled pack pony stroll across the arched bridge.',
  },
  stargazer_visit: {
    id: 'stargazer_visit',
    kind: 'guest',
    name: 'Stargazer & Snowy Owl',
    shortName: 'Stargazer',
    recommendedHour: 21.25,
    accent: '#5950a8',
    description: 'A star-cloaked astronomer, gliding snowy owl & gentle meteor shower grace the night.',
  },
  village_postman: {
    id: 'village_postman',
    kind: 'guest',
    name: 'Village Postman',
    shortName: 'Postman',
    recommendedHour: 10.5,
    accent: '#2f6ea6',
    description: 'The uniformed village postman strides across the bridge with an overflowing mail satchel.',
  },
  meadow_painter: {
    id: 'meadow_painter',
    kind: 'guest',
    name: 'Plein-Air Meadow Painter',
    shortName: 'Painter',
    recommendedHour: 14.5,
    accent: '#b86c3a',
    description: 'A beret-wearing artist sets up a wooden tripod easel overlooking the sparkling creek.',
  },
  woodland_herbalist: {
    id: 'woodland_herbalist',
    kind: 'guest',
    name: 'Woodland Herbalist',
    shortName: 'Herbalist',
    recommendedHour: 11.0,
    accent: '#3d7d47',
    description: 'A moss-cloaked forager strolls the lane carrying a basket of toadstools & herbs.',
  },
  hot_air_balloon: {
    id: 'hot_air_balloon',
    kind: 'guest',
    name: 'Vintage Hot-Air Balloon',
    shortName: 'Air Balloon',
    recommendedHour: 15.5,
    accent: '#c94c4c',
    description: 'A striped patchwork hot-air balloon drifts serenely overhead with a gliding meadow shadow.',
  },

  // ---- PLOT-UNIQUE RARE WILDLIFE SIGHTINGS (2-3 Signature Creatures Rolled per Farm Seed!) ----
  white_stag: {
    id: 'white_stag',
    kind: 'wildlife',
    name: 'White Stag & Red Foxes',
    shortName: 'White Stag',
    recommendedHour: 14.0,
    accent: '#547fa6',
    description: 'A luminous woodland white stag with gilded antlers and playful red foxes visit the glade.',
  },
  monarch_migration: {
    id: 'monarch_migration',
    kind: 'wildlife',
    name: 'Monarch Migration',
    shortName: 'Monarchs',
    recommendedHour: 14.0,
    accent: '#e07a1e',
    description: 'A glittering river of vibrant orange Monarch butterflies sweeps across the sunlit farm.',
  },
  river_otters: {
    id: 'river_otters',
    kind: 'wildlife',
    name: 'Playful River Otters',
    shortName: 'River Otters',
    recommendedHour: 13.0,
    accent: '#337d8c',
    description: 'A trio of playful river otters swim, splash & pop up along the sparkling creek.',
  },
  wild_geese: {
    id: 'wild_geese',
    kind: 'wildlife',
    name: 'Migrating Wild Geese',
    shortName: 'Wild Geese',
    recommendedHour: 16.5,
    accent: '#6c7c8c',
    description: 'A classic V-formation flock of migrating wild geese glides across the golden sky.',
  },

  // ---- ANNUAL ODD CROP & MARKET EVENTS (Year-Seeded · Regenerated ONLY during Jan 1 12:00–12:59 AM!) ----
  golden_honey_bloom: {
    id: 'golden_honey_bloom',
    kind: 'crop',
    polarity: 'boon',
    name: 'Golden Honey Bloom',
    shortName: 'Honey Boom',
    icon: '🍯',
    recommendedHour: 13.5,
    accent: '#d99616',
    yieldMult: 1.45,
    priceMult: 1.2,
    honeyMult: 1.85,
    visualEffect: 'golden_pollen',
    description: 'Clover nectar surges across the meadow—beehives overflow with prized golden honey (+85% honey)!',
  },
  bumper_harvest: {
    id: 'bumper_harvest',
    kind: 'crop',
    polarity: 'boon',
    name: 'Miracle Bumper Harvest',
    shortName: 'Bumper Yield',
    icon: '✨',
    recommendedHour: 14.0,
    accent: '#2e9e52',
    yieldMult: 1.65,
    priceMult: 1.15,
    honeyMult: 1.2,
    visualEffect: 'miracle_sparkle',
    description: 'Sun-blessed soil yields oversized heirloom crops—farm stand crates brim with bounty (+65% yield)!',
  },
  prize_giant_crop: {
    id: 'prize_giant_crop',
    kind: 'crop',
    polarity: 'boon',
    name: 'County Fair Prize Crop',
    shortName: 'Prize Crop',
    icon: '🏆',
    recommendedHour: 14.5,
    accent: '#c9801e',
    yieldMult: 1.25,
    priceMult: 1.5,
    honeyMult: 1.25,
    visualEffect: 'miracle_sparkle',
    description: 'A blue-ribbon showcase harvest draws eager buyers to the farm stand (+50% market prices)!',
  },
  village_market_rush: {
    id: 'village_market_rush',
    kind: 'crop',
    polarity: 'boon',
    name: 'Village Market Rush',
    shortName: 'Market Rush',
    icon: '🪙',
    recommendedHour: 13.0,
    accent: '#b87a1c',
    yieldMult: 1.15,
    priceMult: 1.45,
    honeyMult: 1.35,
    visualEffect: 'golden_pollen',
    description: 'Festive travelers crowd the lane looking for fresh honey & farmstead goods (+45% stand prices)!',
  },
  crow_raid: {
    id: 'crow_raid',
    kind: 'crop',
    polarity: 'mishap',
    name: 'Cheeky Crow Raid',
    shortName: 'Crow Raid',
    icon: '🐦‍⬛',
    recommendedHour: 14.0,
    accent: '#545c6b',
    yieldMult: 0.65,
    priceMult: 1.1,
    honeyMult: 1.0,
    visualEffect: 'crows',
    description: 'A mischievous flock of crows swoops over the crop beds—harvest yield drops (−35% crops, honey safe)!',
  },
  late_frost_nip: {
    id: 'late_frost_nip',
    kind: 'crop',
    polarity: 'mishap',
    name: 'Sudden Frost Snap',
    shortName: 'Frost Snap',
    icon: '🧊',
    recommendedHour: 11.5,
    accent: '#4888b8',
    yieldMult: 0.62,
    priceMult: 1.18,
    honeyMult: 0.85,
    visualEffect: 'frost_mist',
    description: 'An unexpected cold snap dusts tender leaves with rime frost (−38% yield; scarce goods sell higher).',
  },
  heatwave_wilt: {
    id: 'heatwave_wilt',
    kind: 'crop',
    polarity: 'mishap',
    name: 'Scorching Heatwave',
    shortName: 'Heatwave',
    icon: '🌡',
    recommendedHour: 15.0,
    accent: '#cc5228',
    yieldMult: 0.72,
    priceMult: 1.08,
    honeyMult: 1.12,
    visualEffect: 'heat_shimmer',
    description: 'Dry baking afternoon heat wilts field crops (−28% yield), though warm beehives stay humming!',
  },
  soggy_blight: {
    id: 'soggy_blight',
    kind: 'crop',
    polarity: 'mishap',
    name: 'Soggy Meadow Blight',
    shortName: 'Soggy Blight',
    icon: '🌧',
    recommendedHour: 13.5,
    accent: '#4a7091',
    yieldMult: 0.68,
    priceMult: 0.92,
    honeyMult: 0.9,
    mushroomBonus: 1.45,
    visualEffect: 'soggy_mist',
    description: 'A damp spell softens field crops (−32% yield), though woodland mushroom plots actually thrive!',
  },
};

export const ODD_CROP_EVENT_IDS = [
  'golden_honey_bloom',
  'bumper_harvest',
  'prize_giant_crop',
  'village_market_rush',
  'crow_raid',
  'late_frost_nip',
  'heatwave_wilt',
  'soggy_blight',
];

export const ODD_CROP_EVENTS = Object.fromEntries(
  ODD_CROP_EVENT_IDS.map((id) => [id, RARE_EVENTS[id]])
);

/**
 * Returns true ONLY during the special 1-hour New Year's Midnight Randomization Window:
 * Jan 1 (dayOfYear === 1) between 12:00 AM and 12:59 AM (0 <= hour < 1).
 */
export function isNewYearsRolloverHour(dayOfYear, hour) {
  return Math.round(dayOfYear) === 1 && hour >= 0 && hour < 1;
}

export const GUEST_EVENT_IDS = [
  'traveling_merchant',
  'stargazer_visit',
  'village_postman',
  'meadow_painter',
  'woodland_herbalist',
  'hot_air_balloon',
];

export const WILDLIFE_EVENT_IDS = [
  'white_stag',
  'monarch_migration',
  'river_otters',
  'wild_geese',
];

// Curated signature visitor/wildlife rosters for showcase seeds so collectors see every rare guest!
const SHOWCASE_SIGNATURE_ROSTERS = {
  'WILLOW-07': {
    guests: ['traveling_merchant', 'meadow_painter', 'hot_air_balloon', 'stargazer_visit'],
    wildlife: ['white_stag', 'river_otters', 'monarch_migration'],
  },
  'CLOVER-19': {
    guests: ['village_postman', 'woodland_herbalist', 'traveling_merchant'],
    wildlife: ['river_otters', 'wild_geese'],
  },
  'POPPY-08': {
    guests: ['meadow_painter', 'hot_air_balloon', 'village_postman'],
    wildlife: ['monarch_migration', 'river_otters'],
  },
  'VERDANT-64': {
    guests: ['hot_air_balloon', 'traveling_merchant', 'meadow_painter'],
    wildlife: ['monarch_migration', 'wild_geese'],
  },
  'MOREL-52': {
    guests: ['woodland_herbalist', 'stargazer_visit', 'village_postman'],
    wildlife: ['white_stag', 'river_otters'],
  },
  'DAISY-88': {
    guests: ['stargazer_visit', 'village_postman', 'traveling_merchant'],
    wildlife: ['white_stag', 'wild_geese'],
  },
  'HARVEST-95': {
    guests: ['woodland_herbalist', 'hot_air_balloon', 'traveling_merchant'],
    wildlife: ['wild_geese', 'monarch_migration', 'white_stag'],
  },
};

const almanacCache = new WeakMap();

/**
 * Smooth periodic 1D circular value noise (wraps seamlessly Day 365 -> Day 1).
 * `harmonics` controls how many weather fronts / ridges span the full 365-day ring.
 */
function buildCircularNoise(rng, buckets) {
  const vals = new Float32Array(buckets);
  for (let i = 0; i < buckets; i++) {
    vals[i] = rng() * 2 - 1;
  }
  return (dayIdx) => {
    const u = ((dayIdx % 365) + 365) % 365;
    const pos = (u / 365) * buckets;
    const i0 = Math.floor(pos) % buckets;
    const i1 = (i0 + 1) % buckets;
    const t = pos - Math.floor(pos);
    // Quintic smoothstep for organic rolling pressure fronts
    const s = t * t * t * (t * (t * 6 - 15) + 10);
    return vals[i0] * (1 - s) + vals[i1] * s;
  };
}

function buildCircularFbm(rng) {
  // Multi-scale fronts: 24-day synoptic regime + 9-day pressure wave + 3.5-day passing front
  const n1 = buildCircularNoise(rng, 16);
  const n2 = buildCircularNoise(rng, 42);
  const n3 = buildCircularNoise(rng, 104);
  return (d) => n1(d) * 0.45 + n2(d) * 0.37 + n3(d) * 0.18;
}

/**
 * Exact spherical solar declination and day length for a given signed latitude (deg, negative = South)
 * and dayOfYear (1..365).
 */
export function computeSolarDay(latitudeDeg, dayOfYear) {
  const phi = (latitudeDeg * Math.PI) / 180;
  // Solar declination peaks at +23.44° around Jun 21 (Day 172) and -23.44° around Dec 21 (Day 355)
  const decl = ((23.44 * Math.PI) / 180) * Math.sin((2 * Math.PI * (dayOfYear - 81)) / 365);
  // Include -0.833° atmospheric refraction + solar disc radius for realistic civil sunrise/sunset
  const sinAlt = Math.sin((-0.833 * Math.PI) / 180);
  const cosH0 = (sinAlt - Math.sin(phi) * Math.sin(decl)) / (Math.cos(phi) * Math.cos(decl));
  const clamped = Math.max(-0.985, Math.min(0.985, cosH0));
  const halfDayRad = Math.acos(clamped);
  const daylightHours = (2 * halfDayRad * 12) / Math.PI;
  const solarNoon = 12.18; // cozy gentle midday offset
  const sunriseHour = Math.max(2.5, solarNoon - daylightHours * 0.5);
  const sunsetHour = Math.min(22.2, solarNoon + daylightHours * 0.5);

  // Higher absolute latitudes enjoy noticeably longer, softer golden-hour twilight bands!
  const latFactor = 0.85 + Math.max(0, (Math.abs(latitudeDeg) - 30) / 30) * 0.55;
  const goldenSpan = 1.05 * latFactor;

  return {
    daylightHours,
    sunriseHour,
    sunsetHour,
    dawnGoldenStart: Math.max(0.5, sunriseHour - 0.42 * latFactor),
    dawnGoldenEnd: sunriseHour + goldenSpan,
    duskGoldenStart: sunsetHour - goldenSpan,
    duskGoldenEnd: Math.min(23.75, sunsetHour + 0.48 * latFactor),
  };
}

/**
 * Resolves exact lighting mood ('day' | 'golden' | 'moonlit') and poetic time-of-day label
 * for a given Almanac day record and fractional hour [0..24).
 */
export function evaluateLightingAtHour(dayInfo, hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h < dayInfo.dawnGoldenStart) {
    return { lighting: 'moonlit', timeLabel: h < 3.5 ? 'Starlit Night' : 'Pre-Dawn' };
  }
  if (h < dayInfo.dawnGoldenEnd) {
    return { lighting: 'golden', timeLabel: h < dayInfo.sunriseHour ? 'First Light' : 'Golden Dawn' };
  }
  if (h < dayInfo.duskGoldenStart) {
    if (h < 10.8) return { lighting: 'day', timeLabel: 'Morning Sun' };
    if (h < 14.2) return { lighting: 'day', timeLabel: 'High Noon' };
    return { lighting: 'day', timeLabel: 'Afternoon' };
  }
  if (h < dayInfo.duskGoldenEnd) {
    return { lighting: 'golden', timeLabel: h < dayInfo.sunsetHour ? 'Golden Hour' : 'Sunset Glow' };
  }
  return { lighting: 'moonlit', timeLabel: h < 21.5 ? 'Moonlit Dusk' : 'Moonlit Night' };
}

export function dayOfYearToMonthDay(dayOfYear) {
  const clamped = Math.max(1, Math.min(365, Math.round(dayOfYear)));
  let rem = clamped - 1;
  for (let m = 0; m < 12; m++) {
    if (rem < MONTH_LENGTHS[m]) {
      return { monthIndex: m, monthName: MONTH_NAMES[m], day: rem + 1 };
    }
    rem -= MONTH_LENGTHS[m];
  }
  return { monthIndex: 11, monthName: 'Dec', day: 31 };
}

/**
 * Official canonical birthdays for all 12 Artazen farmers (12 distinct months,
 * never colliding with New Year's Day, July 4th, Halloween, or Christmas!).
 */
export const FARMER_BIRTHDAYS = {
  farmer_corro_creamer: 18,   // Jan 18
  farmer_milo_meadows: 45,    // Feb 14
  farmer_flora_green: 86,     // Mar 27
  farmer_clover_reed: 105,    // Apr 15
  farmer_sage_bell: 129,      // May 9
  farmer_june_berry: 159,     // Jun 8
  farmer_sunny_vale: 172,     // Jun 21
  farmer_bea_honeywell: 204,  // Jul 23
  farmer_poppy_lane: 235,     // Aug 23
  farmer_rowan_appleby: 266,  // Sep 23
  farmer_wren_fields: 291,    // Oct 18
  farmer_tess_maker: 318,     // Nov 14
};

export function getFarmerBirthday(farmerOrId) {
  const id = typeof farmerOrId === 'string' ? farmerOrId : farmerOrId?.id;
  if (!id) return null;
  let dayOfYear = FARMER_BIRTHDAYS[id];
  if (!dayOfYear) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
    dayOfYear = 10 + (Math.abs(h) % 340);
  }
  return {
    farmerId: id,
    dayOfYear,
    dateLabel: formatDayOfYear(dayOfYear),
  };
}

export function formatDayOfYear(dayOfYear) {
  const { monthName, day } = dayOfYearToMonthDay(dayOfYear);
  return `${monthName} ${day}`;
}

export function formatHour12(hour) {
  const wrapped = ((hour % 24) + 24) % 24;
  const totalMin = Math.round(wrapped * 60) % (24 * 60);
  const h24 = Math.floor(totalMin / 60);
  const min = totalMin % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(min).padStart(2, '0')} ${suffix}`;
}

export function formatDurationHM(hours) {
  const totalMin = Math.round(hours * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export const FARM_MINUTES_PER_HOUR = 6; // 6 real-world minutes = 1 farm hour
export const FARM_TIME_SCALE = 60 / FARM_MINUTES_PER_HOUR; // 10× real-time (1 farm day = 2.4 real hours, 1 year = 36.5 real days)
const FARM_EPOCH_MS = Date.UTC(2026, 0, 1, 0, 0, 0);
export const SHOWCASE_FOUNDED_REAL_MS = Date.UTC(2026, 11, 7, 15, 0, 0); // Shared canonical founding timestamp for all 12 curated showcase farms (Dec 7, 2026)
const FARM_BIRTH_STORAGE_KEY = 'artazen_farm_births_v3';
const memoryBirthStore = new Map();

const SHOWCASE_FARM_SEED_SET = new Set([
  'WILLOW-07',
  'CLOVER-19',
  'POPPY-08',
  'VERDANT-64',
  'MAPLE-31',
  'LILY-44',
  'CEDAR-14',
  'ROWAN-22',
  'MOREL-52',
  'DAISY-88',
  'HARVEST-95',
  'FERN-12',
]);

export function isShowcaseFarmSeed(seed) {
  return Boolean(seed && SHOWCASE_FARM_SEED_SET.has(seed));
}

export function formatRealBirthTimestamp(ms) {
  if (!Number.isFinite(ms)) return 'Dec 7, 2026';
  try {
    const d = new Date(ms);
    const datePart = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timePart = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return `${datePart} · ${timePart}`;
  } catch {
    return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  }
}

function safeBirthStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // ignore restricted storage environments
  }
  return null;
}

/**
 * Computes a farm's deterministic founding bankroll ($65–$220) at birth.
 * Varies organically by seed, crew size, and homestead hero building so smaller cottages
 * begin leaner (~$70–$125) while larger barn/watermill/greenhouse estates begin fuller (~$130–$220).
 */
export function computeFarmStartingFunds(parcel) {
  const seed = parcel?.seed || 'ATLAS-01';
  const rng = createRng(`${seed}:founding-funds:v2`);
  const crewCount = Math.max(1, (parcel?.farmers || []).length || 1);
  const hero = parcel?.style?.heroBuilding || 'cottage_timber';
  const heroBonus =
    hero === 'barn_timber'
      ? 24
      : hero === 'watermill_stone'
      ? 20
      : hero === 'greenhouse_large'
      ? 18
      : hero === 'greenhouse_glass'
      ? 12
      : 0;
  const crewBonus = Math.min(3, crewCount - 1) * 14;
  const raw = 65 + rng() * 98 + crewBonus + heroBonus;
  const clamped = Math.max(65, Math.min(220, raw));
  return Math.round(clamped / 5) * 5;
}

export function getStoredFarmBirth(seed) {
  if (!seed) return null;
  const ls = safeBirthStorage();
  if (ls) {
    try {
      const raw = JSON.parse(ls.getItem(FARM_BIRTH_STORAGE_KEY) || '{}');
      const rec = raw[seed];
      if (rec && Number.isFinite(rec.bornAtRealMs) && Number.isFinite(rec.startDayOfYear)) {
        return rec;
      }
    } catch {
      // fall through
    }
  }
  return memoryBirthStore.get(seed) || null;
}

export function saveFarmBirth(record) {
  if (!record || !record.seed) return record;
  memoryBirthStore.set(record.seed, { ...record });
  const ls = safeBirthStorage();
  if (ls) {
    try {
      const raw = JSON.parse(ls.getItem(FARM_BIRTH_STORAGE_KEY) || '{}');
      raw[record.seed] = record;
      ls.setItem(FARM_BIRTH_STORAGE_KEY, JSON.stringify(raw));
    } catch {
      // ignore quota errors
    }
  }
  return record;
}

export function resetFarmBirth(seed) {
  if (!seed) return;
  memoryBirthStore.delete(seed);
  const ls = safeBirthStorage();
  if (ls) {
    try {
      const raw = JSON.parse(ls.getItem(FARM_BIRTH_STORAGE_KEY) || '{}');
      delete raw[seed];
      ls.setItem(FARM_BIRTH_STORAGE_KEY, JSON.stringify(raw));
    } catch {
      // ignore
    }
  }
}

export function formatFarmAgeLabel(ageFarmHours = 0) {
  const h = Math.max(0, Number(ageFarmHours) || 0);
  const days = Math.floor(h / 24);
  const remH = Math.floor(h % 24);
  if (days <= 0) {
    return remH <= 0 ? 'Day 1 · Newly Founded' : `Day 1 · ${remH}h old`;
  }
  if (days >= 365) {
    const yrs = Math.floor(days / 365);
    const remD = days % 365;
    return `Year ${yrs + 1} · Day ${remD + 1}`;
  }
  return remH > 0 ? `Day ${days + 1} (${days}d ${remH}h)` : `Day ${days + 1}`;
}

/**
 * Loads or creates a farm's permanent birth record.
 * When a farm is first founded, it gets a world-spread starting date, local time of day,
 * and varied starting bankroll ($65–$220). From `bornAtRealMs` onward, the farm lives
 * continuously forward at `FARM_TIME_SCALE` (6 real min = 1 farm hr) even while off-screen.
 */
export function getOrCreateFarmBirth(parcel, almanac = null, nowMs = Date.now(), options = {}) {
  const seed = parcel?.seed || almanac?.seed || 'ATLAS-01';
  const { forceNew = false, ignoreStorage = false, useProvidedNow = false } = options;
  if (!forceNew && !ignoreStorage) {
    const existing = getStoredFarmBirth(seed);
    if (existing) {
      if (!existing.foundedRealLabel) {
        existing.foundedRealLabel = formatRealBirthTimestamp(existing.bornAtRealMs);
      }
      return existing;
    }
  }

  const isShowcase = isShowcaseFarmSeed(seed);
  // All 11 curated showcase farms share one canonical founding birthdate/time;
  // every newly generated farm records the exact real-world moment it was created!
  const effectiveBornMs = Number.isFinite(options.bornAtRealMs)
    ? Math.round(options.bornAtRealMs)
    : isShowcase && !useProvidedNow
    ? SHOWCASE_FOUNDED_REAL_MS
    : Math.round(nowMs);

  const alm = almanac || (parcel ? generateFarmAlmanac(parcel) : null);
  // Seed the world-spread starting date/time from the farm's founding moment
  const birthAnchor = getFarmNowMoment(alm, new Date(effectiveBornMs), null);
  const record = {
    seed,
    isShowcase,
    bornAtRealMs: effectiveBornMs,
    foundedRealLabel: formatRealBirthTimestamp(effectiveBornMs),
    startYear: new Date(effectiveBornMs).getUTCFullYear() || 2026,
    startDayOfYear: birthAnchor.dayOfYear,
    startHour: birthAnchor.hour,
    utcOffsetHours: birthAnchor.utcOffsetHours,
    dayOffset: birthAnchor.dayOffset,
    startingFunds: computeFarmStartingFunds(parcel || { seed }),
    layoutVersion: 2,
  };
  if (!ignoreStorage) saveFarmBirth(record);
  return record;
}

export function getTodayDayAndHour(now = new Date()) {
  const m = getFarmNowMoment(null, now);
  return { dayOfYear: m.dayOfYear, hour: m.hour, year: m.year };
}

export function formatUtcOffset(offsetHours = 0) {
  const rounded = Math.round(offsetHours);
  if (rounded === 0) return 'UTC+0';
  return rounded > 0 ? `UTC+${rounded}` : `UTC−${Math.abs(rounded)}`;
}

/**
 * Resolves the live farm-world date & local solar hour for a specific farm.
 * Farm time flows at 6 real-world minutes per farm hour (10× speed: 1 farm day = 2.4h,
 * 1 biweekly payday = ~33.6h, 1 full 365-day year = 36.5 real days).
 *
 * When a persisted `birth` record is supplied, time advances continuously from the farm's
 * founding moment (`bornAtRealMs`) even when off-screen or after closing the browser.
 */
export function getFarmNowMoment(almanac, now = new Date(), birth = null) {
  const offset = almanac && Number.isFinite(almanac.utcOffsetHours) ? almanac.utcOffsetHours : (birth?.utcOffsetHours ?? 0);
  const dayOffset = almanac && Number.isFinite(almanac.dayOffset) ? almanac.dayOffset : (birth?.dayOffset ?? 0);

  if (birth && Number.isFinite(birth.bornAtRealMs) && Number.isFinite(birth.startDayOfYear)) {
    const elapsedRealMs = Math.max(0, now.getTime() - birth.bornAtRealMs);
    const elapsedFarmMs = elapsedRealMs * FARM_TIME_SCALE;
    const startYear = Number.isFinite(birth.startYear) ? birth.startYear : 2026;
    const startDayIdx = Math.max(0, Math.min(364, Math.round(birth.startDayOfYear) - 1));
    const startHour = Number.isFinite(birth.startHour) ? birth.startHour : 9.0;
    const baseFarmMs = ((startYear - 2026) * 365 + startDayIdx) * 86400000 + startHour * 3600000;
    const farmMs = baseFarmMs + elapsedFarmMs;
    const totalFarmDays = Math.floor(farmMs / 86400000);
    const year = 2026 + Math.floor(totalFarmDays / 365);
    const dayOfYear = ((((totalFarmDays % 365) + 365) % 365) + 1);
    const msInDay = ((farmMs % 86400000) + 86400000) % 86400000;
    const rawHour = msInDay / 3600000;
    const hour = Math.max(0, Math.min(23 + 55 / 60, Math.floor(rawHour * 12) / 12));
    const ageFarmHours = elapsedFarmMs / 3600000;
    const ageFarmDays = ageFarmHours / 24;
    return {
      year,
      dayOfYear,
      dayOffset,
      hour,
      exactHour: rawHour,
      utcOffsetHours: offset,
      timezoneLabel: formatUtcOffset(offset),
      timeScale: FARM_TIME_SCALE,
      realMinutesPerFarmHour: FARM_MINUTES_PER_HOUR,
      bornAtRealMs: birth.bornAtRealMs,
      startYear,
      startDayOfYear: birth.startDayOfYear,
      startHour,
      startingFunds: birth.startingFunds ?? 100,
      ageFarmHours,
      ageFarmDays,
      ageLabel: formatFarmAgeLabel(ageFarmHours),
      birthLabel: `Born ${formatDayOfYear(birth.startDayOfYear)}, ${startYear} · ${formatHour12(startHour)}`,
      foundedRealLabel: birth.foundedRealLabel || formatRealBirthTimestamp(birth.bornAtRealMs),
      isShowcase: Boolean(birth.isShowcase),
    };
  }

  const elapsedRealMs = now.getTime() - FARM_EPOCH_MS;
  const farmMs = elapsedRealMs * FARM_TIME_SCALE + offset * 3600000 + dayOffset * 86400000;
  const totalFarmDays = Math.floor(farmMs / 86400000);
  const year = 2026 + Math.floor(totalFarmDays / 365);
  const dayOfYear = ((((totalFarmDays % 365) + 365) % 365) + 1);
  const msInDay = ((farmMs % 86400000) + 86400000) % 86400000;
  const rawHour = msInDay / 3600000;
  // Quantize gently to 5-minute farm increments (ticks smoothly every 30 real-world seconds!)
  const hour = Math.max(0, Math.min(23 + 55 / 60, Math.floor(rawHour * 12) / 12));
  return {
    year,
    dayOfYear,
    dayOffset,
    hour,
    exactHour: rawHour,
    utcOffsetHours: offset,
    timezoneLabel: formatUtcOffset(offset),
    timeScale: FARM_TIME_SCALE,
    realMinutesPerFarmHour: FARM_MINUTES_PER_HOUR,
  };
}

/**
 * Evaluates realistic hourly temperature along a smooth diurnal curve around dayInfo.tempC.
 * Coldest near dawn (~sunrise - 0.5h), warmest in mid-afternoon (~15:00), damped on wet/overcast hours.
 */
export function evaluateTemperatureAtHour(dayInfo, hour = 13.5) {
  if (!dayInfo) return { tempC: 16, tempF: 61, feelLabel: 'Mild' };
  const h = ((hour % 24) + 24) % 24;
  const hWeather = evaluateWeatherAtHour(dayInfo, h);
  const isWet = hWeather === 'rain' || hWeather === 'snow';
  // Diurnal swing: ~4.0°C amplitude on clear days, ~2.1°C on overcast/precipitating days
  const swing = isWet ? 2.1 : 4.0;
  // Peak at 15:00, trough at 03:00 (shifted slightly by sunrise for seasonal feel)
  const peakH = 15.0;
  const phase = ((h - peakH) / 24) * Math.PI * 2;
  let tempC = dayInfo.tempC + Math.cos(phase) * swing;
  // Keep snowy winter hours comfortably at/below freezing-ish (<= 1°C) for physical coherence
  if (hWeather === 'snow') tempC = Math.min(tempC, 0.8);
  const roundedC = Math.round(tempC * 10) / 10;
  const tempF = Math.round((roundedC * 9) / 5 + 32);

  let feelLabel = 'Mild';
  if (roundedC <= -3) feelLabel = 'Bitter Cold';
  else if (roundedC <= 0.5) feelLabel = 'Freezing';
  else if (roundedC <= 6) feelLabel = 'Crisp';
  else if (roundedC <= 12) feelLabel = 'Cool';
  else if (roundedC <= 18) feelLabel = 'Mild';
  else if (roundedC <= 24) feelLabel = 'Warm';
  else feelLabel = 'Balmy';

  return { tempC: roundedC, tempF, feelLabel };
}

function pickWeightedClimate(rng, primaryFarmId) {
  const table = FARM_CLIMATE_WEIGHTS[primaryFarmId] || FARM_CLIMATE_WEIGHTS.orchard;
  const total = table.reduce((acc, [, w]) => acc + w, 0);
  let r = rng() * total;
  for (const [id, w] of table) {
    r -= w;
    if (r <= 0) return id;
  }
  return table[0][0];
}

export const ALLOWED_WEATHERS_BY_SEASON = {
  spring: ['clear', 'rain', 'storm', 'blossoms'],
  summer: ['clear', 'rain', 'storm'],
  autumn: ['clear', 'rain', 'storm', 'blossoms'],
  winter: ['clear', 'snow', 'blizzard'],
};

export function isWeatherAllowedInSeason(season, weather) {
  const allowed = ALLOWED_WEATHERS_BY_SEASON[season] || ALLOWED_WEATHERS_BY_SEASON.summer;
  return allowed.includes(weather);
}

export function sanitizeWeatherForSeason(season, weather) {
  if (isWeatherAllowedInSeason(season, weather)) return weather;
  if (season === 'winter' && weather === 'rain') return 'snow';
  if (season === 'winter' && weather === 'storm') return 'blizzard';
  if (season !== 'winter' && weather === 'snow') return 'clear';
  if (season !== 'winter' && weather === 'blizzard') return 'storm';
  return 'clear';
}

export function evaluateWeatherAtHour(dayInfo, hour) {
  if (!dayInfo) return 'clear';
  const hIdx = Math.max(0, Math.min(23, Math.floor(((hour % 24) + 24) % 24)));
  const raw =
    dayInfo.hourlyWeather && dayInfo.hourlyWeather.length === 24
      ? dayInfo.hourlyWeather[hIdx]
      : dayInfo.weather || 'clear';
  return sanitizeWeatherForSeason(dayInfo.season, raw);
}

/**
 * Generates (and caches) a deterministic 365-day Farmer's Almanac for any parcel & calendar year.
 * Random annual events (Odd Crop Events + yearly visitor/wildlife timings) are locked for the
 * calendar year and regenerate ONLY for a new year or during the Jan 1 12:00–12:59 AM rollover hour!
 */
export function generateFarmAlmanac(parcel, options = {}) {
  if (!parcel) return null;
  const year = Number.isFinite(options.year) ? Math.round(options.year) : new Date().getUTCFullYear();
  const rerollNonce = Math.max(0, Math.round(options.rerollNonce || 0));
  const cacheKey = `${year}:${rerollNonce}`;
  let parcelMap = almanacCache.get(parcel);
  if (!parcelMap) {
    parcelMap = new Map();
    almanacCache.set(parcel, parcelMap);
  }
  const cached = parcelMap.get(cacheKey);
  if (cached) return cached;

  const rng = createRng(`${parcel.seed}:ALMANAC-V1`);
  const yearRng = createRng(`${parcel.seed}:ALMANAC-YEAR-${year}:ROLL-${rerollNonce}`);
  const weatherYearRng = createRng(`${parcel.seed}:ALMANAC-WEATHER-YEAR-${year}:ROLL-${rerollNonce}`);
  const climateId = SHOWCASE_CLIMATES[parcel.seed] || pickWeightedClimate(rng, parcel.primaryFarmId);
  const profile = CLIMATE_PROFILES[climateId] || CLIMATE_PROFILES.temperate_valley;

  const absLatitude = Number(rng.range(profile.latRange[0], profile.latRange[1]).toFixed(1));
  const geoRng = createRng(`${parcel.seed}:GEO-V1`);
  const curatedGeo = SHOWCASE_GEO[parcel.seed];
  const hemisphere = curatedGeo ? curatedGeo.hemisphere : geoRng() < 0.5 ? 'N' : 'S';
  const utcOffsetHours = curatedGeo ? curatedGeo.utcOffsetHours : geoRng.int(-11, 12);
  const dayOffset = curatedGeo ? curatedGeo.dayOffset : geoRng.int(0, 364);
  const isSouth = hemisphere === 'S';
  const signedLatitude = isSouth ? -absLatitude : absLatitude;

  const thermalLagDays = Math.round(rng.range(24, 34));
  // Subtle seeded personality shifts so even two Temperate Valleys have slightly distinct season lengths!
  const meanTemp = profile.meanTemp + rng.range(-0.9, 0.9);
  const tempAmp = profile.tempAmp + rng.range(-0.8, 0.8);
  const skewHarmonic = rng.range(-0.85, 0.85) + (profile.autumnBoost - profile.blossomBoost) * 1.4;
  const harmonicPhase = rng.range(0, Math.PI * 2);

  // Year-seeded weather & daily temperature swings so each calendar year brings fresh skies,
  // storms, snowfall, and subtle annual temperature shifts — while the farm's permanent climate
  // profile, seasons, holidays, and farmer birthdays stay locked!
  const yearTempAnomaly = weatherYearRng.range(-0.65, 0.65);
  const moistureNoise = buildCircularFbm(weatherYearRng);
  const windNoise = buildCircularFbm(weatherYearRng);
  const tempMicroNoise = buildCircularFbm(weatherYearRng);

  // Peak warmth occurs ~28-32 days after local Summer Solstice (Jun 21 North -> ~Jul 21; Dec 21 South -> ~Jan 20)
  const localSummerSolsticeDay = isSouth ? 355 : 172;
  const peakWarmDay = ((localSummerSolsticeDay + thermalLagDays - 1) % 365) + 1;
  const coldestDay = ((peakWarmDay + 182 - 1) % 365) + 1;

  // Step 1: Smooth annual temperature wave & organic season classification
  const rawDays = new Array(365);
  for (let i = 0; i < 365; i++) {
    const dayOfYear = i + 1;
    const angle = (2 * Math.PI * (dayOfYear - peakWarmDay)) / 365;
    // Macro seasonal wave (smooth, zero jitter) drives clean contiguous season boundaries
    const macroTemp =
      meanTemp +
      tempAmp * Math.cos(angle) +
      skewHarmonic * Math.sin(angle) +
      0.55 * Math.cos(angle * 2 + harmonicPhase);

    // Subtle daily synoptic weather swing (+/- 2.2°C) + subtle annual climate anomaly (year-seeded!)
    const tempC = macroTemp + yearTempAnomaly + tempMicroNoise(i) * 2.2;

    // Rate of seasonal warming (> 0 means heading toward summer, < 0 means cooling toward winter)
    const warmingSlope = -Math.sin(angle);

    // Climate-tuned asymmetric thermal thresholds (Blossom Hollow holds Spring longer; Amber Vale holds Autumn longer!)
    const springStartT = profile.winterThresh;
    const summerStartT = profile.summerThresh + profile.blossomBoost * 5.2;
    const autumnStartT = profile.summerThresh + profile.autumnBoost * 2.4;
    const winterStartT = profile.winterThresh - profile.autumnBoost * 1.8;

    let season;
    if (warmingSlope >= 0) {
      if (macroTemp < springStartT) season = 'winter';
      else if (macroTemp < summerStartT) season = 'spring';
      else season = 'summer';
    } else {
      if (macroTemp >= autumnStartT) season = 'summer';
      else if (macroTemp >= winterStartT) season = 'autumn';
      else season = 'winter';
    }

    const solar = computeSolarDay(signedLatitude, dayOfYear);
    const moisture = moistureNoise(i) + profile.moistureBias;
    const wind = windNoise(i) + profile.windBias;

    rawDays[i] = {
      index: i,
      dayOfYear,
      dateLabel: formatDayOfYear(dayOfYear),
      ...dayOfYearToMonthDay(dayOfYear),
      season,
      macroTemp,
      tempC: Number(tempC.toFixed(1)),
      warmingSlope,
      moisture,
      wind,
      ...solar,
      weather: 'clear',
      snowCover: 0,
      blossomActive: false,
      phaseLabel: '',
      milestone: null,
      event: null,
      birthdays: [],
    };
  }

  // Step 2: Determine season stretches & phenology progress (0..1 within each season)
  const seasonIndices = { spring: [], summer: [], autumn: [], winter: [] };
  for (let i = 0; i < 365; i++) {
    seasonIndices[rawDays[i].season].push(i);
  }

  // Order any season that wraps across the Dec 31 -> Jan 1 seam contiguously (Winter in N, Summer in S!)
  const sortContiguousSeason = (arr) => {
    if (!arr.length) return [];
    const hasEarlyJan = arr.some((idx) => idx < 35);
    const hasLateDec = arr.some((idx) => idx > 330);
    if (!hasEarlyJan || !hasLateDec) return [...arr];
    return [...arr].sort((a, b) => {
      const wa = a >= 182 ? a - 365 : a;
      const wb = b >= 182 ? b - 365 : b;
      return wa - wb;
    });
  };
  const orderedBySeason = {
    spring: sortContiguousSeason(seasonIndices.spring),
    summer: sortContiguousSeason(seasonIndices.summer),
    autumn: sortContiguousSeason(seasonIndices.autumn),
    winter: sortContiguousSeason(seasonIndices.winter),
  };

  for (const sName of ['spring', 'summer', 'autumn', 'winter']) {
    const arr = orderedBySeason[sName];
    const len = Math.max(1, arr.length);
    arr.forEach((dayIdx, pos) => {
      const p = len > 1 ? pos / (len - 1) : 0.5;
      const d = rawDays[dayIdx];
      d.seasonProgress = p;

      if (sName === 'spring') {
        // Cherry blossoms open across the lush heart of Spring (wider on Blossom Hollow!)
        const bStart = Math.max(0.08, 0.20 - profile.blossomBoost * 0.35);
        const bEnd = Math.min(0.95, 0.78 + profile.blossomBoost * 0.38);
        d.blossomActive = p >= bStart && p <= bEnd;
        if (p < bStart) d.phaseLabel = 'Early Thaw';
        else if (d.blossomActive) d.phaseLabel = p > 0.36 && p < 0.64 ? 'Peak Blossom' : 'Orchard Bloom';
        else d.phaseLabel = 'Late Spring';
      } else if (sName === 'summer') {
        d.blossomActive = false;
        if (p < 0.28) d.phaseLabel = 'Early Summer';
        else if (p < 0.74) d.phaseLabel = 'High Summer';
        else d.phaseLabel = 'Late Summer';
      } else if (sName === 'autumn') {
        d.blossomActive = false;
        if (p < 0.28) d.phaseLabel = 'Early Autumn';
        else if (p < 0.74) d.phaseLabel = 'Peak Foliage';
        else d.phaseLabel = 'Late Frost';
      } else {
        d.blossomActive = false;
        if (p < 0.25) d.phaseLabel = 'Early Winter';
        else if (p < 0.75) d.phaseLabel = 'Deep Winter';
        else d.phaseLabel = 'Late Winter';
      }
    });
  }

  // Step 3: Coherent 24-Hour Intraday Weather Fronts (strictly season-valid & year-seeded!) + Circular Snowpack Memory
  // Extra finer intraday harmonic so showers, petal gusts & snow squalls roll in & clear naturally across a day!
  const intradayMoistureNoise = buildCircularNoise(weatherYearRng, 220);
  const intradayWindNoise = buildCircularNoise(weatherYearRng, 200);

  const classifyHourWeather = (d, hourIdx) => {
    const dayFloat = d.index + (hourIdx + 0.5) / 24;
    // Diurnal afternoon convective shower bump (peaks ~2–5 PM) vs winter evening chill squall bump
    const afternoonCurve = Math.exp(-Math.pow((hourIdx - 14.8) / 4.3, 2));
    const eveningChill = d.season === 'winter' ? Math.exp(-Math.pow((hourIdx - 19.5) / 5.5, 2)) : 0;

    const m =
      moistureNoise(dayFloat) +
      profile.moistureBias +
      intradayMoistureNoise(dayFloat) * 0.24 +
      (d.season === 'winter' ? eveningChill * 0.11 : afternoonCurve * 0.13);

    const w =
      windNoise(dayFloat) +
      profile.windBias +
      intradayWindNoise(dayFloat) * 0.22 +
      afternoonCurve * 0.15;

    const wetThresh =
      d.season === 'winter'
        ? 0.26
        : d.season === 'spring'
        ? 0.27
        : d.season === 'autumn'
        ? 0.29
        : 0.36;

    // Strict Seasonal Weather Rules:
    //  - Winter: Snow, rare Blizzard (intense snow+wind squall), or Clear ONLY (never rain, never blossoms!)
    //  - Spring: Rain, rare Storm (intense thunderstorm front), Petals, or Clear (never snow!)
    //  - Summer: Rain, rare Storm, or Clear ONLY (never snow, never petals!)
    //  - Autumn: Rain, rare Storm, Falling Leaves, or Clear (never snow!)
    // Evaluate extreme storm rarity relative to each climate's baseline moisture/wind bias so storms
    // stay genuinely RARE (~2-9 days/yr) even in rainy coastal or snowy alpine climates!
    const excessM = m - profile.moistureBias;
    const excessW = w - profile.windBias;
    if (d.season === 'winter') {
      if (m > wetThresh && excessM > 0.62 && excessW > 0.28) return 'blizzard';
      return m > wetThresh ? 'snow' : 'clear';
    }
    if (m > wetThresh && excessM > 0.64 && excessW > 0.28) {
      return 'storm';
    }
    if (m > wetThresh) {
      return 'rain';
    }
    if (d.season === 'spring' && d.blossomActive && w > 0.17 - profile.blossomBoost * 0.26) {
      return 'blossoms';
    }
    if (d.season === 'autumn' && d.seasonProgress >= 0.18 && w > 0.15 - profile.autumnBoost * 0.26) {
      return 'blossoms';
    }
    return 'clear';
  };

  for (let i = 0; i < 365; i++) {
    const d = rawDays[i];
    const hourly = new Array(24);
    const counts = { clear: 0, rain: 0, storm: 0, blossoms: 0, snow: 0, blizzard: 0 };
    for (let h = 0; h < 24; h++) {
      const hw = classifyHourWeather(d, h);
      hourly[h] = hw;
      counts[hw]++;
    }
    d.hourlyWeather = hourly;

    // Daily headline weather reflects any meaningful multi-hour weather window (rare storms need 2+ hours)
    if (counts.blizzard >= 2) d.weather = 'blizzard';
    else if (counts.snow >= 3) d.weather = 'snow';
    else if (counts.storm >= 2) d.weather = 'storm';
    else if (counts.rain >= 3) d.weather = 'rain';
    else if (counts.blossoms >= 3) d.weather = 'blossoms';
    else d.weather = 'clear';
  }

  // Run 2 circular passes so snowpack builds smoothly through winter storms & lingers on crisp sunny days
  let snowpack = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < 365; i++) {
      const d = rawDays[i];
      const snowHours = d.hourlyWeather.filter((w) => w === 'snow' || w === 'blizzard').length;
      const blizzardHours = d.hourlyWeather.filter((w) => w === 'blizzard').length;
      if (snowHours > 0) {
        snowpack = Math.min(1, snowpack + 0.14 + (snowHours / 24) * 0.34 + (blizzardHours / 24) * 0.25);
      } else if (d.season === 'winter') {
        snowpack = Math.max(0.28, snowpack - 0.035);
      } else if (d.tempC <= 2.5) {
        snowpack = Math.max(0, snowpack - 0.12);
      } else {
        snowpack = Math.max(0, snowpack - 0.26);
      }
      if (pass === 1) {
        d.snowCover = Number(snowpack.toFixed(2));
        d.snowOnRoofs = d.season === 'winter' || snowpack >= 0.42;
      }
    }
  }

  // Step 4: Almanac Milestones & Rare Events (Seasonal Holidays + Special Guest Visits)
  const milestones = [];
  const events = [];
  const addMilestone = (dayIdx, id, label) => {
    const idx = ((dayIdx % 365) + 365) % 365;
    if (!rawDays[idx].milestone) {
      const entry = { dayOfYear: idx + 1, dateLabel: rawDays[idx].dateLabel, id, label };
      rawDays[idx].milestone = entry;
      milestones.push(entry);
    }
  };

  const assignEvent = (dayIdx, eventId, { preferClear = false, forceBlossoms = false, hourMode = 'fixed' } = {}) => {
    const def = RARE_EVENTS[eventId];
    if (!def) return null;
    // Nudge only if a date is already taken by another event (fixed classic holidays run first so they never move)
    let idx = ((dayIdx % 365) + 365) % 365;
    for (let offset = 0; offset <= 36; offset++) {
      const candA = ((idx + offset) % 365 + 365) % 365;
      const candB = ((idx - offset) % 365 + 365) % 365;
      if (!rawDays[candA].event) {
        idx = candA;
        break;
      }
      if (!rawDays[candB].event) {
        idx = candB;
        break;
      }
    }
    const day = rawDays[idx];
    if (forceBlossoms && day.season === 'spring') {
      day.weather = 'blossoms';
      // Ensure petals swirl magically through the afternoon & evening lantern celebration!
      for (let h = 11; h <= 22; h++) day.hourlyWeather[h] = 'blossoms';
    } else if (preferClear) {
      // Keep the celebration window dry and crisp while still allowing natural morning/late-night weather!
      for (let h = 0; h < 24; h++) {
        if (day.hourlyWeather[h] === 'rain' || day.hourlyWeather[h] === 'storm') day.hourlyWeather[h] = 'clear';
      }
      if (day.weather === 'rain' || day.weather === 'storm') day.weather = 'clear';
    }

    // Tune recommended viewing hour to this exact plot's astronomical sunset on this exact date!
    let recHour = def.recommendedHour;
    if (hourMode === 'golden_dusk') {
      recHour = Math.round((day.sunsetHour - 0.35) * 4) / 4;
    } else if (hourMode === 'twilight') {
      recHour = Math.round(Math.min(22.5, day.sunsetHour + 0.95) * 4) / 4;
    } else if (hourMode === 'midday') {
      recHour = 13.5;
    }

    const entry = {
      ...def,
      recommendedHour: Math.max(0.5, Math.min(23.5, recHour)),
      dayOfYear: idx + 1,
      dateLabel: day.dateLabel,
      season: day.season,
    };
    day.event = entry;
    events.push(entry);
    return entry;
  };

  const summerSolsticeIdx = isSouth ? 354 : 171;
  const winterSolsticeIdx = isSouth ? 171 : 354;

  const firstBlossom = orderedBySeason.spring.map((i) => rawDays[i]).find((d) => d.blossomActive);
  if (firstBlossom) addMilestone(firstBlossom.index, 'first_blossom', 'First Blossom');
  addMilestone(summerSolsticeIdx, 'summer_solstice', 'Summer Solstice');
  if (orderedBySeason.autumn.length) {
    const peakAutIdx = orderedBySeason.autumn[Math.floor(orderedBySeason.autumn.length * 0.52)];
    addMilestone(peakAutIdx, 'harvest_peak', 'Harvest Peak');
  }
  const firstSnow =
    orderedBySeason.winter.map((i) => rawDays[i]).find((d) => d.weather === 'snow' || d.weather === 'blizzard') ||
    rawDays.find((d) => d.weather === 'snow' || d.weather === 'blizzard');
  if (firstSnow) addMilestone(firstSnow.index, 'first_snow', 'First Snowfall');
  addMilestone(winterSolsticeIdx, 'winter_solstice', 'Winter Solstice');

  // Schedule ALL 6 Classic Holidays + 6 Climate-Timed Folk Holidays on every farm!
  assignEvent(0, 'new_years_dawn', { hourMode: 'twilight' }); // Jan 1
  assignEvent(44, 'sweetheart_day', { preferClear: true, hourMode: 'golden_dusk' }); // Feb 14
  assignEvent(120, 'maypole_day', { preferClear: true, hourMode: 'midday' }); // May 1
  assignEvent(303, 'halloween', { preferClear: true, hourMode: 'twilight' }); // Oct 31
  assignEvent(327, 'harvest_supper', { preferClear: true, hourMode: 'golden_dusk' }); // Nov 24
  assignEvent(358, 'christmas', { hourMode: 'twilight' }); // Dec 25

  // Climate-Timed Folk Holidays
  const earlySpringIdx = orderedBySeason.spring.length
    ? orderedBySeason.spring[Math.max(0, Math.floor(orderedBySeason.spring.length * 0.16))]
    : isSouth
    ? 265
    : 82;
  assignEvent(earlySpringIdx, 'kite_day', { preferClear: true, hourMode: 'midday' });

  const bloomDays = orderedBySeason.spring.map((i) => rawDays[i]).filter((d) => d.blossomActive && !d.event);
  const blossomFestIdx = bloomDays.length
    ? bloomDays[Math.floor(bloomDays.length * 0.52)].index
    : orderedBySeason.spring[Math.floor(orderedBySeason.spring.length * 0.55)] ?? (isSouth ? 295 : 112);
  assignEvent(blossomFestIdx, 'blossom_festival', { forceBlossoms: true, hourMode: 'golden_dusk' });

  assignEvent(summerSolsticeIdx, 'midsummer_solstice', { preferClear: true, hourMode: 'twilight' });

  // Sun-Shower Rainbow Day lands on a fixed mid-Summer date every year (never shifts with yearly weather!)
  const rainbowIdx =
    orderedBySeason.summer[Math.floor(orderedBySeason.summer.length * 0.58)] ?? (isSouth ? 25 : 208);
  assignEvent(rainbowIdx, 'rainbow_day', { preferClear: true, hourMode: 'midday' });

  // Scarecrow & Cider Fair at Peak Autumn Foliage
  const harvestIdx = orderedBySeason.autumn.length
    ? orderedBySeason.autumn[Math.floor(orderedBySeason.autumn.length * 0.48)]
    : isSouth
    ? 105
    : 285;
  assignEvent(harvestIdx, 'harvest_moon', { preferClear: true, hourMode: 'golden_dusk' });

  // Winter Starlight Eve on local Winter Solstice (Dec 21 North, Jun 21 South)
  assignEvent(winterSolsticeIdx, 'winter_starlight', { hourMode: 'twilight' });

  // ---- PLOT-UNIQUE SIGNATURE TRAVELING VISITORS & RARE WILDLIFE (Year-Seeded!) ----
  // Each seed rolls its own distinct roster of 3-4 Traveling Guests + 2-3 Rare Wildlife sightings,
  // and their annual visit dates (plus fresh rolls during Jan 1 12:00–12:59 AM New Year's hour!)
  // regenerate each calendar year!
  const pickWeightedUnique = (items, count, randFn = yearRng) => {
    const pool = items.map(([id, w]) => ({ id, w }));
    const chosen = [];
    while (chosen.length < count && pool.length > 0) {
      const total = pool.reduce((acc, it) => acc + it.w, 0);
      let r = randFn() * total;
      let pickIdx = 0;
      for (let k = 0; k < pool.length; k++) {
        r -= pool[k].w;
        if (r <= 0) {
          pickIdx = k;
          break;
        }
      }
      chosen.push(pool[pickIdx].id);
      pool.splice(pickIdx, 1);
    }
    return chosen;
  };

  const curatedRoster = year === 2026 && rerollNonce === 0 ? SHOWCASE_SIGNATURE_ROSTERS[parcel.seed] : null;
  let chosenGuests;
  let chosenWildlife;
  if (curatedRoster) {
    chosenGuests = curatedRoster.guests;
    chosenWildlife = curatedRoster.wildlife;
  } else {
    const guestWeights = [
      ['traveling_merchant', 24],
      ['village_postman', 22],
      ['stargazer_visit', profile.id === 'alpine_highland' ? 28 : 16],
      ['meadow_painter', parcel.primaryFarmId === 'flower' || profile.id === 'blossom_hollow' ? 28 : 18],
      ['woodland_herbalist', parcel.primaryFarmId === 'mushroom' || profile.id === 'misty_lowlands' ? 30 : 15],
      ['hot_air_balloon', profile.id === 'sunlit_coast' || profile.id === 'amber_vale' ? 26 : 14],
    ];
    const wildlifeWeights = [
      ['white_stag', profile.id === 'alpine_highland' || profile.id === 'temperate_valley' ? 28 : 16],
      ['monarch_migration', parcel.primaryFarmId === 'flower' || parcel.primaryFarmId === 'orchard' || profile.id === 'sunlit_coast' ? 30 : 16],
      ['river_otters', parcel.archetype === 'pond-meadow' || parcel.archetype === 'oxbow-bend' ? 30 : 20],
      ['wild_geese', profile.id === 'amber_vale' || profile.id === 'misty_lowlands' ? 28 : 18],
    ];
    chosenGuests = pickWeightedUnique(guestWeights, yearRng() < 0.45 ? 4 : 3, yearRng);
    chosenWildlife = pickWeightedUnique(wildlifeWeights, yearRng() < 0.42 ? 3 : 2, yearRng);
  }

  const pickFreeDay = (candidates, fallback) => {
    const free = candidates.filter((i) => !rawDays[i].event);
    if (free.length) return free[Math.floor(yearRng() * free.length)];
    return fallback;
  };

  for (const guestId of chosenGuests) {
    if (guestId === 'traveling_merchant') {
      const pool = [
        ...orderedBySeason.summer.slice(0, Math.max(10, Math.floor(orderedBySeason.summer.length * 0.5))),
        ...orderedBySeason.spring.slice(Math.floor(orderedBySeason.spring.length * 0.6)),
      ];
      assignEvent(pickFreeDay(pool, 155), 'traveling_merchant', { preferClear: true, hourMode: 'midday' });
    } else if (guestId === 'village_postman') {
      const pool = [
        ...orderedBySeason.spring.slice(Math.floor(orderedBySeason.spring.length * 0.25)),
        ...orderedBySeason.summer.slice(0, Math.floor(orderedBySeason.summer.length * 0.35)),
      ];
      assignEvent(pickFreeDay(pool, 134), 'village_postman', { preferClear: true, hourMode: 'midday' });
    } else if (guestId === 'meadow_painter') {
      const pool = [
        ...orderedBySeason.spring.slice(Math.floor(orderedBySeason.spring.length * 0.4)),
        ...orderedBySeason.summer.slice(0, Math.floor(orderedBySeason.summer.length * 0.6)),
      ].filter((i) => rawDays[i].weather === 'clear');
      assignEvent(pickFreeDay(pool, 162), 'meadow_painter', { preferClear: true, hourMode: 'midday' });
    } else if (guestId === 'woodland_herbalist') {
      const pool = [
        ...orderedBySeason.autumn.slice(0, Math.floor(orderedBySeason.autumn.length * 0.6)),
        ...orderedBySeason.spring.slice(0, Math.floor(orderedBySeason.spring.length * 0.5)),
      ];
      assignEvent(pickFreeDay(pool, 268), 'woodland_herbalist', { preferClear: true, hourMode: 'midday' });
    } else if (guestId === 'hot_air_balloon') {
      const pool = [
        ...orderedBySeason.summer.slice(Math.floor(orderedBySeason.summer.length * 0.35)),
        ...orderedBySeason.autumn.slice(0, Math.floor(orderedBySeason.autumn.length * 0.4)),
      ].filter((i) => rawDays[i].weather === 'clear');
      assignEvent(pickFreeDay(pool, 224), 'hot_air_balloon', { preferClear: true, hourMode: 'midday' });
    } else if (guestId === 'stargazer_visit') {
      const pool = [
        ...orderedBySeason.winter.slice(Math.floor(orderedBySeason.winter.length * 0.35)),
        ...orderedBySeason.autumn.slice(Math.floor(orderedBySeason.autumn.length * 0.4)),
      ].filter((i) => rawDays[i].weather === 'clear');
      assignEvent(pickFreeDay(pool, 26), 'stargazer_visit', { preferClear: true, hourMode: 'twilight' });
    }
  }

  for (const wildId of chosenWildlife) {
    if (wildId === 'white_stag') {
      const pool = [
        ...orderedBySeason.winter.slice(0, Math.max(10, Math.floor(orderedBySeason.winter.length * 0.5))),
        ...orderedBySeason.autumn.slice(Math.floor(orderedBySeason.autumn.length * 0.65)),
      ];
      assignEvent(pickFreeDay(pool, 342), 'white_stag', { preferClear: true, hourMode: 'midday' });
    } else if (wildId === 'monarch_migration') {
      const pool = [
        ...orderedBySeason.summer.slice(Math.floor(orderedBySeason.summer.length * 0.65)),
        ...orderedBySeason.autumn.slice(0, Math.floor(orderedBySeason.autumn.length * 0.38)),
      ];
      assignEvent(pickFreeDay(pool, 248), 'monarch_migration', { preferClear: true, hourMode: 'midday' });
    } else if (wildId === 'river_otters') {
      const pool = [
        ...orderedBySeason.spring.slice(Math.floor(orderedBySeason.spring.length * 0.3)),
        ...orderedBySeason.summer.slice(0, Math.floor(orderedBySeason.summer.length * 0.5)),
      ];
      assignEvent(pickFreeDay(pool, 142), 'river_otters', { preferClear: true, hourMode: 'midday' });
    } else if (wildId === 'wild_geese') {
      const pool = orderedBySeason.autumn.slice(
        Math.floor(orderedBySeason.autumn.length * 0.25),
        Math.floor(orderedBySeason.autumn.length * 0.85)
      );
      assignEvent(pickFreeDay(pool, 294), 'wild_geese', { preferClear: true, hourMode: 'golden_dusk' });
    }
  }

  // ---- ANNUAL ODD CROP & MARKET EVENTS (5–6 rolled per calendar year, locked until next New Year's Hour!) ----
  const boonPool = [
    ['golden_honey_bloom', 28],
    ['bumper_harvest', 30],
    ['prize_giant_crop', 22],
    ['village_market_rush', 24],
  ];
  const mishapPool = [
    ['crow_raid', 26],
    ['late_frost_nip', profile.id === 'alpine_highland' ? 30 : 22],
    ['heatwave_wilt', profile.id === 'sunlit_coast' ? 30 : 20],
    ['soggy_blight', profile.id === 'misty_lowlands' ? 30 : 20],
  ];
  const boonCount = yearRng() < 0.55 ? 3 : 2;
  const mishapCount = yearRng() < 0.55 ? 3 : 2;
  const chosenCropIds = [
    ...pickWeightedUnique(boonPool, boonCount, yearRng),
    ...pickWeightedUnique(mishapPool, mishapCount, yearRng),
  ];

  const cropEvents = [];
  for (const cropId of chosenCropIds) {
    let pool = [];
    let fallback = 180;
    if (cropId === 'golden_honey_bloom') {
      pool = [...orderedBySeason.spring.slice(Math.floor(orderedBySeason.spring.length * 0.35)), ...orderedBySeason.summer.slice(0, Math.floor(orderedBySeason.summer.length * 0.5))];
      fallback = 152;
    } else if (cropId === 'bumper_harvest') {
      pool = [...orderedBySeason.summer.slice(Math.floor(orderedBySeason.summer.length * 0.4)), ...orderedBySeason.autumn.slice(0, Math.floor(orderedBySeason.autumn.length * 0.55))];
      fallback = 236;
    } else if (cropId === 'prize_giant_crop') {
      pool = orderedBySeason.autumn.slice(Math.floor(orderedBySeason.autumn.length * 0.12), Math.floor(orderedBySeason.autumn.length * 0.78));
      fallback = 276;
    } else if (cropId === 'village_market_rush') {
      pool = [...orderedBySeason.summer, ...orderedBySeason.autumn.slice(0, Math.floor(orderedBySeason.autumn.length * 0.5))];
      fallback = 202;
    } else if (cropId === 'crow_raid') {
      pool = [...orderedBySeason.summer, ...orderedBySeason.autumn.slice(0, Math.floor(orderedBySeason.autumn.length * 0.55))];
      fallback = 214;
    } else if (cropId === 'late_frost_nip') {
      pool = [
        ...orderedBySeason.spring.slice(0, Math.max(8, Math.floor(orderedBySeason.spring.length * 0.38))),
        ...orderedBySeason.autumn.slice(Math.floor(orderedBySeason.autumn.length * 0.65)),
      ];
      fallback = 96;
    } else if (cropId === 'heatwave_wilt') {
      pool = orderedBySeason.summer.slice(Math.floor(orderedBySeason.summer.length * 0.2), Math.floor(orderedBySeason.summer.length * 0.85));
      fallback = 198;
    } else {
      pool = [...orderedBySeason.spring.slice(Math.floor(orderedBySeason.spring.length * 0.2)), ...orderedBySeason.autumn.slice(0, Math.floor(orderedBySeason.autumn.length * 0.6))];
      fallback = 128;
    }
    const dayIdx = pickFreeDay(pool.length ? pool : orderedBySeason.summer, fallback);
    const ev = assignEvent(dayIdx, cropId, {
      preferClear: cropId !== 'soggy_blight',
      hourMode: 'midday',
    });
    if (ev) {
      rawDays[ev.dayOfYear - 1].cropEvent = ev;
      cropEvents.push(ev);
    }
  }
  cropEvents.sort((a, b) => a.dayOfYear - b.dayOfYear);

  milestones.sort((a, b) => a.dayOfYear - b.dayOfYear);
  events.sort((a, b) => a.dayOfYear - b.dayOfYear);

  let minDaylight = 24;
  let maxDaylight = 0;
  for (const d of rawDays) {
    if (d.daylightHours < minDaylight) minDaylight = d.daylightHours;
    if (d.daylightHours > maxDaylight) maxDaylight = d.daylightHours;
  }

  // Attach each crew member's annual birthday directly onto the 365-day Almanac!
  const crewBirthdays = [];
  if (Array.isArray(parcel?.farmers)) {
    for (const f of parcel.farmers) {
      const bday = getFarmerBirthday(f);
      if (!bday) continue;
      const entry = {
        farmerId: f.id,
        name: f.name || f.shortName || 'Farmer',
        shortName: f.shortName || (f.name ? f.name.split(' ')[0] : 'Farmer'),
        dayOfYear: bday.dayOfYear,
        dateLabel: bday.dateLabel,
      };
      crewBirthdays.push(entry);
      const dSlot = rawDays[Math.max(0, Math.min(364, bday.dayOfYear - 1))];
      if (dSlot) {
        if (!Array.isArray(dSlot.birthdays)) dSlot.birthdays = [];
        dSlot.birthdays.push(entry);
      }
    }
    crewBirthdays.sort((a, b) => a.dayOfYear - b.dayOfYear);
  }

  const timezoneLabel = formatUtcOffset(utcOffsetHours);
  const latitudeLabel = `${Math.round(absLatitude)}°${hemisphere}`;
  const result = {
    seed: parcel.seed,
    year,
    rerollNonce,
    climateId: profile.id,
    climateName: profile.name,
    climateShort: profile.shortName,
    isRare: profile.rare,
    hemisphere,
    latitude: absLatitude,
    signedLatitude,
    latitudeLabel,
    utcOffsetHours,
    dayOffset,
    timezoneLabel,
    regionTag: `${latitudeLabel} · ${timezoneLabel}`,
    thermalLagDays,
    coldestDay: Math.round(coldestDay),
    peakWarmDay,
    minDaylight: Number(minDaylight.toFixed(2)),
    maxDaylight: Number(maxDaylight.toFixed(2)),
    seasonCounts: {
      spring: seasonIndices.spring.length,
      summer: seasonIndices.summer.length,
      autumn: seasonIndices.autumn.length,
      winter: seasonIndices.winter.length,
    },
    milestones,
    events,
    cropEvents,
    crewBirthdays,
    signatureGuests: [...chosenGuests],
    signatureWildlife: [...chosenWildlife],
    days: rawDays,
  };

  parcelMap.set(cacheKey, result);
  return result;
}

export { MONTH_NAMES, MONTH_STARTS, MONTH_LENGTHS };
