/**
 * Master Artazen Farm Atlas palettes:
 * - day:     Soft clover meadow with cooler, deeper tree crowns
 * - golden:  Warm honeyed late-afternoon sun, amber highlights & early hearth glow
 * - moonlit: Calm twilight teal-indigo with warm cottage windows, lantern & fireflies
 */

export const PALETTES = {
  day: {
    bgOuter: '#2d6d3b',
    meadowTop: '#8ac77b',
    meadowMid: '#6eb568',
    meadowDeep: '#509656',
    meadowSun: '#a7d992',
    meadowShade: '#3e8050',
    orchardFloor: '#7cbe70',
    orchardStrip: '#68aa62',

    pathEdge: '#bfa46a',
    pathBase: '#e4cf96',
    pathLight: '#f3e5b8',
    pathSpeck: '#a88c56',
    pathStyles: {
      'warm-sand': { edge: '#bfa46a', base: '#e4cf96', light: '#f3e5b8', speck: '#a88c56', stone: '#d4be86' },
      'river-gravel': { edge: '#89968d', base: '#c7cfc8', light: '#e2e8e1', speck: '#75827c', stone: '#adb8b2' },
      flagstone: { edge: '#8a8c6c', base: '#c4ba99', light: '#ded8c0', speck: '#737665', stone: '#b2b8aa' },
      'red-clay': { edge: '#a66b46', base: '#d99e71', light: '#edc199', speck: '#8f5232', stone: '#c48358' },
    },

    bankEarth: '#6e5c3e',
    bankLip: '#276138',
    bankSand: '#98dfd0',
    waterShallow: '#74dce0',
    waterMid: '#43b9c6',
    waterDeep: '#288fa6',
    waterReflect: 'rgba(30, 102, 86, 0.22)',
    waterCaustic: 'rgba(218, 255, 248, 0.24)',
    waterSparkle: 'rgba(255, 255, 245, 0.85)',
    rippleBright: 'rgba(238, 254, 250, 0.84)',
    rippleMid: 'rgba(176, 242, 238, 0.54)',
    lilyPad: ['#1e5e38', '#44a84d', '#7cd15e'],
    lilyBloom: '#fff4d4',

    oak: ['#163b26', '#215736', '#387d4b', '#5fa560', '#91c77a'],
    apple: ['#184228', '#27643b', '#43894d', '#6cb065', '#a0d488'],
    willow: ['#19422e', '#306c49', '#50955e', '#78ba79', '#a9d699'],
    pine: ['#123326', '#1b4f3a', '#2c7852', '#4da66a', '#7fd184'],
    shrub: ['#173f28', '#29663f', '#4d9553', '#76b66b'],
    trunk: ['#2f1e16', '#67422a', '#96653d', '#b88454'],

    stone: ['#2a3d39', '#6e7d75', '#9ba79c', '#cdd5c9'],
    stoneMoss: '#68955a',
    soil: ['#2d1f16', '#5c3f2b', '#755238', '#8f694a'],
    wood: ['#382317', '#82522f', '#ba7f49', '#e6b87f'],
    fence: ['#3b2517', '#8c5a35', '#c28952', '#e8ba84'],
    crops: {
      cabbage: ['#1b4d33', '#3ca358', '#82db74'],
      carrotLeaf: ['#1c522d', '#4eb849', '#8ce063'],
      carrotOrange: '#f07b2e',
      pumpkin: ['#c94d18', '#f27c24', '#ffb047'],
      tomatoRed: '#e84335',
      sunflower: ['#4d2c14', '#f7b928', '#ffe366'],
      lavender: ['#4c2f78', '#885ec9', '#b896f2'],
      poppy: ['#8f232e', '#eb5263', '#ff94a2'],
      daisy: ['#e0b636', '#fffaf0', '#96c9ff'],
      grape: ['#2b1542', '#683099', '#a665db'],
      mushroomRed: ['#7a1d24', '#d93d38', '#fff5e4'],
      mushroomGold: ['#8f5519', '#eb9e2d', '#ffe078'],
      mushroomBrown: ['#4a2d1d', '#8c5a3c', '#d6b492'],
      mushroomGlow: ['#1e5e54', '#54c4a2', '#b8fce2'],
      berry: ['#1f3269', '#4169c4', '#7ca6f7'],
      hay: ['#6b4c18', '#c79734', '#ebd06b', '#faea9e'],
    },
    roof: ['#142840', '#244a75', '#3b71ad', '#6da2d9'],
    roofStyles: {
      slate: ['#142840', '#244a75', '#3b71ad', '#6da2d9'],
      terracotta: ['#4a1f16', '#8f3b26', '#c95b38', '#eb8e60'],
      moss: ['#163626', '#2b6142', '#468a5c', '#76ba7d'],
    },
    barnStyles: {
      red: ['#451816', '#8f2c24', '#c44536', '#e37664'],
      cedar: ['#382317', '#7a4b29', '#b07440', '#dea971'],
      sage: ['#173628', '#2f6349', '#4c8e68', '#7ebf92'],
    },
    glassPane: 'rgba(198, 240, 246, 0.56)',
    glassPaneTop: 'rgba(226, 250, 252, 0.66)',
    glassFrame: '#f5f2e4',
    farmstandStripe: '#d95345',
    roofTrim: '#efe6cf',
    hive: ['#452d14', '#9e6e2e', '#d8aa51', '#f6df92'],
    glass: '#294854',
    glassHighlight: '#9ad0db',
    smoke: 'rgba(248, 252, 246, 0.56)',

    apples: ['#e04636', '#f26d3d', '#f7c548'],
    flowers: ['#fff8cc', '#ffd75e', '#f59eb2', '#c7b2f0'],

    ink: '#173624',
    shadow: 'rgba(17, 58, 39, 0.25)',
    ao: 'rgba(13, 44, 30, 0.35)',
    cloudShadow: 'rgba(18, 66, 46, 0.085)',
    sunWash: 'rgba(255, 248, 200, 0.08)',
    vignette: 'rgba(18, 54, 35, 0.19)',
    emissiveStrength: 0,
  },

  golden: {
    bgOuter: '#355c34',
    // Let the directional wash warm the lawn once, without a yellow base.
    meadowTop: '#94c47a',
    meadowMid: '#79ac63',
    meadowDeep: '#52864e',
    meadowSun: '#bad88b',
    meadowShade: '#406f47',
    orchardFloor: '#88b86e',
    orchardStrip: '#73a360',

    pathEdge: '#b88d55',
    pathBase: '#e8c484',
    pathLight: '#fae1aa',
    pathSpeck: '#9c7241',
    pathStyles: {
      'warm-sand': { edge: '#b88d55', base: '#e8c484', light: '#fae1aa', speck: '#9c7241', stone: '#d6ae6d' },
      'river-gravel': { edge: '#8c9080', base: '#cfc9b8', light: '#eae3cf', speck: '#787a6e', stone: '#b4b2a2' },
      flagstone: { edge: '#8b8362', base: '#cbb88f', light: '#e8d9b4', speck: '#756f58', stone: '#b9b29a' },
      'red-clay': { edge: '#a3613c', base: '#db9563', light: '#f2ba8b', speck: '#87482a', stone: '#c47b4d' },
    },

    bankEarth: '#6e5236',
    bankLip: '#2c5935',
    bankSand: '#aad6be',
    waterShallow: '#79cfca',
    waterMid: '#46a3b5',
    waterDeep: '#297592',
    waterReflect: 'rgba(56, 98, 72, 0.24)',
    waterCaustic: 'rgba(255, 242, 198, 0.28)',
    waterSparkle: 'rgba(255, 236, 178, 0.90)',
    rippleBright: 'rgba(255, 244, 214, 0.84)',
    rippleMid: 'rgba(218, 236, 216, 0.52)',
    lilyPad: ['#245634', '#4d9c48', '#8ec95c'],
    lilyBloom: '#ffe8c2',

    oak: ['#1d3924', '#2b5635', '#427b48', '#6fa45c', '#a6cc78'],
    apple: ['#213f26', '#33633b', '#54884c', '#7eb161', '#b3d683'],
    willow: ['#203f2b', '#386a45', '#60925c', '#8bb774', '#bbd894'],
    pine: ['#163324', '#22523a', '#387d52', '#62aa68', '#99d484'],
    shrub: ['#1d3c25', '#34653c', '#5c914f', '#87b568'],
    trunk: ['#331e14', '#704126', '#a46438', '#cb8952'],

    stone: ['#323b37', '#7b7f74', '#aba998', '#dcd6c3'],
    stoneMoss: '#769456',
    soil: ['#2f1e14', '#634129', '#805536', '#9c6c47'],
    wood: ['#3d2215', '#8f522b', '#cc8244', '#f2bd7a'],
    fence: ['#402415', '#96592e', '#d18c4d', '#f5c282'],
    crops: {
      cabbage: ['#1f4a2e', '#469e4f', '#99d96e'],
      carrotLeaf: ['#214f2a', '#5ab346', '#a4de64'],
      carrotOrange: '#f57d27',
      pumpkin: ['#cf4f16', '#f78023', '#ffbc4d'],
      tomatoRed: '#ed4534',
      sunflower: ['#522c12', '#fcb924', '#ffe96e'],
      lavender: ['#4e2f73', '#8c60c4', '#c29ef0'],
      poppy: ['#96242b', '#f25461', '#ff9ba6'],
      daisy: ['#e8b933', '#fff4dc', '#a4ccf2'],
      grape: ['#33194a', '#7436a6', '#b572e6'],
      mushroomRed: ['#822124', '#e3483b', '#fff0d6'],
      mushroomGold: ['#995a18', '#f5a52c', '#ffe682'],
      mushroomBrown: ['#52311d', '#99623e', '#e0bc94'],
      mushroomGlow: ['#226356', '#62cca4', '#ccfce4'],
      berry: ['#22366e', '#4c73cc', '#8db3fa'],
      hay: ['#755118', '#d6a036', '#f7d86f', '#fff0a6'],
    },
    roof: ['#192a42', '#2b4d78', '#4674ab', '#7ca6d4'],
    roofStyles: {
      slate: ['#192a42', '#2b4d78', '#4674ab', '#7ca6d4'],
      terracotta: ['#522216', '#9c4026', '#d96338', '#f59964'],
      moss: ['#1c3825', '#346642', '#54915c', '#8ac27e'],
    },
    barnStyles: {
      red: ['#4d1a16', '#9c3125', '#d64c38', '#f28268'],
      cedar: ['#3d2215', '#874f28', '#c27c42', '#ebb678'],
      sage: ['#1c3826', '#376b49', '#5a996b', '#91ca95'],
    },
    glassPane: 'rgba(255, 232, 184, 0.56)',
    glassPaneTop: 'rgba(255, 245, 212, 0.68)',
    glassFrame: '#faf0d8',
    farmstandStripe: '#e35c42',
    roofTrim: '#f7e4c1',
    hive: ['#4a2d13', '#ac712c', '#e6ae4d', '#fce18b'],
    glass: '#e6b664',
    glassHighlight: '#faecc2',
    smoke: 'rgba(255, 244, 224, 0.54)',

    apples: ['#e34932', '#f57238', '#fad04b'],
    flowers: ['#fff3bd', '#ffd254', '#f799a8', '#cfb3eb'],

    ink: '#1d3423',
    shadow: 'rgba(26, 52, 46, 0.29)',
    ao: 'rgba(20, 40, 34, 0.38)',
    cloudShadow: 'rgba(34, 58, 52, 0.09)',
    sunWash: 'rgba(255, 198, 108, 0.16)',
    vignette: 'rgba(34, 44, 36, 0.24)',
    emissiveStrength: 0.30,
  },

  moonlit: {
    bgOuter: '#142e35',
    meadowTop: '#4c8472',
    meadowMid: '#376b60',
    meadowDeep: '#244e4a',
    meadowSun: '#5d9882',
    meadowShade: '#1d4140',
    orchardFloor: '#427768',
    orchardStrip: '#36685c',

    pathEdge: '#4c625b',
    pathBase: '#7c9487',
    pathLight: '#9fb4a6',
    pathSpeck: '#3d514c',
    pathStyles: {
      'warm-sand': { edge: '#4c625b', base: '#7c9487', light: '#9fb4a6', speck: '#3d514c', stone: '#688276' },
      'river-gravel': { edge: '#3f575c', base: '#6f898f', light: '#95aeb3', speck: '#32484d', stone: '#5b757c' },
      flagstone: { edge: '#415753', base: '#6f8780', light: '#92aba2', speck: '#344744', stone: '#617a74' },
      'red-clay': { edge: '#4f5052', base: '#7d726e', light: '#9e908a', speck: '#3f3d42', stone: '#6b605e' },
    },

    bankEarth: '#233c3e',
    bankLip: '#133034',
    bankSand: '#4b838c',
    waterShallow: '#3f8396',
    waterMid: '#28617a',
    waterDeep: '#19455e',
    waterReflect: 'rgba(12, 34, 46, 0.34)',
    waterCaustic: 'rgba(156, 222, 236, 0.16)',
    waterSparkle: 'rgba(218, 246, 255, 0.72)',
    rippleBright: 'rgba(182, 232, 242, 0.64)',
    rippleMid: 'rgba(122, 190, 208, 0.38)',
    lilyPad: ['#103034', '#225954', '#3f8474'],
    lilyBloom: '#dbece2',

    oak: ['#0e252a', '#194041', '#285f58', '#41806f', '#60a089'],
    apple: ['#112b2d', '#1e4b47', '#327060', '#519277', '#73b090'],
    willow: ['#102b30', '#1e504e', '#347267', '#559681', '#7ab59a'],
    pine: ['#0b2128', '#14383d', '#215452', '#357369', '#529482'],
    shrub: ['#0f272b', '#1c4746', '#2f6a5e', '#4f8c76'],
    trunk: ['#1a2929', '#3f4b44', '#636858', '#7d8270'],

    stone: ['#192d35', '#466168', '#688388', '#8ea6a8'],
    stoneMoss: '#3c7a65',
    soil: ['#181f24', '#31383a', '#444c4c', '#57605e'],
    wood: ['#212529', '#534942', '#7c6b58', '#a68f73'],
    fence: ['#1f252b', '#564c44', '#80705c', '#ab9578'],
    crops: {
      cabbage: ['#103034', '#26615a', '#4b917c'],
      carrotLeaf: ['#123333', '#2e6b5b', '#569c7f'],
      carrotOrange: '#b86840',
      pumpkin: ['#8c4328', '#ba673b', '#d9965b'],
      tomatoRed: '#a84444',
      sunflower: ['#332820', '#b59245', '#dec26f'],
      lavender: ['#2d2852', '#5b4f94', '#867ac2'],
      poppy: ['#5c2838', '#9c4c60', '#c77d8e'],
      daisy: ['#a8924c', '#cfdcd6', '#7299ba'],
      grape: ['#1f1433', '#492e6e', '#7656a3'],
      mushroomRed: ['#4f1c28', '#8f3942', '#d4d6cc'],
      mushroomGold: ['#593c1e', '#a37538', '#d9be72'],
      mushroomBrown: ['#2c2222', '#574238', '#8f7d6e'],
      mushroomGlow: ['#195e5c', '#5ce0be', '#c2fff0'],
      berry: ['#162647', '#32508a', '#6388c4'],
      hay: ['#40331e', '#7a6434', '#a89252', '#c9b778'],
    },
    roof: ['#112238', '#1d3c5e', '#305c85', '#5584ab'],
    roofStyles: {
      slate: ['#112238', '#1d3c5e', '#305c85', '#5584ab'],
      terracotta: ['#2e1c24', '#5c3438', '#854c49', '#ad7266'],
      moss: ['#0e2626', '#1c4540', '#2e6357', '#4a8572'],
    },
    barnStyles: {
      red: ['#2a1820', '#592930', '#823f44', '#a86566'],
      cedar: ['#212529', '#4f463f', '#756452', '#9c866c'],
      sage: ['#0e2426', '#1e4542', '#316359', '#508777'],
    },
    glassPane: 'rgba(255, 224, 148, 0.44)',
    glassPaneTop: 'rgba(186, 226, 232, 0.36)',
    glassFrame: '#b8c8c2',
    farmstandStripe: '#99464a',
    roofTrim: '#a8b8b2',
    hive: ['#2d2f2b', '#6a6244', '#988b5a', '#bfb37e'],
    glass: '#f2ca78',
    glassHighlight: '#faefc8',
    smoke: 'rgba(196, 224, 235, 0.36)',

    apples: ['#9c4d49', '#b5685a', '#cc9f62'],
    flowers: ['#d4e5c8', '#d4be74', '#b487a1', '#a5a0d1'],

    ink: '#0d2229',
    shadow: 'rgba(9, 25, 36, 0.38)',
    ao: 'rgba(7, 19, 29, 0.50)',
    cloudShadow: 'rgba(8, 22, 34, 0.08)',
    sunWash: 'rgba(110, 175, 210, 0.08)',
    vignette: 'rgba(8, 22, 35, 0.44)',
    emissiveStrength: 0.68,
  },
};

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
export const WEATHERS = ['clear', 'rain', 'blossoms', 'snow'];

// Artazen Edged uses chestnut outlines, with a little plum in the night shadows.
export function edgedInk(alpha = 0.5, night = false) {
  return `rgba(${night ? '38, 29, 36' : '53, 32, 21'}, ${alpha})`;
}

function blendHex(a, b, t) {
  const from = parseInt(a.slice(1), 16);
  const to = parseInt(b.slice(1), 16);
  let rgb = 0;
  for (const shift of [16, 8, 0]) {
    const start = (from >> shift) & 255;
    rgb |= Math.round(start + (((to >> shift) & 255) - start) * t) << shift;
  }
  return `#${rgb.toString(16).padStart(6, '0')}`;
}

const seasonalPaletteCache = new Map();

/**
 * Without a live almanac, use the peak-season swatches (summer = master).
 * Use the same eight progress intervals as the illustrated frame cache.
 */
export function getSeasonalPalette(lighting = 'day', season = 'summer', phenology = null) {
  const l = PALETTES[lighting] ? lighting : 'day';
  const s = SEASONS.includes(season) ? season : 'summer';
  const blossomFlag = phenology ? (phenology.blossomActive ? 1 : 0) : 1;
  const roofSnowFlag = phenology && phenology.snowOnRoofs ? 1 : 0;
  const step = Number.isFinite(phenology?.seasonProgress)
    ? Math.round(Math.max(0, Math.min(1, phenology.seasonProgress)) * 8)
    : 4;

  if (s === 'summer' && !roofSnowFlag && step === 4) return PALETTES[l];

  const key = `${l}:${s}:${blossomFlag}:${roofSnowFlag}:${step}`;
  if (seasonalPaletteCache.has(key)) return seasonalPaletteCache.get(key);

  const base = PALETTES[l];
  const isMoon = l === 'moonlit';
  const isGold = l === 'golden';
  let out;

  if (s === 'summer') {
    out = { ...base, season: 'summer', roofSnow: !!roofSnowFlag };
  } else if (s === 'spring') {
    const blooming = blossomFlag === 1;
    out = {
      ...base,
      season: 'spring',
      springBlossoms: blooming,
      roofSnow: !!roofSnowFlag,
      meadowTop: isMoon ? '#508e7c' : isGold ? '#9dcc83' : '#95d089',
      meadowMid: isMoon ? '#3b7366' : isGold ? '#81b66e' : '#78bf73',
      meadowDeep: isMoon ? '#27574f' : isGold ? '#5b9257' : '#57a260',
      meadowSun: isMoon ? '#66a890' : isGold ? '#c1df98' : '#b2e39f',
      orchardFloor: isMoon ? '#488272' : isGold ? '#92c078' : '#86c97d',
      orchardStrip: isMoon ? '#3a7064' : isGold ? '#7aad69' : '#70b46c',
      oak: base.oak.map((color, i) => blendHex(color, base.apple[i], 0.46)),
      waterShallow: blendHex(base.waterShallow, base.meadowSun, 0.09),
      // Soft pink cherry/apple blossom crowns during peak Spring bloom, fresh leaf-green during early thaw / late spring!
      apple: blooming
        ? isMoon
          ? ['#242238', '#523b59', '#8a5d7c', '#bf8aa6', '#e6bdd2']
          : isGold
          ? ['#472133', '#8c3f58', '#cc6b82', '#f2a4b4', '#ffe0e6']
          : ['#422030', '#873b54', '#c96880', '#f5a6ba', '#ffe3ec']
        : base.apple,
      willow: isMoon
        ? ['#123136', '#245d59', '#3f8474', '#65ab92', '#8dc9ac']
        : isGold
        ? ['#20442c', '#3b734b', '#659e62', '#93c47c', '#c2e29f']
        : ['#184830', '#337950', '#57a369', '#84c986', '#b6e3a8'],
      apples: blooming
        ? isMoon
          ? ['#e6b8cc', '#f2d9e4', '#fff2f7']
          : ['#fff2f6', '#ffb8cd', '#ff8fb2']
        : base.apples,
      flowers: isMoon
        ? ['#e6c4d8', '#d9e8c8', '#b4d6eb', '#f0d8a8']
        : ['#ffb8d0', '#fff5b8', '#a8dcff', '#f79ab8'],
      lilyBloom: isMoon ? '#e8d4e0' : '#ffdbe8',
    };
  } else if (s === 'autumn') {
    out = {
      ...base,
      season: 'autumn',
      roofSnow: !!roofSnowFlag,
      bgOuter: isMoon ? '#24232c' : isGold ? '#594224' : '#5e4c26',
      meadowTop: isMoon ? '#5d5b49' : isGold ? '#cfa64c' : '#c8b254',
      meadowMid: isMoon ? '#4a493c' : isGold ? '#b08b3c' : '#a89642',
      meadowDeep: isMoon ? '#36362d' : isGold ? '#82632b' : '#7d6e30',
      meadowSun: isMoon ? '#757058' : isGold ? '#e8c468' : '#e0cc70',
      meadowShade: isMoon ? '#2c2c26' : isGold ? '#6b4f24' : '#665826',
      orchardFloor: isMoon ? '#545142' : isGold ? '#bf9844' : '#b8a24a',
      orchardStrip: isMoon ? '#444236' : isGold ? '#a27e36' : '#9c883b',
      bankLip: isMoon ? '#262b2b' : isGold ? '#594226' : '#584a28',
      waterShallow: blendHex(base.waterShallow, base.pathLight, isGold ? 0.22 : 0.14),
      stoneMoss: isMoon ? '#5e6b44' : isGold ? '#a68c32' : '#9c8c38',
      lilyPad: isMoon
        ? ['#2b2c24', '#524f34', '#7d7548']
        : ['#473c18', '#8a732a', '#c2a340'],
      // Blazing crimson-amber oaks, golden-honey willows, russet apple trees & crisp evergreen pines!
      oak: isMoon
        ? ['#2b171c', '#572828', '#8c3f2e', '#b8683a', '#d99854']
        : isGold
        ? ['#421814', '#8a2b1c', '#cc4a24', '#f08232', '#ffbe54']
        : ['#3d1814', '#822c1d', '#c44b27', '#e88234', '#f7bc50'],
      apple: isMoon
        ? ['#2c211a', '#573c24', '#8a6230', '#b88a42', '#dab462']
        : isGold
        ? ['#452914', '#854e1e', '#c47b2c', '#eba842', '#ffd468']
        : ['#3d2614', '#7a4b1f', '#b8762c', '#e0a242', '#f7ce66'],
      willow: isMoon
        ? ['#2b2318', '#594726', '#8a7034', '#b89b48', '#d9bf68']
        : isGold
        ? ['#452f12', '#8a601b', '#cc9228', '#f0c03e', '#ffe06e']
        : ['#3d2b12', '#7d591c', '#bf8a2a', '#e6b83e', '#fae06c'],
      shrub: isMoon
        ? ['#291b1c', '#543228', '#854e32', '#b37444']
        : ['#3d1f16', '#7d3b22', '#bd612e', '#e89542'],
      flowers: isMoon
        ? ['#d9a868', '#c77c64', '#e0d2a8', '#b88296']
        : ['#ffad33', '#eb5e38', '#fff0b8', '#d96b43'],
    };
  } else {
    // Winter: crisp snow-blanketed meadow, frosted pines, silver-frosted oaks & cozy hearth glow!
    const winterPathStyles = isMoon
      ? {
          'warm-sand': { edge: '#465c72', base: '#6b8298', light: '#8ea6ba', speck: '#394c60', stone: '#5a7086' },
          'river-gravel': { edge: '#3f566c', base: '#657c92', light: '#89a0b4', speck: '#334658', stone: '#546b80' },
          flagstone: { edge: '#42596e', base: '#687f94', light: '#8ba2b6', speck: '#35495c', stone: '#576e84' },
          'red-clay': { edge: '#54586a', base: '#7a7886', light: '#9c9aa6', speck: '#444656', stone: '#686878' },
        }
      : {
          'warm-sand': { edge: '#96adc2', base: '#c9d7e3', light: '#e8f1f8', speck: '#7e96ad', stone: '#b2c4d4' },
          'river-gravel': { edge: '#8ca4ba', base: '#c2d2e0', light: '#e4eef6', speck: '#758ea6', stone: '#aabed0' },
          flagstone: { edge: '#8fa4b8', base: '#c6d4e0', light: '#e6eff7', speck: '#788fa4', stone: '#b0c2d2' },
          'red-clay': { edge: '#a69ca0', base: '#d2c8ca', light: '#ece6e8', speck: '#8f8488', stone: '#beb4b8' },
        };

    out = {
      ...base,
      season: 'winter',
      snowy: true,
      bgOuter: isMoon ? '#1c2d40' : isGold ? '#b8c4d4' : '#b8d0e4',
      meadowTop: isMoon ? '#7592ad' : isGold ? '#f5eae2' : '#f0f7fc',
      meadowMid: isMoon ? '#5c7996' : isGold ? '#e3d8d6' : '#dceaf4',
      meadowDeep: isMoon ? '#405a76' : isGold ? '#b8bcc8' : '#b4cde0',
      meadowSun: isMoon ? '#8eaac4' : isGold ? '#fff6ee' : '#ffffff',
      meadowShade: isMoon ? '#334964' : isGold ? '#9aa4b8' : '#96b4cc',
      orchardFloor: isMoon ? '#64819e' : isGold ? '#ebe0dc' : '#e4f0f8',
      orchardStrip: isMoon ? '#506c88' : isGold ? '#d2cad0' : '#c8dceb',

      pathEdge: winterPathStyles['warm-sand'].edge,
      pathBase: winterPathStyles['warm-sand'].base,
      pathLight: winterPathStyles['warm-sand'].light,
      pathSpeck: winterPathStyles['warm-sand'].speck,
      pathStyles: winterPathStyles,

      bankEarth: isMoon ? '#364d64' : '#7e96ad',
      bankLip: isMoon ? '#243a52' : '#58748f',
      bankSand: isMoon ? '#6c96b2' : '#bce0f0',
      waterShallow: isMoon ? '#4b7fa0' : '#8fd0e8',
      waterMid: isMoon ? '#315d7d' : '#5ba0c2',
      waterDeep: isMoon ? '#1f415e' : '#38769c',
      waterReflect: isMoon ? 'rgba(20, 40, 62, 0.36)' : 'rgba(62, 108, 138, 0.22)',
      stoneMoss: isMoon ? '#7b99b2' : '#d6e6f2',
      lilyPad: isMoon
        ? ['#244254', '#3f697d', '#7da2b4']
        : ['#366478', '#5e92a6', '#a4cad8'],
      lilyBloom: '#eef7fc',

      // Frost-dusted evergreen pines + silvery-frosted winter oaks, willows & apple trees
      oak: isMoon
        ? ['#1b2c3d', '#334d64', '#587791', '#8ba8bf', '#bfd4e4']
        : isGold
        ? ['#2e3848', '#526278', '#8899ad', '#c8cfd8', '#f7f2ec']
        : ['#243848', '#456075', '#7b99b0', '#bdd3e3', '#eef6fc'],
      apple: isMoon
        ? ['#1d2e3f', '#385269', '#5f7e98', '#92aec5', '#c8dce9']
        : isGold
        ? ['#303a4a', '#59697e', '#8fa0b3', '#cdd4dc', '#faf5ef']
        : ['#283b4a', '#4d687d', '#84a2b8', '#c4d9e8', '#f2f8fc'],
      willow: isMoon
        ? ['#1b3140', '#335568', '#588296', '#8ab2c2', '#bdd8e4']
        : isGold
        ? ['#2b3e4a', '#4e6c7a', '#82a2ae', '#c0d2d8', '#f2f6f4']
        : ['#223a48', '#426678', '#759eb0', '#b5d4e0', '#eaf5fa'],
      pine: isMoon
        ? ['#122634', '#214254', '#39687a', '#6d99a8', '#b8d4e0']
        : isGold
        ? ['#19333c', '#2b555c', '#4b8282', '#9fc2c2', '#f2efe8']
        : ['#143038', '#245259', '#427d7e', '#94c2c8', '#e6f3f8'],
      shrub: isMoon
        ? ['#1b2e3e', '#345166', '#61849c', '#a2bfd2']
        : ['#243b4a', '#48687c', '#84a7bc', '#dcecf6'],
      apples: ['#d63a36', '#eb5e48', '#f7f4eb'], // festive red winter berries & snow puffs
      flowers: ['#e8f4fc', '#b4d8f2', '#d94848', '#ffe49e'],

      // Cozy glowing winter cottage windows even during crisp snowy daylight!
      glass: isMoon ? '#f5cc74' : isGold ? '#f2c468' : '#f0ca72',
      glassHighlight: '#fff6d6',
      emissiveStrength: Math.max(base.emissiveStrength, 0.28),
      ink: isMoon ? '#142436' : '#1f3346',
      shadow: isMoon ? 'rgba(14, 28, 48, 0.42)' : 'rgba(56, 86, 118, 0.24)',
      ao: isMoon ? 'rgba(12, 24, 42, 0.52)' : 'rgba(42, 68, 98, 0.32)',
      sunWash: isMoon ? 'rgba(140, 190, 235, 0.08)' : isGold ? 'rgba(255, 210, 170, 0.14)' : 'rgba(218, 240, 255, 0.08)',
    };
  }

  // Carry a little of the neighbouring season through leaves and reflections.
  // Keep the cached meadow base, roof snow and bloom dates independent of this tint.
  if (step !== 4) {
    const neighbour = SEASONS[(SEASONS.indexOf(s) + (step < 4 ? 3 : 1)) % 4];
    const toward = getSeasonalPalette(l, neighbour, { blossomActive: false });
    const amount = Math.abs(step - 4) * 0.075;
    for (const kind of ['oak', 'apple', 'willow', 'pine', 'shrub']) {
      if (kind === 'apple' && out.springBlossoms) continue;
      out[kind] = out[kind].map((color, i) => blendHex(color, toward[kind][i], amount));
    }
    for (const tone of ['waterShallow', 'waterMid', 'waterDeep']) {
      out[tone] = blendHex(out[tone], toward[tone], amount);
    }
  }
  // Blossom and snow swatches decorate the crown, never the actual harvest.
  if (out.springBlossoms || out.snowy) out.harvestApples = base.apples;
  seasonalPaletteCache.set(key, out);
  return out;
}

// Body and accent on small goods, shared between the working hand and counter.
const GOODS_COLORS = {
  honey: ['#ebb038', '#faf0d7'],
  milk: ['#d4e0e6', '#fff9e6'],
  eggs: ['#fcf5e6', '#ebd0a8'],
  flour: ['#f5eedc', '#a67638'],
  wool: ['#f6f0e2', '#e6dccc'],
  sweater: ['#c44e4e', '#e0766c'],
  wine: ['#791e42', '#daae48'],
  cider: ['#ce7233', '#ffe1a4'],
  sunleaf: ['#55a86a', '#85cf52'],
  fish: ['#78c0da', '#5aa2c0'],
};

export function harvestColors(pal, kind) {
  const c = pal.crops;
  switch (kind) {
    case 'apples': return pal.harvestApples || pal.apples;
    case 'produce': return [c.cabbage[1], c.carrotOrange, c.pumpkin[1]];
    case 'pumpkins': return [c.pumpkin[1], c.pumpkin[2]];
    case 'grapes': return [c.grape[1], c.grape[2]];
    case 'mushrooms': return [c.mushroomRed[1], c.mushroomGold[1], c.mushroomGlow[1]];
    case 'flowers': return [c.poppy[1], c.lavender[1], c.sunflower[1], c.daisy[1]];
    case 'hay': return [c.hay[2], c.hay[0]];
    default: return GOODS_COLORS[kind];
  }
}

export function shadeHex(hex, factor) {
  const num = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, Math.round(((num >> 16) & 255) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((num >> 8) & 255) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((num & 255) * factor)));
  return `rgb(${r},${g},${b})`;
}
