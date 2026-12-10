import { normalizeSeed, randomSeedString } from './core/prng.js';
import { createIllustratedViewport, worldToCameraSpace } from './core/camera.js';
import {
  ODD_CROP_EVENTS,
  ODD_CROP_EVENT_IDS,
  evaluateLightingAtHour,
  evaluateTemperatureAtHour,
  evaluateWeatherAtHour,
  formatDayOfYear,
  formatHour12,
  generateFarmAlmanac,
  getFarmNowMoment,
  getFarmerBirthday,
  getOrCreateFarmBirth,
  getTodayDayAndHour,
  isNewYearsRolloverHour,
  isWeatherAllowedInSeason,
  resetFarmBirth,
  sanitizeWeatherForSeason,
  saveFarmBirth,
} from './core/almanac.js?v=37';
import {
  computeCrewPayroll,
  computeYearToDateEconomy,
  createFarmEconomyRuntime,
  evaluateEconomicModifiers,
  evaluateParcelCrewProfile,
  getNextPaydayInfo,
  getSavedYearRollNonce,
  incrementYearRollNonce,
  isPaydayDay,
} from './core/economy.js?v=28';
import { createFarmRelationshipGraph } from './core/relationships.js?v=14';
import {
  isFarmFeedPinnedByDefault,
  mergeFarmFeedEntries,
  pushFarmDiaryEntry,
  setFarmFeedPinnedPreference,
  clearFarmDiary,
} from './core/farmDiary.js?v=1';
import { connectFarmWorldSync } from './core/worldSync.js?v=12';
import { getAsset } from './catalog/assets.js?v=36';
import { generateParcel } from './generator/parcel.js?v=65';
import { renderIllustratedView } from './render/illustratedRenderer.js?v=179';
import {
  getActiveCampfirePos,
  getActiveCiderStandPos,
  getActivePieBakerPos,
  getFollowableEventGuests,
} from './render/events.js?v=54';
import {
  ARTAZEN_FARMERS,
  applyLiveFarmerSync,
  evaluateParcelFarmers,
  exportFarmerSimSnapshot,
  findBirthdayGatheringSpot,
  findFishingSpot,
  findLoversPicnicSpot,
  findRiversideBench,
  getActiveIceFishingHole,
  getActivePetCuddles,
  isFishingBreakActive,
  isIceSkatingActive,
  isNightSleepHour,
  findCottagePorchSeats,
  findGreenhouseSmokeSpots,
  peekFarmerSimLastTime,
  restoreFarmerSimSnapshot,
  resyncFarmerSimClock,
} from './render/farmers.js?v=125';
import {
  applyLivePetSync,
  applyRemoteParcelPetPoops,
  evaluateParcelBarnAnimals,
  evaluateParcelPets,
  exportParcelPetPoops,
  exportPetSimSnapshot,
  getParcelPetPoops,
  resyncPetSimClock,
} from './render/fauna.js?v=59';
import {
  applyLiveVillagerSync,
  evaluateParcelVillagers,
  exportVillagerSimSnapshot,
  getActiveSquareDancers,
  getActiveVillagerPetCuddles,
  getActiveVillagerPicnics,
  getLastWavingVillagerHints,
} from './render/villagers.js?v=30';
import { evaluateNightBurglar } from './render/burglar.js?v=5';
import { renderOverheadPlan } from './render/planRenderer.js?v=2';
import { preloadAssetSprites } from './render/sprites.js?v=26';
import { extractParcelTraits } from './studio/traits.js?v=39';
import {
  buildSolarBarGradient,
  createAlmanacGridController,
  describeAlmanacMoment,
  renderHourlyWeatherStrip,
} from './studio/almanacUi.js?v=31';
import {
  SHOWCASE_GALLERY_SEEDS,
  createGalleryController,
  deleteUserFarm,
  ensureCreatedSeed,
  isSeedPinned,
  isUserManagedFarm,
  togglePinnedSeed,
} from './studio/gallery.js?v=23';
import {
  WORKBENCH_GROUPS,
  WORKBENCH_EXPERIMENTS,
  getWorkbenchItem,
  getWorkbenchAssetDef,
  renderAssetWorkbench,
} from './studio/workbench.js?v=79';
import {
  exportClean4K,
  exportCollectorPrint4K,
  exportOverheadBlueprint,
  exportWorkbenchSpecimen,
} from './studio/exporter.js?v=50';

const elTitle = document.getElementById('farm-title');
const elMeta = document.getElementById('farm-meta');
const elBtnBrandHome = document.getElementById('btn-brand-home');
const elBtnPinFarm = document.getElementById('btn-pin-farm');
const elBtnDeleteFarm = document.getElementById('btn-delete-farm');
const elBtnBackToFarm = document.getElementById('btn-back-to-farm');
const elGalleryStyleGroup = document.getElementById('gallery-style-group');
const elBtnGalPixel = document.getElementById('btn-gal-pixel');
const elChkGalPixel = document.getElementById('chk-gal-pixel');
const elBtnViewGallery = document.getElementById('btn-view-gallery');
const elPanelGallery = document.getElementById('panel-gallery');
const elSeedInput = document.getElementById('seed-input');
const elSeedForm = document.getElementById('seed-form');
const elBtnNew = document.getElementById('btn-new');
const elBtnDay = document.getElementById('btn-day');
const elBtnGolden = document.getElementById('btn-golden');
const elBtnMoonlit = document.getElementById('btn-moonlit');
const elBtnPixelArt = document.getElementById('btn-pixel-art');
const elChkPixelArt = document.getElementById('chk-pixel-art');
const elBtnViewIllustrated = document.getElementById('btn-view-illustrated');
const elBtnViewSplit = document.getElementById('btn-view-split');
const elBtnViewPlan = document.getElementById('btn-view-plan');
const elBtnViewWorkbench = document.getElementById('btn-view-workbench');
const elBtnTestSkate = document.getElementById('btn-test-skate');
const elBtnTestIceFish = document.getElementById('btn-test-ice-fish');
const elBtnTestFish = document.getElementById('btn-test-fish');
const elBtnTestSquareDance = document.getElementById('btn-test-square-dance');
const elBtnTestSquareRomance = document.getElementById('btn-test-square-romance');
const elBtnTestCampfire = document.getElementById('btn-test-campfire');
const elBtnTestBirthday = document.getElementById('btn-test-birthday');
const elBtnTestLoversBouquet = document.getElementById('btn-test-lovers-bouquet');
const elBtnTestLoversPicnic = document.getElementById('btn-test-lovers-picnic');
const elBtnTestLoversStargaze = document.getElementById('btn-test-lovers-stargaze');
const elBtnTestNightcap = document.getElementById('btn-test-nightcap');
const elBtnTestSmokeCircle = document.getElementById('btn-test-smoke-circle');
const elBtnTestStand = document.getElementById('btn-test-stand');
const elBtnTestCropEvent = document.getElementById('btn-test-crop-event');
const elBtnTestNewYear = document.getElementById('btn-test-newyear');
const elBtnExportMenu = document.getElementById('btn-export-menu');
const elExportMenu = document.getElementById('export-menu');
const elBtnExportClean = document.getElementById('btn-export-clean');
const elBtnExportPrint = document.getElementById('btn-export-print');
const elBtnExportPlan = document.getElementById('btn-export-plan');
const elBtnExportAsset = document.getElementById('btn-export-asset');
const elBtnCopyLink = document.getElementById('btn-copy-link');
const elValidationPill = document.getElementById('validation-pill');
const elStage = document.getElementById('stage');
const canvasIllustrated = document.getElementById('canvas-illustrated');
const canvasPlan = document.getElementById('canvas-plan');
const canvasWorkbench = document.getElementById('canvas-workbench');
const fixtureChips = Array.from(document.querySelectorAll('.chip[data-seed]'));

// Farm Details & Atlas Traits elements (inside unified Farm tab)
const elPlaqueSeed = document.getElementById('plaque-seed');
const elPlaqueTitle = document.getElementById('plaque-title');
const elPlaqueGrid = document.getElementById('plaque-grid');
const elPlaqueDims = document.getElementById('plaque-dims');

// Workbench elements
const elWbCatalog = document.getElementById('wb-catalog');
const elWbHeadingGroup = document.getElementById('wb-heading-group');
const elWbBtnSpin = document.getElementById('wb-btn-spin');
const elWbVariantWrap = document.getElementById('wb-variant-wrap');
const elWbVariantGroup = document.getElementById('wb-variant-group');
const elWbZoomGroup = document.getElementById('wb-zoom-group');
const elWbSeasonGroup = document.getElementById('wb-season-group');
const elWbBtnPixel = document.getElementById('wb-btn-pixel');
const elWbBtnGrid = document.getElementById('wb-btn-grid');
const elWbBtnGuides = document.getElementById('wb-btn-guides');
const elWbSpecBar = document.getElementById('wb-spec-bar');
const elEnvSeasonGroup = document.getElementById('env-season-group');
const elEnvWeatherGroup = document.getElementById('env-weather-group');
const elBtnWeatherBlossoms = document.getElementById('btn-weather-blossoms');
const elBtnAlmanac = document.getElementById('btn-almanac');
const elAlmanacDrawer = document.getElementById('almanac-drawer');
const elAlmClimateBadge = document.getElementById('alm-climate-badge');
const elAlmSeasonPills = document.getElementById('alm-season-pills');
const elBtnAlmYearPrev = document.getElementById('btn-alm-year-prev');
const elBtnAlmYearNext = document.getElementById('btn-alm-year-next');
const elAlmYearLabel = document.getElementById('alm-year-label');
const elBtnAlmTabCal = document.getElementById('btn-alm-tab-cal');
const elBtnAlmTabFarmers = document.getElementById('btn-alm-tab-farmers');
const elBtnAlmTabWallet = document.getElementById('btn-alm-tab-wallet');
const elBtnAlmTabFarm = document.getElementById('btn-alm-tab-farm');
const elBtnAlmTabTest = document.getElementById('btn-alm-tab-test');
const elAlmWalletPillBal = document.getElementById('alm-wallet-pill-bal');
const elAlmViewCalendar = document.getElementById('alm-view-calendar');
const elAlmViewFarmers = document.getElementById('alm-view-farmers');
const elAlmViewWallet = document.getElementById('alm-view-wallet');
const elAlmViewFarm = document.getElementById('alm-view-farm');
const elAlmViewTest = document.getElementById('alm-view-test');
const elFarmersCrewTitle = document.getElementById('farmers-crew-title');
const elFarmersCrewSub = document.getElementById('farmers-crew-sub');
const elFarmersSplitGrid = document.getElementById('farmers-split-grid');
const elLiveGossipDock = document.getElementById('live-gossip-dock');
const elLiveGossipPills = document.getElementById('live-gossip-pills');
const elLiveGossipList = document.getElementById('live-gossip-list');
const elBtnLiveGossipClose = document.getElementById('btn-live-gossip-close');
const elBtnPinGossipFarm = document.getElementById('btn-pin-gossip-farm');
const elFarmCompassWrap = document.getElementById('farm-compass-wrap');
const elFarmLocCoords = document.getElementById('farm-loc-coords');
const elFarmLocMeta = document.getElementById('farm-loc-meta');
const elBtnDockFollow = document.getElementById('btn-dock-follow');
const elBtnMoreGallery = document.getElementById('btn-more-gallery');
const elFarmerFocusCard = document.getElementById('farmer-focus-card');
const elFarmerSummaryFloat = document.getElementById('farmer-summary-float');
const elAlmWxIcon = document.getElementById('alm-wx-icon');
const elAlmWxTitle = document.getElementById('alm-wx-title');
const elAlmWxSub = document.getElementById('alm-wx-sub');
const elAlmRolloverBar = document.getElementById('alm-rollover-bar');
const elAlmRolloverStatus = document.getElementById('alm-rollover-status');
const elBtnAlmRerollYear = document.getElementById('btn-alm-reroll-year');
const elWalletBalance = document.getElementById('wallet-balance');
const elWalletYtdSub = document.getElementById('wallet-ytd-sub');
const elWalletPayday = document.getElementById('wallet-payday');
const elWalletPaydaySub = document.getElementById('wallet-payday-sub');
const elWalletToday = document.getElementById('wallet-today');
const elWalletAvgSub = document.getElementById('wallet-avg-sub');
const elWalletMult = document.getElementById('wallet-mult');
const elWalletMultSub = document.getElementById('wallet-mult-sub');
const elWalletFates = document.getElementById('wallet-fates');
const elWalletProjSub = document.getElementById('wallet-proj-sub');
const elWalletGoodsList = document.getElementById('wallet-goods-list');
const elWalletLogList = document.getElementById('wallet-log-list');
const elWalletCrewList = document.getElementById('wallet-crew-list');
const elFarmGossipPills = document.getElementById('farm-gossip-pills');
const elFarmGossipList = document.getElementById('farm-gossip-list');
const elBtnWalletShuffleMoods = document.getElementById('btn-wallet-shuffle-moods');
const elBtnTestPayday = document.getElementById('btn-test-payday');
const elBtnTestCoupleBench = document.getElementById('btn-test-couple-bench');
const elBtnTestKiss = document.getElementById('btn-test-kiss');
const elBtnTestHeartbreak = document.getElementById('btn-test-heartbreak');
const elTestDaySlider = document.getElementById('test-day-slider');
const elTestDayLabel = document.getElementById('test-day-label');
const elBtnTestDayJump = document.getElementById('btn-test-day-jump');
const elWalletModPill = document.getElementById('wallet-mod-pill');
const elBtnWalletFocusStand = document.getElementById('btn-wallet-focus-stand');
const elBtnAlmToday = document.getElementById('btn-alm-today');
const elBtnAlmPlay = document.getElementById('btn-alm-play');
const elBtnAlmClose = document.getElementById('btn-alm-close');
const canvasAlmanac = document.getElementById('canvas-almanac');
const elAlmEvTabs = document.getElementById('alm-ev-tabs');
const elAlmEventsBar = document.getElementById('alm-events-bar');
const elAlmDateTitle = document.getElementById('alm-date-title');
const elAlmDateSub = document.getElementById('alm-date-sub');
const elAlmDaySummary = document.getElementById('alm-day-summary');
const canvasSolarWeather = document.getElementById('canvas-solar-weather');
const elAlmWxSolarBar = document.getElementById('alm-wx-solar-bar');
const elAlmWxSolarNeedle = document.getElementById('alm-wx-solar-needle');
const elAlmSolarTrack = document.getElementById('alm-solar-track');
const elAlmHourSlider = document.getElementById('alm-hour-slider');
const elAlmSolarMeta = document.getElementById('alm-solar-meta');
const elCamZoomGroup = document.getElementById('cam-zoom-group');
const elBtnCamFollow = document.getElementById('btn-cam-follow');
const elToast = document.getElementById('toast');
const elDatePill = document.getElementById('almanac-date-pill');
const elDatePillSeal = document.getElementById('date-pill-seal');
const elDatePillKicker = document.getElementById('date-pill-kicker');
const elDatePillMain = document.getElementById('date-pill-main');
const elDatePillSub = document.getElementById('date-pill-sub');
const elFarmViewportHud = document.getElementById('farm-viewport-hud');
const elBtnVpZoomIn = document.getElementById('btn-vp-zoom-in');
const elBtnVpZoomOut = document.getElementById('btn-vp-zoom-out');
const elBtnVpZoomReset = document.getElementById('btn-vp-zoom-reset');
const elBtnVpFullscreen = document.getElementById('btn-vp-fullscreen');
let isFullscreenMode = false;

const hashParams = new URLSearchParams(location.hash.slice(1));
const initialToday = getTodayDayAndHour();
const hasExplicitHashSeed = hashParams.has('seed') && Boolean(hashParams.get('seed').trim());
const hasExplicitHashView = ['gallery', 'illustrated', 'split', 'plan', 'workbench'].includes(hashParams.get('view'));
let currentSeed = normalizeSeed(hashParams.get('seed') || 'WILLOW-07');
const hasExplicitHashLight = ['day', 'golden', 'moonlit'].includes(hashParams.get('light'));
const hasExplicitHashSeason = ['spring', 'summer', 'autumn', 'winter'].includes(hashParams.get('season'));
const hasExplicitHashWeather = ['clear', 'rain', 'storm', 'blossoms', 'snow', 'blizzard'].includes(hashParams.get('weather'));
const hasExplicitManualAtmosphere =
  hasExplicitHashLight || hasExplicitHashSeason || hasExplicitHashWeather;

let lighting = hasExplicitHashLight ? hashParams.get('light') : 'day';
let season = hasExplicitHashSeason ? hashParams.get('season') : 'summer';
let weather = sanitizeWeatherForSeason(
  season,
  hasExplicitHashWeather ? hashParams.get('weather') : 'clear'
);
// Default to the Living Farm Gallery Home Page when landing without a specific seed/view link!
let viewMode = hasExplicitHashView
  ? hashParams.get('view')
  : hasExplicitHashSeed
  ? 'illustrated'
  : 'gallery';
let showTraits = hashParams.get('traits') === '1';
let pixelArt = hashParams.get('pixel') === '1';
const lowPoly3D = true;
const lightingFade = {
  from: null,
  to: lighting,
  startMs: 0,
  durationMs: 720,
};
function transitionLightingTo(nextLight, { animate = true } = {}) {
  const prev = lighting;
  lighting = nextLight;
  if (animate && prev && nextLight && prev !== nextLight && viewMode !== 'gallery') {
    lightingFade.from = prev;
    lightingFade.to = nextLight;
    lightingFade.startMs = performance.now();
  } else {
    lightingFade.from = null;
    lightingFade.to = nextLight;
    lightingFade.startMs = 0;
  }
}
function getLightingFadeState(nowMs = performance.now()) {
  if (!lightingFade.from || lightingFade.from === lighting || !lightingFade.startMs) {
    return { lightingFrom: null, lightingBlend: 1 };
  }
  const raw = (nowMs - lightingFade.startMs) / lightingFade.durationMs;
  if (raw >= 1) {
    lightingFade.from = null;
    return { lightingFrom: null, lightingBlend: 1 };
  }
  const clamped = Math.max(0, Math.min(1, raw));
  const eased = clamped * clamped * (3 - 2 * clamped);
  return { lightingFrom: lightingFade.from, lightingBlend: eased };
}
let forceSkating = false;
let forceFishing = false;
let forceIceFishing = false;
let forceSquareDance = false;
let forceSquareRomance = false;
let forceCampfire = false;
let forceBirthday = false;
let forceLoversBouquet = false;
let forceLoversPicnic = false;
let forceStargaze = false;
let forceNightcap = false;
let forceSmokeCircle = false;
let forceBench = false;
let forceCoupleBench = false;
let forceDrama = null;
let forcePetCuddle = false;
let moodNonce = 0;
let floraTrial = null;
const farmerPetBoostUntil = new Map();
const farmerBenchBoostUntil = new Map();
const lastPetCuddleSeen = new Map();
const lastBenchRelaxSeen = new Map();

const parsedHashDay = Number(hashParams.get('day'));
const parsedHashHour = Number(hashParams.get('hour'));
const hasExplicitHashDay =
  hashParams.has('day') && Number.isFinite(parsedHashDay) && parsedHashDay >= 1 && parsedHashDay <= 365;
const hasExplicitHashHour =
  hashParams.has('hour') && Number.isFinite(parsedHashHour) && parsedHashHour >= 0 && parsedHashHour < 24;
// Unless URL explicitly fixes a day/hour or manual atmosphere, every farm opens at its OWN live local Today!
const wantsFarmLiveNow =
  !hasExplicitHashDay && !hasExplicitHashHour && !hasExplicitManualAtmosphere;

const almanacState = {
  open: hashParams.get('almanac') === '1',
  tab: 'calendar', // 'calendar' | 'wallet'
  driven: hasExplicitHashDay || hashParams.get('almanac') === '1' || wantsFarmLiveNow,
  liveNow: wantsFarmLiveNow,
  year: new Date().getUTCFullYear(),
  rerollNonce: 0,
  dayOfYear: hasExplicitHashDay ? Math.round(parsedHashDay) : initialToday.dayOfYear,
  hour: hasExplicitHashHour
    ? Math.round(parsedHashHour * 4) / 4
    : Math.round(initialToday.hour * 4) / 4,
  hoverDay: null,
  inspectDay: null,
  testDayJumpEnabled: false,
  eventFilter: 'all',
  playing: false,
  lastPlayMs: 0,
  playAccum: 0,
};
let currentAlmanac = null;
let currentFarmBirth = null;
let activePhenology = null;
let activeEvent = null;
let economyRuntime = null;
let lastRenderedWalletVersion = -1;
let testCropCycleIdx = -1;

// Interactive Illustrated Camera state (locked 40°/30° ortho, smooth pan & zoom + Follow Character!)
const camState = {
  zoom: 1,
  targetZoom: 1,
  panU: 0,
  panV: 0,
  targetPanU: 0,
  targetPanV: 0,
  followFarmer: false,
  followKind: 'farmer', // 'farmer' | 'pet' | 'villager' | 'guest'
  followIdx: -1,
  followKey: null,
  dragging: false,
  lastClientX: 0,
  lastClientY: 0,
  inertiaVelU: 0,
  inertiaVelV: 0,
  lastInertiaMs: 0,
};

// Dynamic DPR scaling controller: caps DPR cleanly & smoothly steps down during rapid pan/zoom
// or sustained slow frames so zooming & browsing stay buttery 60fps across laptops & mobile!
const adaptiveDprState = {
  scale: 1,
  frameMsEma: 16.6,
  lastTickMs: 0,
  lastInteractMs: 0,
};

function noteCameraInteraction(nowMs = performance.now()) {
  adaptiveDprState.lastInteractMs = nowMs;
}

function getBaseCanvasDpr() {
  const raw = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  const isTouchNarrow = typeof window !== 'undefined' && window.innerWidth <= 768;
  return Math.min(raw, isTouchNarrow ? 1.75 : 2.0);
}

function updateAdaptiveDpr(nowMs) {
  if (adaptiveDprState.lastTickMs > 0) {
    const frameMs = Math.min(100, Math.max(4, nowMs - adaptiveDprState.lastTickMs));
    adaptiveDprState.frameMsEma = adaptiveDprState.frameMsEma * 0.88 + frameMs * 0.12;
  }
  adaptiveDprState.lastTickMs = nowMs;

  const base = getBaseCanvasDpr();
  const isTouchNarrow = typeof window !== 'undefined' && window.innerWidth <= 768;
  const floorScale = isTouchNarrow ? Math.min(1, 1.0 / base) : Math.min(1, 1.15 / base);
  const interacting = camState.dragging || nowMs - adaptiveDprState.lastInteractMs < 240;

  let targetScale = 1;
  if (interacting && base > 1.25) {
    targetScale = Math.max(floorScale, 0.78);
  } else if (adaptiveDprState.frameMsEma > 26) {
    targetScale = Math.max(floorScale, adaptiveDprState.scale - 0.08);
  } else if (adaptiveDprState.frameMsEma < 18.5 && !interacting) {
    targetScale = Math.min(1, adaptiveDprState.scale + 0.06);
  } else {
    targetScale = adaptiveDprState.scale;
  }
  adaptiveDprState.scale += (targetScale - adaptiveDprState.scale) * 0.25;
}

function getEffectiveCanvasDpr() {
  const base = getBaseCanvasDpr();
  const d = base * adaptiveDprState.scale;
  // Quantize to 0.125 increments to avoid resizing the backing canvas every single frame!
  return Math.max(1, Math.round(d * 8) / 8);
}

// Workbench state
const wbState = {
  assetId: getWorkbenchItem(hashParams.get('asset') || 'cottage_timber').id,
  headingDeg: 0,
  spin: false,
  variant: 0,
  zoom: 1,
  panX: 0,
  panY: 0,
  dragging: false,
  lastClientX: 0,
  lastClientY: 0,
  showGrid: true,
  showGuides: true,
  pixelArt,
  lowPoly3D,
};

let currentParcel = null;
let relationshipGraph = null;
const farmerLoveBoostUntil = new Map();
const farmerBirthdayBoostUntil = new Map();
const farmerBouquetBoostUntil = new Map();
const farmerPicnicBoostUntil = new Map();
const farmerStargazeBoostUntil = new Map();
const farmerPieBoostUntil = new Map();
const farmerCiderBoostUntil = new Map();
const farmerHeartbreakUntil = new Map();
const farmerUneasyUntil = new Map();
const farmerComfortBoostUntil = new Map();
const farmerPoopPenaltyUntil = new Map();
const lastPoopStepSeen = new Map();
const lastPieGiftSeen = new Map();
const lastCiderGiftSeen = new Map();
let lastSocialSeqSeen = -1;
let lastVisitorGreetSeqSeen = -1;
let lastBenchDateSeqSeen = -1;
let selectedFarmerIdx = -1;
let selectedCharacter = null; // { kind: 'farmer' | 'pet' | 'villager' | 'guest', idx?: number, key?: string }
let focusedFarmerIdx = -1; // Farmers hub card highlight / floating summary idx
let farmerSummaryOpen = false;
let hoveredCharacter = null;
let liveGossipPinned = isFarmFeedPinnedByDefault();
let lastDancePartyDayKey = '';

function setSelectedCharacter(next) {
  selectedCharacter = next || null;
  selectedFarmerIdx = selectedCharacter && selectedCharacter.kind === 'farmer' ? selectedCharacter.idx : -1;
  if (!selectedCharacter || selectedCharacter.kind !== 'farmer') {
    closeFarmerSummaryFloat();
  } else if (farmerSummaryOpen) {
    focusedFarmerIdx = selectedCharacter.idx;
    renderFarmerSummaryFloat();
  }
}
// Continuous progressive wall-clock simulation time so reloading the page resumes every farmer,
// pet, barn animal & Santa right where they left off (plus real elapsed time) with 60fps smoothness!
// Continuous progressive epoch simulation time (NO `% 86400` page-load wrap!) so every device
// on Earth shares the exact same `worldTimeSec` for villagers, pets, livestock, ducks & lantern cycles!
const WORLD_SIM_EPOCH_MS = Date.UTC(2026, 0, 1, 0, 0, 0);
const PAGE_LOAD_WALL_SEC = (Date.now() - WORLD_SIM_EPOCH_MS) * 0.001;
const PAGE_LOAD_PERF_MS = performance.now();
let activeWorldSync = null;
let worldSyncHydrated = false;
let farmOpenedPerfMs = 0;
let lastSyncRelVersion = -1;
let lastSyncEconVersion = -1;
const elWorldSyncPill = typeof document !== 'undefined' ? document.getElementById('world-sync-pill') : null;

function updateWorldSyncPill(status = null) {
  if (!elWorldSyncPill) return;
  if (!status || !status.connected) {
    elWorldSyncPill.hidden = true;
    return;
  }
  const n = Math.max(1, Number(status.viewerCount || 1));
  elWorldSyncPill.textContent = n > 1 ? `Live · ${n} watching` : 'Live';
  elWorldSyncPill.hidden = false;
}

let currentWeatherMicro = null;

function ensureWeatherMicroForSeed(seed) {
  if (currentWeatherMicro && currentWeatherMicro.seed === seed) return currentWeatherMicro;
  let h = 2166136261 >>> 0;
  const str = String(seed || 'WILLOW-07');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  currentWeatherMicro = {
    seed: str,
    gustSeed: ((h % 10000) / 10000) * 62.8318,
    gustBias: 0,
    weather,
    season,
    lighting,
    updatedAtMs: Date.now(),
  };
  return currentWeatherMicro;
}

function buildGlobalCheckpointPayload() {
  if (!currentParcel || !economyRuntime) return null;
  const micro = ensureWeatherMicroForSeed(currentParcel.seed);
  micro.weather = weather;
  micro.season = season;
  micro.lighting = lighting;
  micro.updatedAtMs = Date.now();
  return {
    farmBirth: currentFarmBirth || null,
    economy: economyRuntime.exportState(),
    relationships: relationshipGraph ? relationshipGraph.exportState() : null,
    farmerSim: exportFarmerSimSnapshot(currentParcel),
    petSim: exportPetSimSnapshot(currentParcel),
    villagerSim: exportVillagerSimSnapshot(currentParcel),
    weatherMicro: {
      seed: micro.seed,
      gustSeed: micro.gustSeed,
      gustBias: micro.gustBias,
      weather: micro.weather,
      season: micro.season,
      lighting: micro.lighting,
    },
    poops: exportParcelPetPoops(currentParcel),
  };
}

function attachGlobalFarmSync(parcel) {
  if (activeWorldSync) {
    activeWorldSync.disconnect();
    activeWorldSync = null;
  }
  stopLeaderBackgroundTick();
  updateWorldSyncPill(null);
  worldSyncHydrated = false;
  farmOpenedPerfMs = performance.now();
  if (!parcel?.seed) return;
  lastSyncEconVersion = -1;
  lastSyncRelVersion = -1;
  let wasWorldSyncLeader = false;
  activeWorldSync = connectFarmWorldSync(parcel.seed, {
    onStatus(st) {
      updateWorldSyncPill(st);
      syncLeaderBackgroundTick();
      // Rising-edge leader: push a fresh checkpoint so the handoff doesn't leave followers on stale poses.
      if (st?.connected && st.isLeader && !wasWorldSyncLeader && currentParcel?.seed === parcel.seed) {
        const payload = buildGlobalCheckpointPayload();
        if (payload) activeWorldSync.sendCheckpoint(payload, { force: true });
      }
      wasWorldSyncLeader = Boolean(st?.isLeader);
    },
    onRemoteState(remote, meta = {}) {
      if (!currentParcel || currentParcel.seed !== parcel.seed || !remote) return;
      if (meta.isWelcome) worldSyncHydrated = true;
      const serverNowMs = meta.serverNowMs || Date.now();
      // Align farmBirth & live calendar moment globally across localhost, GitHub Pages & all phones!
      if (remote.farmBirth && remote.farmBirth.seed === parcel.seed) {
        const birthChanged =
          !currentFarmBirth ||
          currentFarmBirth.bornAtRealMs !== remote.farmBirth.bornAtRealMs ||
          currentFarmBirth.startYear !== remote.farmBirth.startYear ||
          currentFarmBirth.startDayOfYear !== remote.farmBirth.startDayOfYear ||
          Math.abs((currentFarmBirth.startHour ?? 0) - (remote.farmBirth.startHour ?? 0)) > 0.01;
        if (birthChanged) {
          currentFarmBirth = { ...remote.farmBirth };
          saveFarmBirth(currentFarmBirth);
        }
        if ((birthChanged || meta.isWelcome) && almanacState.liveNow && currentAlmanac) {
          const syncedNow = getFarmNowMoment(currentAlmanac, new Date(serverNowMs), currentFarmBirth);
          if (
            syncedNow.year !== almanacState.year ||
            syncedNow.dayOfYear !== almanacState.dayOfYear ||
            Math.abs(syncedNow.hour - almanacState.hour) >= 0.08
          ) {
            almanacState.year = syncedNow.year;
            almanacState.dayOfYear = syncedNow.dayOfYear;
            almanacState.hour = syncedNow.hour;
            applyAlmanacMomentToScene({ syncUrl: false, animateLighting: false });
          }
        }
      }
      if (remote.economy && economyRuntime) {
        economyRuntime.applyRemoteState(remote.economy);
        lastSyncEconVersion = economyRuntime.version;
        renderAlmanacRolloverAndWallet();
      }
      if (remote.relationships && relationshipGraph) {
        relationshipGraph.applyRemoteState(remote.relationships);
        lastSyncRelVersion = relationshipGraph.version;
      }
      if (Array.isArray(remote.poops)) {
        applyRemoteParcelPetPoops(currentParcel, remote.poops);
      }
      // On a solo page refresh, if localStorage saved on pagehide is strictly fresher than the server's
      // last throttled checkpoint, keep our fresher local farmer/pet positions instead of snapping backward!
      const keepFresherLocalFarmers =
        Boolean(meta.isWelcome) &&
        (meta.viewerCount || 1) <= 1 &&
        restoredLocalMemServerMs > 0 &&
        Boolean(remote.farmerSim?.savedAtMs) &&
        restoredLocalMemServerMs > Number(remote.farmerSim.savedAtMs) + 150;
      if (remote.farmerSim && (meta.isWelcome || !meta.isLeader) && !keepFresherLocalFarmers) {
        applyLiveFarmerSync(currentParcel, remote.farmerSim, getWorldTimeSec(), serverNowMs, !!meta.isWelcome);
      }
      const keepFresherLocalPets = keepFresherLocalFarmers && restoredLocalPetSim;
      if (remote.petSim && (meta.isWelcome || !meta.isLeader) && !keepFresherLocalPets) {
        applyLivePetSync(currentParcel, remote.petSim, getWorldTimeSec(), serverNowMs, !!meta.isWelcome);
      }
      if (keepFresherLocalFarmers) {
        // Re-anchor sim.lastTime to the newly calibrated server clock offset so dt never freezes or jumps!
        const syncedNow = getWorldTimeSec();
        resyncFarmerSimClock(currentParcel, syncedNow);
        if (keepFresherLocalPets) resyncPetSimClock(currentParcel, syncedNow);
      }
      if (keepFresherLocalFarmers && activeWorldSync?.isLeader?.()) {
        const freshPayload = buildGlobalCheckpointPayload();
        if (freshPayload) activeWorldSync.sendCheckpoint(freshPayload, { force: true });
      }
      if (remote.villagerSim && (meta.isWelcome || !meta.isLeader)) {
        applyLiveVillagerSync(currentParcel, remote.villagerSim);
      }
      if (remote.weatherMicro && remote.weatherMicro.seed === parcel.seed) {
        currentWeatherMicro = {
          ...ensureWeatherMicroForSeed(parcel.seed),
          ...remote.weatherMicro,
        };
      }
    },
  });
  syncWorldSyncActiveFlag();
  syncLeaderBackgroundTick();
}

function syncWorldSyncActiveFlag() {
  if (!activeWorldSync?.setActive) return;
  const isVisible = typeof document === 'undefined' ? true : document.visibilityState === 'visible';
  const inLiveFarmView = viewMode !== 'gallery' && viewMode !== 'workbench';
  activeWorldSync.setActive(isVisible && inLiveFarmView);
  syncLeaderBackgroundTick();
}

function getWorldTimeSec(nowPerfMs = performance.now()) {
  const offsetSec = (activeWorldSync?.getClockOffsetMs?.() || 0) * 0.001;
  return PAGE_LOAD_WALL_SEC + (nowPerfMs - PAGE_LOAD_PERF_MS) * 0.001 + offsetSec;
}
const FARM_MEM_PREFIX = 'artazen_farm_mem_v1:';
const FARM_MEM_TTL_MS = 2 * 60 * 60 * 1000; // 2-hour short-term memory window
let lastMemSaveMs = 0;
let restoredLocalMemServerMs = 0;
let restoredLocalPetSim = false;

function saveFarmShortTermMemory(parcel = currentParcel) {
  if (!parcel || !parcel.seed || typeof localStorage === 'undefined') return;
  if (economyRuntime && economyRuntime.seed === parcel.seed) {
    economyRuntime.touchActive(Date.now(), true);
  }
  try {
    const nowSec = getWorldTimeSec();
    const farmerSim = exportFarmerSimSnapshot(parcel);
    if (!farmerSim) return;
    const petSim = exportPetSimSnapshot(parcel);
    const petBoostRem = {};
    for (const [fid, exp] of farmerPetBoostUntil.entries()) {
      if (exp > nowSec + 1) petBoostRem[fid] = +(exp - nowSec).toFixed(1);
    }
    const benchBoostRem = {};
    for (const [fid, exp] of farmerBenchBoostUntil.entries()) {
      if (exp > nowSec + 1) benchBoostRem[fid] = +(exp - nowSec).toFixed(1);
    }
    const nowWallMs = Date.now();
    const savedAtServerMs = activeWorldSync?.getServerNowMs?.() || nowWallMs;
    const payload = {
      v: 1,
      savedAtMs: nowWallMs,
      savedAtServerMs,
      farmerSim,
      petSim: petSim || null,
      petBoostRem,
      benchBoostRem,
      lastPetCuddleSeen: Object.fromEntries(lastPetCuddleSeen.entries()),
      lastBenchRelaxSeen: Object.fromEntries(lastBenchRelaxSeen.entries()),
      lastFarmerCycleSeen: economyRuntime?.lastFarmerCycleSeen
        ? Object.fromEntries(economyRuntime.lastFarmerCycleSeen.entries())
        : {},
    };
    localStorage.setItem(`${FARM_MEM_PREFIX}${parcel.seed}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / private-mode errors gracefully
  }
}

function isWorldSyncFollower() {
  if (!activeWorldSync?.enabled) return false;
  if (activeWorldSync.isConnected?.()) return !activeWorldSync.isLeader?.();
  // During the brief initial pre-welcome handshake (<1.8s), hold off starting random local detours
  return !worldSyncHydrated && performance.now() - farmOpenedPerfMs < 1800;
}

function flushFarmStateBeforeLeave() {
  saveFarmShortTermMemory();
  if (activeWorldSync?.isLeader?.()) {
    const payload = buildGlobalCheckpointPayload();
    if (payload) {
      activeWorldSync.sendCheckpoint(payload, { force: true });
      activeWorldSync.sendBeaconCheckpoint?.(payload);
    }
  }
}

/**
 * Solo / sticky-hidden leader: rAF pauses when the tab is inactive, so we keep stepping
 * the farm on a timer and checkpointing. Browsers may throttle this (often ~1s, sometimes
 * worse after long background) — wall-clock time still advances, so focus resumes catch up.
 */
let leaderBackgroundTickTimer = null;
let leaderBackgroundTickGen = 0;

function stopLeaderBackgroundTick() {
  leaderBackgroundTickGen += 1;
  if (leaderBackgroundTickTimer) {
    clearTimeout(leaderBackgroundTickTimer);
    leaderBackgroundTickTimer = null;
  }
}

function runLeaderBackgroundFarmStep() {
  if (!activeWorldSync?.isLeader?.() || !currentParcel) return false;
  if (typeof document !== 'undefined' && document.visibilityState !== 'hidden') return false;
  if (viewMode === 'gallery' || viewMode === 'workbench') return false;
  try {
    // Farmer sim clamps each eval to ~0.12s. Background timers often fire every 0.5–1s+
    // (or worse when Chrome throttles) — substep so the world keeps wall-clock pace.
    const target = getWorldTimeSec();
    let guard = 0;
    while (guard++ < 16) {
      const last = peekFarmerSimLastTime(currentParcel);
      if (!Number.isFinite(last) || target - last <= 0.13) {
        stepFarmEconomy(target);
        break;
      }
      const next = Math.min(target, last + 0.12);
      stepFarmEconomy(next);
      if (next >= target - 0.001) break;
    }
    return true;
  } catch (err) {
    console.error('Artazen background farm tick error:', err);
    return false;
  }
}

function syncLeaderBackgroundTick() {
  const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  const inLiveFarm = viewMode !== 'gallery' && viewMode !== 'workbench';
  const shouldRun = Boolean(
    hidden && inLiveFarm && currentParcel && activeWorldSync?.isLeader?.()
  );
  if (!shouldRun) {
    stopLeaderBackgroundTick();
    return;
  }
  if (leaderBackgroundTickTimer) return;

  const gen = leaderBackgroundTickGen;
  const scheduleNext = (delayMs) => {
    if (gen !== leaderBackgroundTickGen) return;
    leaderBackgroundTickTimer = setTimeout(() => {
      leaderBackgroundTickTimer = null;
      if (gen !== leaderBackgroundTickGen) return;
      const ok = runLeaderBackgroundFarmStep();
      if (!ok) {
        stopLeaderBackgroundTick();
        syncLeaderBackgroundTick();
        return;
      }
      // Aim ~2 Hz; browsers may stretch this while the tab is backgrounded.
      scheduleNext(500);
    }, delayMs);
  };

  // Step once immediately so solo-inactive doesn't wait a full interval to move.
  runLeaderBackgroundFarmStep();
  scheduleNext(500);
}

/** When the only watcher returns to the tab, jump the sim to wall-clock "now" immediately. */
function resumeFarmAfterForeground() {
  if (!currentParcel || viewMode === 'gallery' || viewMode === 'workbench') return;
  try {
    const nowSec = getWorldTimeSec();
    resyncFarmerSimClock(currentParcel, nowSec);
    resyncPetSimClock(currentParcel, nowSec);
    stepFarmEconomy(nowSec);
    if (activeWorldSync?.isLeader?.()) {
      const payload = buildGlobalCheckpointPayload();
      if (payload) activeWorldSync.sendCheckpoint(payload, { force: true });
    }
  } catch (err) {
    console.error('Artazen foreground resume error:', err);
  }
}

function restoreFarmShortTermMemory(parcel, nowSec = getWorldTimeSec()) {
  restoredLocalMemServerMs = 0;
  restoredLocalPetSim = false;
  if (!parcel || !parcel.seed || typeof localStorage === 'undefined') return false;
  try {
    const raw = localStorage.getItem(`${FARM_MEM_PREFIX}${parcel.seed}`);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (!data || data.v !== 1) return false;
    const ageMs = Date.now() - (data.savedAtMs || 0);
    if (ageMs < 0 || ageMs > FARM_MEM_TTL_MS) return false;
    const elapsedSec = ageMs * 0.001;

    if (data.farmerSim) {
      restoreFarmerSimSnapshot(parcel, data.farmerSim, nowSec);
      restoredLocalMemServerMs = Number(data.savedAtServerMs || data.savedAtMs || 0);
    }
    if (data.petSim) {
      restoredLocalPetSim = applyLivePetSync(parcel, data.petSim, nowSec, Date.now(), true);
    }
    for (const [fid, rem] of Object.entries(data.petBoostRem || {})) {
      const left = Number(rem) - elapsedSec;
      if (left > 1) farmerPetBoostUntil.set(fid, nowSec + left);
    }
    for (const [fid, rem] of Object.entries(data.benchBoostRem || {})) {
      const left = Number(rem) - elapsedSec;
      if (left > 1) farmerBenchBoostUntil.set(fid, nowSec + left);
    }
    for (const [fid, val] of Object.entries(data.lastPetCuddleSeen || {})) {
      lastPetCuddleSeen.set(fid, val);
    }
    for (const [fid, val] of Object.entries(data.lastBenchRelaxSeen || {})) {
      lastBenchRelaxSeen.set(fid, val);
    }
    if (economyRuntime?.lastFarmerCycleSeen && data.lastFarmerCycleSeen) {
      for (const [fid, val] of Object.entries(data.lastFarmerCycleSeen)) {
        economyRuntime.lastFarmerCycleSeen.set(fid, val);
      }
    }
    return true;
  } catch {
    return false;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => flushFarmStateBeforeLeave());
  window.addEventListener('beforeunload', () => flushFarmStateBeforeLeave());
  document.addEventListener('visibilitychange', () => {
    syncWorldSyncActiveFlag();
    if (document.visibilityState === 'hidden') {
      flushFarmStateBeforeLeave();
      syncLeaderBackgroundTick();
    } else {
      stopLeaderBackgroundTick();
      resumeFarmAfterForeground();
    }
  });
  // Page Lifecycle: flush before the browser freezes a background tab hard.
  document.addEventListener('freeze', () => {
    flushFarmStateBeforeLeave();
  });
  document.addEventListener('resume', () => {
    syncWorldSyncActiveFlag();
    resumeFarmAfterForeground();
    syncLeaderBackgroundTick();
  });
}

let toastTimer = null;

function showToast(msg) {
  elToast.textContent = msg;
  elToast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    elToast.hidden = true;
  }, 2400);
}

function syncHash() {
  if (viewMode === 'gallery') {
    const params = { view: 'gallery' };
    if (pixelArt) params.pixel = '1';
    const next = new URLSearchParams(params);
    history.replaceState(null, '', `#${next.toString()}`);
    return;
  }
  const params = {
    seed: currentSeed,
    view: viewMode,
  };
  if (almanacState.driven && almanacState.liveNow) {
    // Live real-time mode: do NOT freeze old `&day=&hour=&light=` into the URL hash,
    // so refreshing the page or sharing the link NEVER rewinds the farm clock!
    if (almanacState.open) params.almanac = '1';
  } else if (almanacState.driven) {
    params.light = lighting;
    if (almanacState.open) params.almanac = '1';
    params.day = String(almanacState.dayOfYear);
    params.hour = almanacState.hour.toFixed(2).replace(/\.00$/, '');
  } else {
    params.light = lighting;
    if (season !== 'summer') params.season = season;
    if (weather !== 'clear') params.weather = weather;
  }
  if (showTraits) params.traits = '1';
  if (pixelArt) params.pixel = '1';
  if (floraTrial) params.trial = floraTrial;
  if (viewMode === 'workbench') params.asset = wbState.assetId;
  const next = new URLSearchParams(params);
  history.replaceState(null, '', `#${next.toString()}`);
}

function buildFarmCompassSvg(parcel, almanac, hour) {
  const isSouth = almanac?.hemisphere === 'S';
  const dayInfo = almanac?.days?.[Math.max(0, Math.min(364, almanacState.dayOfYear - 1))];
  const sr = dayInfo?.sunriseHour ?? 6;
  const ss = dayInfo?.sunsetHour ?? 18;
  const isDay = hour >= sr && hour <= ss;
  // Compute real-time solar bearing (0° = North, 90° = East, 180° = South, 270° = West)
  let sunBearingDeg = 180;
  let bearingText = 'Night Sky';
  if (isDay) {
    const t = Math.max(0, Math.min(1, (hour - sr) / Math.max(1, ss - sr)));
    // Northern Hemisphere: East (90°) -> South (180°) -> West (270°)
    // Southern Hemisphere: East (90°) -> North (0° / 360°) -> West (270°)
    sunBearingDeg = isSouth ? (90 - t * 180 + 360) % 360 : 90 + t * 180;
    const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
    bearingText = `Sun ${dirs[Math.round(sunBearingDeg / 22.5) % 16]}`;
  } else {
    // Moon arcs gently opposite the sun
    const nt = hour > ss ? (hour - ss) / Math.max(1, 24 - ss + sr) : (hour + (24 - ss)) / Math.max(1, 24 - ss + sr);
    sunBearingDeg = isSouth ? (90 - nt * 180 + 360) % 360 : 90 + nt * 180;
    bearingText = 'Moonlit Sky';
  }
  const rad = ((sunBearingDeg - 90) * Math.PI) / 180;
  const orbX = (44 + Math.cos(rad) * 30).toFixed(1);
  const orbY = (44 + Math.sin(rad) * 30).toFixed(1);
  // Subtle isometric parcel orientation tilt (-28° or +28° when mirrored) for the magnetic compass rose
  const needleTilt = parcel?.style?.mirrored ? 24 : -24;

  const ticks = Array.from({ length: 12 }, (_, i) => {
    const a = (i * 30 * Math.PI) / 180;
    const r1 = i % 3 === 0 ? 31 : 33;
    const r2 = 37;
    return `<line x1="${(44 + Math.cos(a) * r1).toFixed(1)}" y1="${(44 + Math.sin(a) * r1).toFixed(1)}" x2="${(44 + Math.cos(a) * r2).toFixed(1)}" y2="${(44 + Math.sin(a) * r2).toFixed(1)}" stroke="#8a7448" stroke-width="${i % 3 === 0 ? 1.5 : 0.9}" opacity="0.72"/>`;
  }).join('');

  const svg = `<svg viewBox="0 0 88 88" width="82" height="82" aria-label="Farm location compass rose">
    <defs>
      <radialGradient id="compass-face" cx="45%" cy="38%" r="60%">
        <stop offset="0%" stop-color="#fffdf6"/>
        <stop offset="100%" stop-color="#efe6cf"/>
      </radialGradient>
      <linearGradient id="brass-rim" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#d7b36a"/>
        <stop offset="50%" stop-color="#9c7532"/>
        <stop offset="100%" stop-color="#c9a458"/>
      </linearGradient>
    </defs>
    <circle cx="44" cy="44" r="41.5" fill="url(#brass-rim)" stroke="#5c4318" stroke-width="1.3"/>
    <circle cx="44" cy="44" r="37.2" fill="url(#compass-face)" stroke="#8c6e38" stroke-width="1"/>
    <circle cx="44" cy="44" r="24" fill="none" stroke="rgba(120,96,52,0.18)" stroke-width="0.9" stroke-dasharray="2 2"/>
    ${ticks}
    <text x="44" y="16.5" text-anchor="middle" font-size="8.5" font-weight="800" fill="#a83226" font-family="system-ui, sans-serif">N</text>
    <text x="44" y="76.5" text-anchor="middle" font-size="7.5" font-weight="700" fill="#524631" font-family="system-ui, sans-serif">S</text>
    <text x="74" y="46.8" text-anchor="middle" font-size="7.5" font-weight="700" fill="#524631" font-family="system-ui, sans-serif">E</text>
    <text x="14" y="46.8" text-anchor="middle" font-size="7.5" font-weight="700" fill="#524631" font-family="system-ui, sans-serif">W</text>
    <g transform="rotate(${needleTilt} 44 44)">
      <polygon points="44,21 48.2,44 44,41 39.8,44" fill="#c43b2b" stroke="#611912" stroke-width="0.8"/>
      <polygon points="44,67 48.2,44 44,47 39.8,44" fill="#3b5e47" stroke="#1e3325" stroke-width="0.8"/>
      <circle cx="44" cy="44" r="3.4" fill="#e5c473" stroke="#5c4318" stroke-width="1"/>
    </g>
    <circle cx="${orbX}" cy="${orbY}" r="4.6" fill="${isDay ? '#f4b52d' : '#c8d7f0'}" stroke="${isDay ? '#8a5200' : '#3a4f78'}" stroke-width="1.1"/>
  </svg>`;
  return { svg, bearingText };
}

function renderTraitsPlaque() {
  if (!currentParcel) return;
  const traits = extractParcelTraits(currentParcel, lighting, season, weather, activeEvent, activePhenology);
  if (elPlaqueSeed) elPlaqueSeed.textContent = traits.seed;
  if (elPlaqueTitle) elPlaqueTitle.textContent = traits.title;
  if (elPlaqueDims) elPlaqueDims.textContent = `${traits.dimensions} · Farm Time: 6 min = 1 hr · v${traits.version}`;

  if (elPlaqueGrid) {
    elPlaqueGrid.innerHTML = traits.rows
      .map(
        (r) =>
          `<div class="plaque-row"><dt>${r.label}</dt><dd title="${r.value}">${r.value}</dd></div>`
      )
      .join('');
  }

  if (currentAlmanac && elFarmCompassWrap) {
    const { svg, bearingText } = buildFarmCompassSvg(currentParcel, currentAlmanac, almanacState.hour);
    elFarmCompassWrap.innerHTML = svg;
    const utc = currentAlmanac.utcOffsetHours || 0;
    const lonDeg = Math.abs(Math.round(utc * 15));
    const lonLabel = utc === 0 ? '0°' : `${lonDeg}°${utc > 0 ? 'E' : 'W'}`;
    const hemiName = currentAlmanac.hemisphere === 'S' ? 'Southern Hemisphere' : 'Northern Hemisphere';
    if (elFarmLocCoords) {
      elFarmLocCoords.textContent = `${currentAlmanac.latitudeLabel} · ${lonLabel} · ${currentAlmanac.timezoneLabel} · ${hemiName}`;
    }
    if (elFarmLocMeta) {
      const flow = currentParcel.creek?.orientation === 'ew' ? 'East → West' : 'North → South';
      elFarmLocMeta.textContent = `${currentAlmanac.climateName} · Creek flows ${flow} · ${bearingText}`;
    }
  }
}

function buildWorkbenchCatalog() {
  elWbCatalog.innerHTML = '';
  for (const group of [...WORKBENCH_GROUPS, ...WORKBENCH_EXPERIMENTS]) {
    const wrap = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'wb-group-title';
    title.textContent = group.group;
    wrap.appendChild(title);

    const list = document.createElement('div');
    list.className = 'wb-group-list';
    for (const item of group.items) {
      const def = getWorkbenchAssetDef(item.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wb-item';
      btn.dataset.assetId = item.id;
      btn.innerHTML = `<span>${item.name}</span><span class="wb-item-dim">${def.footprint.w}×${def.footprint.d}m</span>`;
      btn.addEventListener('click', () => selectWorkbenchAsset(item.id));
      list.appendChild(btn);
    }
    wrap.appendChild(list);
    elWbCatalog.appendChild(wrap);
  }
}

function updateWorkbenchUI() {
  const item = getWorkbenchItem(wbState.assetId);
  const def = getWorkbenchAssetDef(item.id);

  // Active item highlight
  for (const btn of elWbCatalog.querySelectorAll('.wb-item')) {
    btn.classList.toggle('is-active', btn.dataset.assetId === item.id);
  }

  // Heading controls (dimmed if non-rotatable foliage)
  elWbHeadingGroup.style.opacity = item.rotatable ? '1' : '0.45';
  for (const btn of elWbHeadingGroup.querySelectorAll('[data-deg]')) {
    btn.disabled = !item.rotatable;
    btn.classList.toggle(
      'is-active',
      !wbState.spin && Number(btn.dataset.deg) === wbState.headingDeg
    );
  }
  elWbBtnSpin.disabled = !item.rotatable;
  elWbBtnSpin.classList.toggle('is-active', wbState.spin && item.rotatable);

  // Dynamic variant pills
  const variants = item.variants || ['Standard'];
  if (wbState.variant >= variants.length) wbState.variant = 0;
  elWbVariantWrap.style.display = variants.length > 1 ? 'inline-flex' : 'none';
  elWbVariantGroup.innerHTML = '';
  variants.forEach((label, idx) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `seg${idx === wbState.variant ? ' is-active' : ''}`;
    b.textContent = label;
    b.addEventListener('click', () => {
      wbState.variant = idx;
      updateWorkbenchUI();
      drawWorkbenchFrame();
    });
    elWbVariantGroup.appendChild(b);
  });

  // Zoom pills
  for (const btn of elWbZoomGroup.querySelectorAll('[data-zoom]')) {
    btn.classList.toggle('is-active', Math.abs(Number(btn.dataset.zoom) - wbState.zoom) < 0.08);
  }

  if (elWbSeasonGroup) {
    for (const btn of elWbSeasonGroup.querySelectorAll('[data-season]')) {
      btn.classList.toggle('is-active', btn.dataset.season === season);
    }
  }

  if (elWbBtnPixel) {
    elWbBtnPixel.classList.toggle('is-active', wbState.pixelArt);
    elWbBtnPixel.setAttribute('aria-pressed', String(wbState.pixelArt));
  }
  elWbBtnGrid.classList.toggle('is-active', wbState.showGrid);
  elWbBtnGuides.classList.toggle('is-active', wbState.showGuides);

  // Spec readout bar
  const conns = Object.keys(def.connections || {});
  const connText = conns.length ? conns.join(', ') : 'none';
  const trialKey =
    def.id === 'flora_painterly_code'
      ? 'flora-code'
      : def.id === 'flora_sprite_stack'
      ? 'flora-stack'
      : def.id === 'flora_lowpoly_3d'
      ? 'flora-lowpoly'
      : def.id === 'flora_painted_trial'
      ? 'flora'
      : null;
  elWbSpecBar.innerHTML = `
    <strong>${def.label}</strong>
    <span class="wb-spec-sep">·</span>
    <span>ID: <code>${def.id}</code></span>
    <span class="wb-spec-sep">·</span>
    <span>Footprint: ${def.footprint.w}m × ${def.footprint.d}m</span>
    <span class="wb-spec-sep">·</span>
    <span>Height: ${def.height}m</span>
    <span class="wb-spec-sep">·</span>
    <span>Pins: ${connText}</span>
    ${
      trialKey
        ? `<span class="wb-spec-sep">·</span><button type="button" class="btn btn-sm" id="wb-btn-preview-farm">Preview in Farm →</button>${
            trialKey === 'flora-stack' || trialKey === 'flora-lowpoly'
              ? ` <button type="button" class="btn btn-sm" id="wb-btn-preview-pixel">Preview in Pixel Art →</button>`
              : ''
          }`
        : ''
    }
  `;
  const launchTrialPreview = (usePixel) => {
    floraTrial = trialKey;
    if (pixelArt !== usePixel) {
      pixelArt = usePixel;
      if (elBtnPixelArt) elBtnPixelArt.classList.toggle('is-active', pixelArt);
      if (elChkPixelArt) elChkPixelArt.checked = pixelArt;
    }
    setViewMode('illustrated');
    loadSeed('MOREL-52');
    camState.followFarmer = true;
    camState.followIdx = Math.max(
      0,
      currentParcel.farmers.findIndex((f) => f.assetId === 'farmer_flora_green')
    );
    camState.targetZoom = usePixel ? 2.8 : 3.2;
    updateCamUI();
    syncHash();
    showToast(
      `Previewing Style Experiment in MOREL-52 (${usePixel ? 'Pixel Art' : 'Illustrated'} — default farm unchanged)`
    );
  };
  const previewBtn = document.getElementById('wb-btn-preview-farm');
  if (previewBtn && trialKey) previewBtn.addEventListener('click', () => launchTrialPreview(false));
  const previewPixelBtn = document.getElementById('wb-btn-preview-pixel');
  if (previewPixelBtn && trialKey) previewPixelBtn.addEventListener('click', () => launchTrialPreview(true));
}

function selectWorkbenchAsset(assetId) {
  const item = getWorkbenchItem(assetId);
  wbState.assetId = item.id;
  wbState.variant = 0;
  wbState.panX = 0;
  wbState.panY = 0;
  if (!item.rotatable) {
    wbState.spin = false;
    wbState.headingDeg = 0;
  }
  updateWorkbenchUI();
  syncHash();
  drawWorkbenchFrame();
}

function updatePinButton() {
  if (!elBtnPinFarm || !currentParcel) return;
  elBtnPinFarm.hidden = viewMode === 'gallery';
  const pinned = isSeedPinned(currentParcel.seed);
  elBtnPinFarm.classList.toggle('is-pinned', pinned);
  elBtnPinFarm.setAttribute('aria-pressed', String(pinned));
  elBtnPinFarm.textContent = pinned ? '★' : '☆';
  elBtnPinFarm.title = pinned
    ? 'Pinned to your Home Page Gallery (click to remove)'
    : 'Pin this farm to your Home Page Gallery';
  updateDeleteFarmButton();
}

function updateDeleteFarmButton() {
  if (!elBtnDeleteFarm) return;
  const canDelete =
    viewMode !== 'gallery' && currentParcel && isUserManagedFarm(currentParcel.seed);
  elBtnDeleteFarm.hidden = !canDelete;
}

function purgeLocalFarmData(seed) {
  const norm = normalizeSeed(seed);
  if (!norm) return;
  try {
    localStorage.removeItem(`${FARM_MEM_PREFIX}${norm}`);
    localStorage.removeItem(`artazen_farm_rel_v1:${norm}`);
    localStorage.removeItem(`artazen_pet_poops_v1:${norm}`);
  } catch {
    // ignore
  }
  clearFarmDiary(norm);
  resetFarmBirth(norm);
  const stripSeedKeys = (storageKey) => {
    try {
      const raw = JSON.parse(localStorage.getItem(storageKey) || '{}');
      let changed = false;
      for (const key of Object.keys(raw)) {
        if (key === norm || key.startsWith(`${norm}:`)) {
          delete raw[key];
          changed = true;
        }
      }
      if (changed) localStorage.setItem(storageKey, JSON.stringify(raw));
    } catch {
      // ignore
    }
  };
  stripSeedKeys('artazen_farm_wallet_v4');
  stripSeedKeys('artazen_almanac_rolls_v1');
  stripSeedKeys('artazen_farm_births_v3');
}

function deleteCurrentUserFarm() {
  if (!currentParcel || !isUserManagedFarm(currentParcel.seed)) return false;
  const title = currentParcel.title;
  const seed = currentParcel.seed;
  const ok = window.confirm(
    `Delete ${title}? It will leave your Living Farm Gallery. This can’t be undone.`
  );
  if (!ok) return false;
  const res = deleteUserFarm(seed);
  if (!res.deleted) return false;
  purgeLocalFarmData(seed);
  showToast(`Deleted ${title}`);
  const fallback = SHOWCASE_GALLERY_SEEDS[0] || 'WILLOW-07';
  loadSeed(fallback, { snapToFarmNow: true });
  setViewMode('gallery');
  return true;
}

function updateUI() {
  if (viewMode === 'gallery') {
    elTitle.textContent = 'Artazen Farm Atlas';
    elMeta.textContent = 'Living Farm Gallery · Real-time seasons, skies & temperatures';
  } else {
    elTitle.textContent = currentParcel.title;
    const tempPart =
      activePhenology && Number.isFinite(activePhenology.tempF)
        ? ` · ${activePhenology.tempF}°F`
        : '';
    const regionPart = currentAlmanac?.regionTag ? ` · ${currentAlmanac.regionTag}` : '';
    elMeta.textContent = `${currentParcel.seed}${regionPart}${tempPart} · ${currentParcel.primaryFarmId} + honey`;
  }
  if (elSeedInput) elSeedInput.value = currentParcel.seed;
  updatePinButton();

  elBtnDay.classList.toggle('is-active', lighting === 'day');
  elBtnGolden.classList.toggle('is-active', lighting === 'golden');
  elBtnMoonlit.classList.toggle('is-active', lighting === 'moonlit');
  if (elBtnPixelArt) {
    elBtnPixelArt.classList.toggle('is-active', pixelArt);
  }
  if (elChkPixelArt) {
    elChkPixelArt.checked = pixelArt;
  }
  if (elGalleryStyleGroup) {
    elGalleryStyleGroup.hidden = viewMode !== 'gallery';
  }
  if (elBtnGalPixel) elBtnGalPixel.classList.toggle('is-active', pixelArt);
  if (elChkGalPixel) elChkGalPixel.checked = pixelArt;
  if (elBtnBackToFarm) {
    elBtnBackToFarm.hidden = viewMode === 'gallery' || viewMode === 'illustrated';
  }
  if (elEnvSeasonGroup) {
    for (const btn of elEnvSeasonGroup.querySelectorAll('[data-season]')) {
      btn.classList.toggle('is-active', btn.dataset.season === season);
    }
  }
  if (elEnvWeatherGroup) {
    for (const btn of elEnvWeatherGroup.querySelectorAll('[data-weather]')) {
      const w = btn.dataset.weather;
      const allowed = isWeatherAllowedInSeason(season, w);
      btn.disabled = !allowed;
      btn.classList.toggle('is-active', w === weather);
      if (!allowed) {
        btn.title =
          w === 'snow' || w === 'blizzard'
            ? 'Snow & Blizzards only fall during Winter'
            : w === 'rain' || w === 'storm'
            ? 'Winter precipitation falls as Snow or Blizzards'
            : 'Petals drift in Spring & Leaves fall in Autumn';
      } else {
        btn.title = '';
      }
    }
  }
  if (elBtnWeatherBlossoms) {
    elBtnWeatherBlossoms.textContent = season === 'autumn' ? 'Leaves' : 'Petals';
  }
  if (elBtnAlmanac) {
    elBtnAlmanac.classList.toggle('is-active', almanacState.open);
    elBtnAlmanac.setAttribute('aria-pressed', String(almanacState.open));
  }
  if (elAlmanacDrawer) {
    elAlmanacDrawer.hidden = !almanacState.open;
  }
  if (typeof document !== 'undefined') {
    document.body.classList.toggle('has-almanac-open', Boolean(almanacState.open));
  }
  updateLiveGossipDockVisibility();
  updateAlmanacReadout();

  if (elBtnViewGallery) elBtnViewGallery.classList.toggle('is-active', viewMode === 'gallery');
  if (elBtnTestSkate) {
    const skateOn = !!(
      currentParcel &&
      !forceIceFishing &&
      isIceSkatingActive(currentParcel, season, activePhenology, forceSkating, {
        timeSec: getWorldTimeSec(),
        worldHours: almanacState.year * 8760 + (almanacState.dayOfYear - 1) * 24 + almanacState.hour,
        weather,
      })
    );
    elBtnTestSkate.classList.toggle('is-active', forceSkating && skateOn);
    elBtnTestSkate.setAttribute('aria-pressed', String(forceSkating && skateOn));
  }
  if (elBtnTestIceFish) {
    const iceFishOn = !!(currentParcel?.pond && season === 'winter' && forceIceFishing);
    elBtnTestIceFish.classList.toggle('is-active', iceFishOn);
    elBtnTestIceFish.setAttribute('aria-pressed', String(iceFishOn));
  }
  if (elBtnTestFish) {
    const fishOn = !!(
      currentParcel &&
      isFishingBreakActive(currentParcel, season, weather, activePhenology, forceFishing)
    );
    elBtnTestFish.classList.toggle('is-active', forceFishing && fishOn);
    elBtnTestFish.setAttribute('aria-pressed', String(forceFishing && fishOn));
  }
  if (elBtnTestSquareDance) {
    const sqDanceOn = !!(currentParcel?.farmSquare && forceSquareDance);
    elBtnTestSquareDance.classList.toggle('is-active', sqDanceOn);
    elBtnTestSquareDance.setAttribute('aria-pressed', String(sqDanceOn));
  }
  if (elBtnTestSquareRomance) {
    const sqRomOn = !!(currentParcel?.farmSquare && forceSquareRomance);
    elBtnTestSquareRomance.classList.toggle('is-active', sqRomOn);
    elBtnTestSquareRomance.setAttribute('aria-pressed', String(sqRomOn));
  }
  if (elBtnTestCampfire) {
    const cfOn = !!(forceCampfire && currentParcel && getActiveCampfirePos(currentParcel, activeEvent));
    elBtnTestCampfire.classList.toggle('is-active', cfOn);
    elBtnTestCampfire.setAttribute('aria-pressed', String(cfOn));
  }
  if (elBtnTestBirthday) {
    elBtnTestBirthday.classList.toggle('is-active', !!forceBirthday);
    elBtnTestBirthday.setAttribute('aria-pressed', String(!!forceBirthday));
  }
  if (elBtnTestLoversBouquet) {
    elBtnTestLoversBouquet.classList.toggle('is-active', !!forceLoversBouquet);
    elBtnTestLoversBouquet.setAttribute('aria-pressed', String(!!forceLoversBouquet));
  }
  if (elBtnTestLoversPicnic) {
    elBtnTestLoversPicnic.classList.toggle('is-active', !!forceLoversPicnic);
    elBtnTestLoversPicnic.setAttribute('aria-pressed', String(!!forceLoversPicnic));
  }
  if (elBtnTestLoversStargaze) {
    elBtnTestLoversStargaze.classList.toggle('is-active', !!forceStargaze);
    elBtnTestLoversStargaze.setAttribute('aria-pressed', String(!!forceStargaze));
  }
  if (elBtnTestNightcap) {
    elBtnTestNightcap.classList.toggle('is-active', !!forceNightcap);
    elBtnTestNightcap.setAttribute('aria-pressed', String(!!forceNightcap));
  }
  if (elBtnTestSmokeCircle) {
    elBtnTestSmokeCircle.classList.toggle('is-active', !!forceSmokeCircle);
    elBtnTestSmokeCircle.setAttribute('aria-pressed', String(!!forceSmokeCircle));
  }
  elBtnViewIllustrated.classList.toggle('is-active', viewMode === 'illustrated');
  elBtnViewSplit.classList.toggle('is-active', viewMode === 'split');
  elBtnViewPlan.classList.toggle('is-active', viewMode === 'plan');
  elBtnViewWorkbench.classList.toggle('is-active', viewMode === 'workbench');

  elStage.classList.remove('mode-gallery', 'mode-illustrated', 'mode-split', 'mode-plan', 'mode-workbench');
  elStage.classList.add(`mode-${viewMode}`);

  for (const chip of fixtureChips) {
    chip.classList.toggle('is-active', chip.dataset.seed === currentParcel.seed);
  }

  const ok = currentParcel.validation?.ok;
  if (elValidationPill) {
    elValidationPill.textContent = ok
      ? 'Placement OK'
      : `Issues: ${currentParcel.validation.issues.length}`;
    elValidationPill.classList.toggle('pill-ok', !!ok);
    elValidationPill.classList.toggle('pill-warn', !ok);
  }

  renderTraitsPlaque();
  updateWorkbenchUI();
}

function clampCameraPan(zoom, panU, panV) {
  if (!currentParcel) return { panU: 0, panV: 0 };
  const cssW = canvasIllustrated.clientWidth || 1200;
  const cssH = canvasIllustrated.clientHeight || 675;
  const baseVp = createIllustratedViewport(currentParcel.bounds, cssW, cssH, 1, 0, 0);
  // Allow smooth drag & vertical/horizontal scroll panning across the full parcel even at 1× zoom!
  const halfVisibleU = cssW / (2 * baseVp.baseScale * zoom);
  const halfVisibleV = cssH / (2 * baseVp.baseScale * zoom);
  const maxPanU = Math.max(0, baseVp.spanU * 0.52 - halfVisibleU + 2.8);
  const maxPanV = Math.max(0, baseVp.spanV * 0.54 - halfVisibleV + 3.6);
  return {
    panU: Math.max(-maxPanU, Math.min(maxPanU, panU)),
    panV: Math.max(-maxPanV, Math.min(maxPanV, panV)),
  };
}

function updateCamUI() {
  if (elCamZoomGroup) {
    for (const btn of elCamZoomGroup.querySelectorAll('[data-cam-zoom]')) {
      const z = Number(btn.dataset.camZoom);
      const active = Math.abs(camState.targetZoom - z) < 0.22;
      btn.classList.toggle('is-active', active);
    }
  }
  if (elBtnCamFollow) {
    elBtnCamFollow.classList.toggle('is-active', camState.followFarmer);
    elBtnCamFollow.setAttribute('aria-pressed', String(camState.followFarmer));
  }
  if (elBtnDockFollow) {
    elBtnDockFollow.classList.toggle('is-active', camState.followFarmer);
    elBtnDockFollow.setAttribute('aria-pressed', String(camState.followFarmer));
    elBtnDockFollow.textContent = camState.followFarmer ? 'Following ✓' : 'Follow Farmer';
  }
  if (elBtnVpZoomReset) {
    const z = camState.targetZoom || 1;
    const isZoomed = z > 1.04;
    elBtnVpZoomReset.textContent = isZoomed ? `${z.toFixed(1)}×` : '1×';
    elBtnVpZoomReset.classList.toggle('is-zoomed', isZoomed);
    elBtnVpZoomReset.title = isZoomed ? 'Reset zoom to fit whole farm (0)' : 'Whole farm fit (1×)';
  }
  if (elBtnVpZoomIn) elBtnVpZoomIn.disabled = (camState.targetZoom || 1) >= 5.45;
  if (elBtnVpZoomOut) elBtnVpZoomOut.disabled = (camState.targetZoom || 1) <= 1.03;
  if (elBtnVpFullscreen) {
    elBtnVpFullscreen.classList.toggle('is-active', isFullscreenMode);
    elBtnVpFullscreen.setAttribute('aria-pressed', String(isFullscreenMode));
    elBtnVpFullscreen.textContent = isFullscreenMode ? '✕' : '⛶';
    elBtnVpFullscreen.title = isFullscreenMode ? 'Exit Full-Screen (Esc / F)' : 'Enter Full-Screen (F)';
    elBtnVpFullscreen.setAttribute('aria-label', isFullscreenMode ? 'Exit full screen' : 'Enter full screen');
  }
  canvasIllustrated.classList.toggle('is-pannable', !camState.dragging);
  canvasIllustrated.classList.toggle('is-dragging', camState.dragging);
}

function getNativeFullscreenElement() {
  if (typeof document === 'undefined') return null;
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function applyFullscreenUIState(active) {
  isFullscreenMode = Boolean(active);
  if (typeof document !== 'undefined') {
    document.body.classList.toggle('is-fullscreen', isFullscreenMode);
  }
  updateCamUI();
  requestAnimationFrame(() => {
    drawStaticPlan();
    drawIllustratedFrame();
    if (almanacGrid && almanacState.open) almanacGrid.render();
  });
}

function setFullscreenMode(enable) {
  const want = Boolean(enable);
  const root = document.documentElement;
  if (want) {
    if (viewMode === 'gallery' || viewMode === 'workbench') {
      setViewMode('illustrated');
    }
    applyFullscreenUIState(true);
    // Use native Fullscreen API when supported (Desktop + Android); iOS Safari falls back smoothly to `body.is-fullscreen`!
    const req = root?.requestFullscreen || root?.webkitRequestFullscreen;
    if (typeof req === 'function' && !getNativeFullscreenElement()) {
      try {
        const res = req.call(root);
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {
        // Fallback viewport full-screen is already active
      }
    }
  } else {
    applyFullscreenUIState(false);
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (typeof exit === 'function' && getNativeFullscreenElement()) {
      try {
        const res = exit.call(document);
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {
        // Already exited
      }
    }
  }
}

function toggleFullscreenMode() {
  setFullscreenMode(!isFullscreenMode);
}

function resetCamera(instant = false) {
  camState.followFarmer = false;
  camState.followKind = 'farmer';
  camState.followIdx = -1;
  camState.followKey = null;
  camState.targetZoom = 1;
  camState.targetPanU = 0;
  camState.targetPanV = 0;
  if (instant) {
    camState.zoom = 1;
    camState.panU = 0;
    camState.panV = 0;
  }
  updateCamUI();
}

function setCameraZoom(nextZoom, anchorClientX = null, anchorClientY = null) {
  const clamped = Math.max(1, Math.min(5.5, nextZoom));
  if (clamped <= 1.02) {
    resetCamera(false);
    return;
  }
  if (anchorClientX !== null && anchorClientY !== null && currentParcel) {
    const rect = canvasIllustrated.getBoundingClientRect();
    const cssW = rect.width || 1200;
    const cssH = rect.height || 675;
    const mx = anchorClientX - rect.left;
    const my = anchorClientY - rect.top;
    const curVp = createIllustratedViewport(
      currentParcel.bounds,
      cssW,
      cssH,
      camState.targetZoom,
      camState.targetPanU,
      camState.targetPanV
    );
    const uAtMouse = (mx - curVp.originX) / curVp.scale;
    const vAtMouse = (my - curVp.originY) / curVp.scale;
    const newScale = curVp.baseScale * clamped;
    const nextPanU = uAtMouse - curVp.centerU - (mx - cssW * 0.5) / newScale;
    const nextPanV = vAtMouse - curVp.centerV - (my - cssH * 0.52) / newScale;
    const c = clampCameraPan(clamped, nextPanU, nextPanV);
    camState.targetPanU = c.panU;
    camState.targetPanV = c.panV;
  } else {
    const c = clampCameraPan(clamped, camState.targetPanU, camState.targetPanV);
    camState.targetPanU = c.panU;
    camState.targetPanV = c.panV;
  }
  camState.targetZoom = clamped;
  updateCamUI();
}

function getTodayBirthdayFarmerIds() {
  const ids = new Set();
  if (!currentParcel?.farmers?.length) return ids;
  const doy = almanacState.dayOfYear || 1;
  for (const f of currentParcel.farmers) {
    const b = getFarmerBirthday(f);
    if (b && b.dayOfYear === doy) ids.add(f.id);
  }
  if (forceBirthday && ids.size === 0 && currentParcel.farmers[0]) {
    ids.add(currentParcel.farmers[0].id);
  }
  return ids;
}

function getActiveBoostSets(nowSec = getWorldTimeSec()) {
  const petCuddleBoostIds = new Set();
  for (const [fid, exp] of farmerPetBoostUntil.entries()) {
    if (exp > nowSec) petCuddleBoostIds.add(fid);
    else farmerPetBoostUntil.delete(fid);
  }
  const benchRelaxBoostIds = new Set();
  for (const [fid, exp] of farmerBenchBoostUntil.entries()) {
    if (exp > nowSec) benchRelaxBoostIds.add(fid);
    else farmerBenchBoostUntil.delete(fid);
  }
  const loveBoostIds = new Set();
  for (const [fid, exp] of farmerLoveBoostUntil.entries()) {
    if (exp > nowSec) loveBoostIds.add(fid);
    else farmerLoveBoostUntil.delete(fid);
  }
  const birthdayBoostIds = getTodayBirthdayFarmerIds();
  for (const [fid, exp] of farmerBirthdayBoostUntil.entries()) {
    if (exp > nowSec) birthdayBoostIds.add(fid);
    else farmerBirthdayBoostUntil.delete(fid);
  }
  const bouquetBoostIds = new Set();
  for (const [fid, exp] of farmerBouquetBoostUntil.entries()) {
    if (exp > nowSec) bouquetBoostIds.add(fid);
    else farmerBouquetBoostUntil.delete(fid);
  }
  const picnicBoostIds = new Set();
  for (const [fid, exp] of farmerPicnicBoostUntil.entries()) {
    if (exp > nowSec) picnicBoostIds.add(fid);
    else farmerPicnicBoostUntil.delete(fid);
  }
  for (const [fid, exp] of farmerStargazeBoostUntil.entries()) {
    if (exp > nowSec) picnicBoostIds.add(fid);
    else farmerStargazeBoostUntil.delete(fid);
  }
  const pieBoostIds = new Set();
  for (const [fid, exp] of farmerPieBoostUntil.entries()) {
    if (exp > nowSec) pieBoostIds.add(fid);
    else farmerPieBoostUntil.delete(fid);
  }
  const ciderBoostIds = new Set();
  for (const [fid, exp] of farmerCiderBoostUntil.entries()) {
    if (exp > nowSec) ciderBoostIds.add(fid);
    else farmerCiderBoostUntil.delete(fid);
  }
  const heartbreakPenaltyIds = new Set();
  for (const [fid, exp] of farmerHeartbreakUntil.entries()) {
    if (exp > nowSec) heartbreakPenaltyIds.add(fid);
    else farmerHeartbreakUntil.delete(fid);
  }
  const uneasyPenaltyIds = new Set();
  for (const [fid, exp] of farmerUneasyUntil.entries()) {
    if (exp > nowSec) uneasyPenaltyIds.add(fid);
    else farmerUneasyUntil.delete(fid);
  }
  const comfortBoostIds = new Set();
  for (const [fid, exp] of farmerComfortBoostUntil.entries()) {
    if (exp > nowSec) comfortBoostIds.add(fid);
    else farmerComfortBoostUntil.delete(fid);
  }
  const poopPenaltyIds = new Set();
  for (const [fid, exp] of farmerPoopPenaltyUntil.entries()) {
    if (exp > nowSec) poopPenaltyIds.add(fid);
    else farmerPoopPenaltyUntil.delete(fid);
  }
  return {
    petCuddleBoostIds,
    benchRelaxBoostIds,
    loveBoostIds,
    birthdayBoostIds,
    bouquetBoostIds,
    picnicBoostIds,
    pieBoostIds,
    ciderBoostIds,
    heartbreakPenaltyIds,
    uneasyPenaltyIds,
    comfortBoostIds,
    poopPenaltyIds,
  };
}

/** Last farmer states from the illustrated frame — used for mood contagion without recursive crew eval. */
let lastContagionFarmerStates = [];

function rememberFarmerStatesForContagion(states) {
  lastContagionFarmerStates = Array.isArray(states) ? states : [];
}

/** Nearby farmers gently lift or dim each other's mood (one-shot blend from live positions). */
function computeNearbyMoodContagion() {
  const byId = Object.create(null);
  if (!currentParcel?.farmers?.length) return byId;
  const states = lastContagionFarmerStates;
  if (!states.length) return byId;
  const farmers = currentParcel.farmers;
  const baseHap = farmers.map((f, i) => {
    const st = states[i];
    if (!st?.visible || st.indoors || st.state === 'sleeping') return null;
    let h = 55;
    if (st.happyGlow) h += 12;
    if (st.state === 'heartbroken_shock') h -= 22;
    if (st.state === 'kissing' || st.state === 'lovers_picnic' || st.state === 'lovers_stargaze') h += 16;
    if (st.state === 'comforting') h += 10;
    if (st.state === 'stepped_in_poop') h -= 12;
    return { id: f.id, pos: st.pos, h };
  });
  for (let i = 0; i < baseHap.length; i++) {
    const me = baseHap[i];
    if (!me) continue;
    let sum = 0;
    let n = 0;
    for (let j = 0; j < baseHap.length; j++) {
      if (i === j || !baseHap[j]) continue;
      const d = Math.hypot(me.pos[0] - baseHap[j].pos[0], me.pos[1] - baseHap[j].pos[1]);
      if (d <= 5.5) {
        sum += baseHap[j].h;
        n += 1;
      }
    }
    if (n <= 0) continue;
    const avg = sum / n;
    const delta = Math.max(-8, Math.min(8, Math.round((avg - 55) * 0.22)));
    if (delta !== 0) byId[me.id] = delta;
  }
  return byId;
}

function getCurrentCrewProfile() {
  if (!currentParcel) return { crew: [], avgHarvestMult: 1 };
  const dayIdx = currentAlmanac ? Math.max(0, Math.min(364, almanacState.dayOfYear - 1)) : 0;
  const dayInfo = currentAlmanac?.days?.[dayIdx] || null;
  const effectiveEv = activeEvent || dayInfo?.cropEvent || dayInfo?.event || null;
  const {
    petCuddleBoostIds,
    benchRelaxBoostIds,
    loveBoostIds,
    birthdayBoostIds,
    bouquetBoostIds,
    picnicBoostIds,
    pieBoostIds,
    ciderBoostIds,
    heartbreakPenaltyIds,
    uneasyPenaltyIds,
    comfortBoostIds,
    poopPenaltyIds,
  } = getActiveBoostSets();
  const nearbyMoodById = computeNearbyMoodContagion();
  return evaluateParcelCrewProfile(currentParcel, {
    year: almanacState.year,
    dayOfYear: almanacState.dayOfYear,
    weather,
    activeEvent: effectiveEv,
    moodNonce,
    paydayState: economyRuntime?.paydayState || null,
    petCuddleBoostIds,
    benchRelaxBoostIds,
    loveBoostIds,
    birthdayBoostIds,
    uneasyPenaltyIds,
    comfortBoostIds,
    nearbyMoodById,
    bouquetBoostIds,
    picnicBoostIds,
    pieBoostIds,
    ciderBoostIds,
    heartbreakPenaltyIds,
    poopPenaltyIds,
    relationshipGraph,
  });
}

function getHeroFarmerTarget(timeSec) {
  if (!currentParcel || !currentParcel.farmers?.length) return null;
  const currentWorldHours =
    almanacState.year * 8760 + (almanacState.dayOfYear - 1) * 24 + almanacState.hour;
  const nightSleep = !forceSkating && !forceFishing && !forceIceFishing && !forceStargaze && isNightSleepHour(almanacState.hour, lighting);
  const skatingActive =
    !nightSleep &&
    !forceIceFishing &&
    isIceSkatingActive(currentParcel, season, activePhenology, forceSkating, {
      timeSec,
      worldHours: currentWorldHours,
    });
  const fishingActive =
    !nightSleep && !skatingActive && isFishingBreakActive(currentParcel, season, weather, activePhenology, forceFishing);
  const crewProfile = getCurrentCrewProfile();
  const states = evaluateParcelFarmers(currentParcel, timeSec, {
    season,
    worldHours: currentWorldHours,
    skatingActive,
    forceSkating,
    fishingActive,
    forceFishing,
    forceIceFishing,
    forceSquareDance,
    forceSquareRomance,
    forceCampfire,
    birthdayFarmerIds: getTodayBirthdayFarmerIds(),
    forceBirthday,
    forceLoversBouquet,
    forceLoversPicnic,
    forceStargaze,
    forceNightcap,
    forceSmokeCircle,
    forceBench,
    forceCoupleBench,
    forceDrama,
    weather,
    nightSleep,
    crewProfiles: crewProfile.crew,
    relationshipGraph,
    campfirePos: getActiveCampfirePos(currentParcel, activeEvent),
    isFollower: isWorldSyncFollower(),
    wavingVillagers: getLastWavingVillagerHints(currentParcel),
  });
  // Support smooth Follow-Cam on Farmers, Farm Pets (dogs & cats), AND Visiting Villagers!
  if (camState.followKind === 'pet') {
    const rawFC = getActivePetCuddles(currentParcel);
    const petStates = evaluateParcelPets(currentParcel, timeSec, {
      activePetCuddles: [
        ...(rawFC instanceof Map ? rawFC.values() : Array.isArray(rawFC) ? rawFC : []),
        ...(getActiveVillagerPetCuddles(currentParcel) || []),
      ],
      nightSleep,
      worldHours: almanacState.year * 8760 + (almanacState.dayOfYear - 1) * 24 + almanacState.hour,
    });
    const pst = petStates[camState.followIdx];
    if (!pst || !pst.pos) return null;
    const [u, v] = worldToCameraSpace([pst.pos[0], pst.pos[1], (pst.pos[2] || 0) + 0.45]);
    return { u, v };
  }
  if (camState.followKind === 'villager') {
    const rawFC = getActivePetCuddles(currentParcel);
    const currentWorldHours = almanacState.year * 8760 + (almanacState.dayOfYear - 1) * 24 + almanacState.hour;
    const petStates = evaluateParcelPets(currentParcel, timeSec, {
      activePetCuddles: [
        ...(rawFC instanceof Map ? rawFC.values() : Array.isArray(rawFC) ? rawFC : []),
        ...(getActiveVillagerPetCuddles(currentParcel) || []),
      ],
      nightSleep,
      worldHours: currentWorldHours,
    });
    const villagers = evaluateParcelVillagers(currentParcel, timeSec, {
      nightSleep,
      weather,
      hasStock: economyRuntime ? economyRuntime.goods.some((g) => (economyRuntime.stock[g.id] || 0) > 0) : true,
      farmerStates: states,
      petStates,
      petPoops: getParcelPetPoops(currentParcel, currentWorldHours),
      forceActivity: forceSquareDance ? 'square_dance' : null,
      activeEvent,
      bakerPos: getActivePieBakerPos(currentParcel, activeEvent, timeSec)?.pos || null,
      ciderStandPos: getActiveCiderStandPos(currentParcel, activeEvent),
    });
    const vst = villagers.find((v) => (v.visitKey || v.villager?.id) === camState.followKey);
    if (!vst || !vst.pos) {
      // Visitor finished their stroll & left the farm — gently release Follow-Cam!
      camState.followFarmer = false;
      camState.followKind = 'farmer';
      camState.followKey = null;
      updateCamUI();
      if (selectedCharacter?.kind === 'villager' && selectedCharacter.key === camState.followKey) {
        setSelectedCharacter(null);
        renderSelectedFarmerCard();
      }
      return null;
    }
    const [u, v] = worldToCameraSpace([vst.pos[0], vst.pos[1], (vst.pos[2] || 0) + 0.72]);
    return { u, v };
  }
  if (camState.followKind === 'guest') {
    const guests = getFollowableEventGuests(currentParcel, activeEvent, timeSec);
    const guest = guests.find((g) => g.key === camState.followKey);
    if (!guest?.pos) {
      camState.followFarmer = false;
      camState.followKind = 'farmer';
      camState.followKey = null;
      updateCamUI();
      if (selectedCharacter?.kind === 'guest') {
        setSelectedCharacter(null);
        renderSelectedFarmerCard();
      }
      return null;
    }
    const [u, v] = worldToCameraSpace([guest.pos[0], guest.pos[1], (guest.pos[2] || 0) + 0.72]);
    return { u, v };
  }
  // Lock cleanly onto one hero farmer (preferring skater/angler when active, else Meadow Gardener) so camera NEVER whips across the map!
  if (camState.followIdx < 0 || camState.followIdx >= currentParcel.farmers.length) {
    let idx = skatingActive
      ? states.findIndex((s) => s.state === 'skating')
      : forceIceFishing
      ? states.findIndex((s) => s.state === 'ice_fishing' || s.state === 'ice_drilling' || s.onFrozenIce)
      : fishingActive
      ? states.findIndex((s) => s.state === 'fishing')
      : currentParcel.farmers.findIndex((f) => f.entersHouse);
    if (idx < 0) idx = 0;
    camState.followIdx = idx;
  }
  const st = states[camState.followIdx];
  if (!st || !st.pos) return null;
  const [u, v] = worldToCameraSpace([st.pos[0], st.pos[1], (st.pos[2] || 0) + 0.75]);
  return { u, v };
}

const almanacGrid = canvasAlmanac
  ? createAlmanacGridController(canvasAlmanac, {
      onSelectDay(day) {
        if (almanacState.testDayJumpEnabled) {
          almanacState.playing = false;
          almanacState.inspectDay = null;
          setAlmanacMoment(day, almanacState.hour);
        } else {
          // View-only in normal live mode: inspect that day's forecast/holiday without time-traveling!
          almanacState.inspectDay = day === almanacState.dayOfYear ? null : day;
          updateAlmanacReadout();
        }
      },
      onHoverDay(day) {
        almanacState.hoverDay = day;
        updateAlmanacReadout();
      },
    })
  : null;

function updateAlmanacReadout() {
  if (!currentAlmanac || !elAlmDateTitle) return;
  const shownDay = almanacState.hoverDay || almanacState.inspectDay || almanacState.dayOfYear;
  const dayInfo = currentAlmanac.days[Math.max(0, Math.min(364, shownDay - 1))];
  const desc = describeAlmanacMoment(dayInfo, almanacState.hour);
  const isPreview = Boolean(almanacState.hoverDay || almanacState.inspectDay);
  if (elAlmDaySummary) {
    elAlmDaySummary.hidden = !isPreview;
  }
  elAlmDateTitle.textContent = isPreview ? desc.title : desc.title;
  elAlmDateSub.textContent = desc.sub;
  if (elTestDaySlider) elTestDaySlider.value = String(almanacState.dayOfYear);
  if (elTestDayLabel) elTestDayLabel.textContent = `${formatDayOfYear(almanacState.dayOfYear)} (D${almanacState.dayOfYear})`;

  // Prominent Day Weather Forecast Banner directly above the Almanac grid!
  const hrWx = evaluateWeatherAtHour(dayInfo, almanacState.hour);
  const hrTemp = evaluateTemperatureAtHour(dayInfo, almanacState.hour);
  const hrLight = evaluateLightingAtHour(dayInfo, almanacState.hour).lighting;
  const wxIcon =
    hrWx === 'snow'
      ? '❄️'
      : hrWx === 'rain'
      ? '🌧️'
      : hrWx === 'blossoms'
      ? dayInfo.season === 'autumn'
        ? '🍂'
        : '🌸'
      : hrLight === 'moonlit'
      ? '🌙'
      : hrLight === 'golden'
      ? '🌅'
      : '☀️';
  const wxWord =
    hrWx === 'snow'
      ? 'Snowfall'
      : hrWx === 'rain'
      ? 'Gentle Rain'
      : hrWx === 'blossoms'
      ? dayInfo.season === 'autumn'
        ? 'Drifting Leaves'
        : 'Drifting Petals'
      : hrLight === 'moonlit'
      ? 'Clear Starry Night'
      : hrLight === 'golden'
      ? 'Golden Hour Skies'
      : 'Clear Skies';
  if (elAlmWxIcon) elAlmWxIcon.textContent = wxIcon;
  if (elAlmWxTitle) {
    elAlmWxTitle.textContent = `${wxWord} · ${hrTemp.tempF}°F (${hrTemp.tempC}°C)`;
  }
  if (elAlmWxSub) {
    const evLabel = dayInfo.event ? ` · ★ ${dayInfo.event.shortName}` : dayInfo.cropEvent ? ` · ${dayInfo.cropEvent.icon} ${dayInfo.cropEvent.shortName}` : '';
    const sunHrs = Math.floor(dayInfo.daylightHours);
    const sunMins = Math.round((dayInfo.daylightHours - sunHrs) * 60);
    elAlmWxSub.textContent = `${dayInfo.phaseLabel} · ${hrTemp.feelLabel} · ${sunHrs}h ${sunMins}m sun${evLabel}`;
  }

  const solarGrad = buildSolarBarGradient(dayInfo);
  if (elAlmSolarTrack) {
    elAlmSolarTrack.style.background = solarGrad;
  }
  if (elAlmWxSolarBar) {
    elAlmWxSolarBar.style.background = solarGrad;
    elAlmWxSolarBar.title = `24h light cycle · Sunrise ${formatHour12(dayInfo.sunriseHour)} · Sunset ${formatHour12(dayInfo.sunsetHour)}`;
  }
  if (elAlmWxSolarNeedle) {
    const pct = Math.max(1, Math.min(99, (almanacState.hour / 24) * 100));
    elAlmWxSolarNeedle.style.left = `${pct.toFixed(2)}%`;
  }
  if (canvasSolarWeather && almanacState.open) {
    renderHourlyWeatherStrip(canvasSolarWeather, dayInfo, almanacState.hour);
  }
  if (elAlmHourSlider && document.activeElement !== elAlmHourSlider) {
    elAlmHourSlider.value = String(almanacState.hour);
  }
  if (elAlmSolarMeta) {
    elAlmSolarMeta.textContent = desc.solar;
  }
  if (elBtnAlmPlay) {
    elBtnAlmPlay.classList.toggle('is-active', almanacState.playing);
    elBtnAlmPlay.setAttribute('aria-pressed', String(almanacState.playing));
    elBtnAlmPlay.textContent = almanacState.playing ? '❚❚ Pause' : '▶ Play';
  }
  if (elAlmEventsBar) {
    const curEvId = almanacState.driven && activeEvent ? activeEvent.id : '';
    for (const chip of elAlmEventsBar.querySelectorAll('.alm-ev-chip')) {
      chip.classList.toggle('is-active', chip.dataset.eventId === curEvId);
    }
  }
  renderAlmanacRolloverAndWallet();
  updateDatePill();
}

function setAlmanacTab(tab) {
  const valid = ['calendar', 'farmers', 'wallet', 'farm', 'test'];
  almanacState.tab = valid.includes(tab) ? tab : 'calendar';
  const tabs = [
    [elBtnAlmTabCal, elAlmViewCalendar, 'calendar'],
    [elBtnAlmTabFarmers, elAlmViewFarmers, 'farmers'],
    [elBtnAlmTabWallet, elAlmViewWallet, 'wallet'],
    [elBtnAlmTabFarm, elAlmViewFarm, 'farm'],
    [elBtnAlmTabTest, elAlmViewTest, 'test'],
  ];
  for (const [btn, panel, key] of tabs) {
    const active = almanacState.tab === key;
    if (btn) {
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }
    if (panel) panel.hidden = !active;
  }
  if (almanacState.tab === 'calendar' && almanacGrid && currentAlmanac && almanacState.open) {
    requestAnimationFrame(() => {
      almanacGrid.setData(currentAlmanac, almanacState.dayOfYear);
      updateAlmanacReadout();
    });
  } else if (almanacState.tab === 'farm') {
    renderTraitsPlaque();
  } else {
    renderAlmanacRolloverAndWallet();
  }
}

const FARMER_SPEC_BY_ID = new Map(ARTAZEN_FARMERS.map((f) => [f.id, f]));

function buildFarmerAvatarSvg(assetId) {
  const s = FARMER_SPEC_BY_ID.get(assetId) || ARTAZEN_FARMERS[0];
  const skin = s.skin || '#f0c49b';
  const hair = s.hair || '#4a2e1b';
  const hairLight = s.hairLight || hair;
  const hat = s.hatColor || '#c89b48';
  const hatAcc = s.hatAccent || '#8b6830';
  const shirt = s.shirt || '#ece2cc';
  const main = s.main || '#4a6442';
  const hasHat = s.hat && s.hat !== 'none';
  const hs = s.hairStyle || '';
  const hatSvg = hasHat
    ? `<polygon points="3.5,10 14,7.4 24.5,10 23.2,11.6 4.8,11.6" fill="${hat}" stroke="#202e24" stroke-width="1.05" stroke-linejoin="round"/>
       <polygon points="8.6,10 10,4.8 18,4.8 19.4,10" fill="${hat}" stroke="#202e24" stroke-width="1.05" stroke-linejoin="round"/>
       <rect x="8.9" y="8.1" width="10.2" height="1.7" fill="${hatAcc}" stroke="#202e24" stroke-width="0.7"/>`
    : hs === 'high_bun_ribbon'
    ? `<rect x="10.6" y="3.2" width="6.8" height="4.2" fill="${hair}" stroke="#202e24" stroke-width="1"/>
       <rect x="10.2" y="6.2" width="7.6" height="1.6" fill="${hat}" stroke="#202e24" stroke-width="0.75"/>
       <polygon points="7.6,11.4 8.2,7.2 19.8,7.2 20.4,11.4 14,10.2" fill="${hair}" stroke="#202e24" stroke-width="1" stroke-linejoin="round"/>`
    : hs === 'curly_undercut'
    ? `<rect x="8" y="5.6" width="12" height="5.2" fill="${hair}" stroke="#202e24" stroke-width="1"/>
       <rect x="9.5" y="4.2" width="4.4" height="2.4" fill="${hairLight}" stroke="#202e24" stroke-width="0.8"/>
       <rect x="14.2" y="4.5" width="4.2" height="2.2" fill="${hair}" stroke="#202e24" stroke-width="0.8"/>`
    : hs === 'twin_braids'
    ? `<polygon points="7.5,11.4 8.2,6.8 19.8,6.8 20.5,11.4 14,9.8" fill="${hair}" stroke="#202e24" stroke-width="1" stroke-linejoin="round"/>
       <rect x="6.0" y="13.2" width="2.4" height="6.2" fill="${hairLight}" stroke="#202e24" stroke-width="0.9"/>
       <rect x="19.6" y="13.2" width="2.4" height="6.2" fill="${hairLight}" stroke="#202e24" stroke-width="0.9"/>`
    : `<polygon points="7.5,11.4 8.3,6.6 19.7,6.6 20.5,11.4 14,10.1" fill="${hair}" stroke="#202e24" stroke-width="1" stroke-linejoin="round"/>`;

  return `<svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true">
    <rect x="0" y="0" width="28" height="28" fill="#ebf3e8"/>
    <polygon points="0,0 16,0 0,14" fill="#f3f8f1"/>
    <polygon points="28,28 14,28 28,15" fill="#dfeadd"/>
    <rect x="5.2" y="19.8" width="17.6" height="8.2" fill="${shirt}" stroke="#202e24" stroke-width="1.15"/>
    <rect x="9.2" y="20.4" width="9.6" height="7.6" fill="${main}" stroke="#202e24" stroke-width="1.05"/>
    <rect x="9.5" y="19.6" width="2.1" height="2.4" fill="${main}" stroke="#202e24" stroke-width="0.8"/>
    <rect x="16.4" y="19.6" width="2.1" height="2.4" fill="${main}" stroke="#202e24" stroke-width="0.8"/>
    <rect x="7.4" y="9.2" width="13.2" height="10.2" fill="${hair}" stroke="#202e24" stroke-width="1"/>
    <rect x="8.6" y="9.4" width="10.8" height="10.2" fill="${skin}" stroke="#202e24" stroke-width="1.15"/>
    <polygon points="17.4,9.4 19.4,9.4 19.4,19.6 17.4,19.6" fill="rgba(32,20,12,0.12)"/>
    <rect x="10.4" y="13.0" width="2.1" height="2.5" fill="#1f1410"/>
    <rect x="15.5" y="13.0" width="2.1" height="2.5" fill="#1f1410"/>
    <rect x="10.7" y="13.3" width="0.85" height="0.85" fill="#f8f4ec"/>
    <rect x="15.8" y="13.3" width="0.85" height="0.85" fill="#f8f4ec"/>
    <rect x="9.3" y="15.8" width="1.9" height="1.3" fill="#e27664"/>
    <rect x="16.8" y="15.8" width="1.9" height="1.3" fill="#e27664"/>
    <rect x="13.4" y="15.2" width="1.2" height="1.2" fill="rgba(90,48,26,0.35)"/>
    ${hatSvg}
  </svg>`;
}

function temperPips(val) {
  return Math.max(1, Math.min(5, Math.round((Number(val) || 50) / 20)));
}

function temperDriveLabel(val) {
  if (val >= 78) return 'Hard-working';
  if (val >= 58) return 'Steady';
  if (val >= 38) return 'Easygoing';
  return 'Laid-back';
}

function temperShyLabel(val) {
  if (val >= 78) return 'Very shy';
  if (val >= 58) return 'Shy';
  if (val >= 42) return 'Balanced';
  if (val >= 25) return 'Outgoing';
  return 'Very outgoing';
}

function temperFunnyLabel(val) {
  if (val >= 78) return 'Hilarious';
  if (val >= 58) return 'Funny';
  if (val >= 42) return 'Balanced';
  if (val >= 25) return 'Serious';
  return 'Very serious';
}

function temperSummaryLine(t) {
  const drive = temperDriveLabel(t.work).toLowerCase();
  const social = temperShyLabel(t.shy).toLowerCase();
  const humor = temperFunnyLabel(t.funny).toLowerCase();
  return `${drive.replace(/^\w/, (c) => c.toUpperCase())}, ${social}, and ${humor}.`;
}

function renderMoodBlockHtml(member) {
  const hap = Number.isFinite(member?.happiness) ? member.happiness : 50;
  const hapClass = hap >= 72 ? 'is-high' : hap <= 35 ? 'is-low' : '';
  const drivers = (member?.happinessDrivers || []).slice(0, 2);
  return `
    <div class="fc-sec fc-mood">
      <div class="fc-sec-head">
        <span class="fc-kicker">Mood</span>
        <span class="fc-mood-val ${hapClass}">${member.mood?.label || 'Content'} · ${hap}/100</span>
      </div>
      <div class="fc-mood-track"><div class="fc-mood-fill ${hapClass}" style="width:${Math.max(6, hap)}%"></div></div>
      ${
        drivers.length
          ? `<div class="fc-mood-drivers">${drivers
              .map(
                (d) =>
                  `<span class="fc-chip ${d.delta >= 0 ? 'is-pos' : 'is-neg'}">${d.icon} ${d.label.split(' ')[0]} ${d.delta >= 0 ? '+' : ''}${d.delta}</span>`
              )
              .join('')}</div>`
          : ''
      }
    </div>
  `;
}

function renderTemperamentBarsHtml(member) {
  const t = member?.temperament || { work: 50, shy: 50, funny: 50 };
  const rows = [
    { key: 'work', label: 'Drive', val: t.work, cls: 'is-work', tip: 'Laid-back' },
    { key: 'shy', label: 'Shy', val: t.shy, cls: 'is-shy', tip: 'Outgoing' },
    { key: 'funny', label: 'Funny', val: t.funny, cls: 'is-funny', tip: 'Serious' },
  ];
  return `
    <div class="fc-sec fc-personality">
      <div class="fc-sec-head"><span class="fc-kicker">Personality</span></div>
      <p class="fc-pers-blurb">${temperSummaryLine(t)}</p>
      <div class="fc-temp">
        ${rows
          .map((r) => {
            const pips = temperPips(r.val);
            return `
              <div class="fc-temp-row">
                <span class="fc-temp-label">${r.label}</span>
                <div class="fc-temp-pips ${r.cls}" aria-label="${r.label} ${pips} of 5">
                  ${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= pips ? 'is-on' : ''}"></i>`).join('')}
                </div>
                <span class="fc-temp-tip">${r.tip}</span>
              </div>`;
          })
          .join('')}
      </div>
    </div>
  `;
}

function renderFarmerBondBarsHtml(farmerId) {
  if (!relationshipGraph || !farmerId) return '';
  const rels = relationshipGraph.getSummariesForFarmer(farmerId) || [];
  if (!rels.length) return '';
  return `
    <div class="fc-sec fc-bonds">
      <div class="fc-sec-head">
        <span class="fc-kicker">Relationships</span>
        <span class="fc-bond-legend">Enemy ← → Lover</span>
      </div>
      ${rels
        .map((r) => {
          const stageLabel = r.myTag?.label || r.badge?.label || 'Acquaintance';
          const stageColor = r.myTag?.color || r.badge?.color || '#5c6b5e';
          const pct = Math.max(2, Math.min(98, r.mySpectrumPct ?? 50));
          const initial = (r.otherName || '?').charAt(0).toUpperCase();
          return `
            <div class="fc-bond-row" title="${r.myName} → ${r.otherName}: ${stageLabel}">
              <div class="fc-bond-head">
                <span class="fc-bond-av" aria-hidden="true">${initial}</span>
                <span class="fc-bond-name">${r.otherName}</span>
                <span class="fc-bond-stage" style="color:${stageColor};border-color:${stageColor}33;background:${stageColor}14">${stageLabel}</span>
              </div>
              <div class="rel-spec-track fc-bond-track" aria-hidden="true">
                <span class="rel-spec-mid"></span>
                <span class="rel-marker is-me" style="left:${pct}%;background:${stageColor}"></span>
              </div>
            </div>`;
        })
        .join('')}
    </div>
  `;
}

function renderRelationshipSpectrumHtml(rels, { compact = false } = {}) {
  if (!rels || !rels.length) return '';
  const shown = compact ? rels.slice(0, 2) : rels.slice(0, 3);
  return `
    <div class="rel-bonds-box ${compact ? 'is-compact' : ''}">
      ${shown
        .map((r) => {
          const fmtNum = (n) => (n > 0 ? `+${n}` : `${n}`);
          const gap = Math.abs(r.mySpectrum - r.theirSpectrum);
          const asymHint =
            gap >= 14
              ? r.mySpectrum > r.theirSpectrum
                ? `${r.myName} feels warmer`
                : `${r.otherName} feels warmer`
              : 'Balanced';
          return `
            <div class="rel-bond-row" title="${r.myName} → ${r.otherName}: ${r.myTag.label} (${fmtNum(r.myFeeling)}, romance ${r.myRomance}) | ${r.otherName} → ${r.myName}: ${r.theirTag.label} (${fmtNum(r.theirFeeling)}, romance ${r.theirRomance}) · Pace: ${r.paceLabel} (${r.estTime})">
              <div class="rel-bond-head">
                <span class="rel-bond-who">${r.otherName}</span>
                <span class="rel-bond-stage" style="border-color:${r.badge.color}44;color:${r.badge.color}">${r.badge.emoji} ${r.dynamicLabel}</span>
                <span class="rel-bond-pace">${r.paceLabel}</span>
              </div>
              <div class="rel-spec-wrap">
                <div class="rel-spec-track">
                  <span class="rel-spec-mid"></span>
                  <span class="rel-marker is-me" style="left:${r.mySpectrumPct}%;background:${r.myTag.color}" title="${r.myName} → ${r.otherName}: ${r.myTag.label} (${fmtNum(r.mySpectrum)})"></span>
                  <span class="rel-marker is-them" style="left:${r.theirSpectrumPct}%;border-color:${r.theirTag.color}" title="${r.otherName} → ${r.myName}: ${r.theirTag.label} (${fmtNum(r.theirSpectrum)})"></span>
                </div>
                <div class="rel-spec-legend">
                  <span>Enemies</span>
                  <span>Friends</span>
                  <span>Lovers</span>
                </div>
                <div class="rel-spec-scores">
                  <span class="rel-dir-pill is-me"><i class="rel-dot-me" style="background:${r.myTag.color}"></i>${r.myName}→ ${r.myTag.emoji} ${r.myTag.label}</span>
                  <span class="rel-dir-pill is-them"><i class="rel-dot-them" style="border-color:${r.theirTag.color}"></i>${r.otherName}→ ${r.theirTag.emoji} ${r.theirTag.label}</span>
                  ${!compact ? `<span class="rel-asym-tag">${asymHint}</span>` : ''}
                </div>
                ${
                  r.bouquetCount > 0 ||
                  r.picnicCount > 0 ||
                  r.stargazeCount > 0 ||
                  r.choreCoverCount > 0 ||
                  r.privateLanguage ||
                  (r.keepsakes && r.keepsakes.length)
                    ? `<div class="ffc-milestones-row">${
                        r.bouquetCount > 0
                          ? `<span class="ffc-milestone-chip">💐 Bouquet${r.bouquetCount > 1 ? ` ×${r.bouquetCount}` : ''}</span>`
                          : ''
                      }${
                        r.picnicCount > 0
                          ? `<span class="ffc-milestone-chip">🧺 Lovers Picnic${r.picnicCount > 1 ? ` ×${r.picnicCount}` : ''}</span>`
                          : ''
                      }${
                        r.stargazeCount > 0
                          ? `<span class="ffc-milestone-chip">✨ Stargaze${r.stargazeCount > 1 ? ` ×${r.stargazeCount}` : ''}</span>`
                          : ''
                      }${
                        r.choreCoverCount > 0
                          ? `<span class="ffc-milestone-chip">🌾 Covered chores${r.choreCoverCount > 1 ? ` ×${r.choreCoverCount}` : ''}</span>`
                          : ''
                      }${
                        r.privateLanguage
                          ? `<span class="ffc-milestone-chip">${r.privateLanguage.icon || '🍃'} ${r.privateLanguage.phrase || 'Private habit'}</span>`
                          : ''
                      }${
                        (r.keepsakes || [])
                          .slice(0, 3)
                          .map((k) => `<span class="ffc-milestone-chip">${k.icon || '🕯️'} ${k.label}</span>`)
                          .join('')
                      }</div>`
                    : ''
                }
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderAlmanacRolloverAndWallet() {
  if (!currentParcel || !currentAlmanac) return;
  const rolloverNow = isNewYearsRolloverHour(almanacState.dayOfYear, almanacState.hour);
  if (elAlmYearLabel) elAlmYearLabel.textContent = String(almanacState.year);
  if (elAlmRolloverBar) {
    elAlmRolloverBar.hidden = !rolloverNow;
    elAlmRolloverBar.classList.toggle('is-rollover-active', rolloverNow);
  }
  if (elAlmRolloverStatus && rolloverNow) {
    const rollTxt = almanacState.rerollNonce > 0 ? ` · Roll #${almanacState.rerollNonce + 1}` : '';
    elAlmRolloverStatus.textContent = `✨ New Year's Hour (Jan 1 · 12:00–12:59 AM) — Random events unlocked for ${almanacState.year}${rollTxt}!`;
  }
  if (elBtnAlmRerollYear) elBtnAlmRerollYear.hidden = !rolloverNow;

  if (!economyRuntime || economyRuntime.seed !== currentParcel.seed || economyRuntime.year !== almanacState.year) {
    economyRuntime = createFarmEconomyRuntime(currentParcel, almanacState.year, {
      startingFunds: currentFarmBirth?.startingFunds,
      bornAtRealMs: currentFarmBirth?.bornAtRealMs,
      birthTimeLabel: currentFarmBirth ? formatHour12(currentFarmBirth.startHour) : undefined,
    });
  }

  const dayIdx = Math.max(0, Math.min(364, almanacState.dayOfYear - 1));
  const dayInfo = currentAlmanac.days[dayIdx];
  const tempInfo = evaluateTemperatureAtHour(dayInfo, almanacState.hour);
  const effectiveEv = activeEvent || dayInfo.cropEvent || dayInfo.event || null;
  const crewProfile = getCurrentCrewProfile();
  const mods = evaluateEconomicModifiers(currentParcel, {
    season,
    weather,
    tempC: tempInfo.tempC,
    activeEvent: effectiveEv,
    crewHarvestMult: crewProfile.avgHarvestMult,
  });
  const ytd = computeYearToDateEconomy(
    currentParcel,
    currentAlmanac,
    almanacState.dayOfYear,
    almanacState.hour,
    activeEvent?.kind === 'crop' ? activeEvent : null
  );
  const totalBalance = economyRuntime.liveEarned;
  const fmtMoney = (n) => `$${Math.round(n).toLocaleString()}`;
  const payroll = computeCrewPayroll(currentParcel);
  const paydayInfo = getNextPaydayInfo(almanacState.dayOfYear);

  if (elAlmWalletPillBal) elAlmWalletPillBal.textContent = fmtMoney(totalBalance);
  if (elWalletBalance) elWalletBalance.textContent = fmtMoney(totalBalance);
  if (elWalletYtdSub) {
    const startPart = economyRuntime.startingFunds > 0 ? `Start ${fmtMoney(economyRuntime.startingFunds)} · ` : '';
    elWalletYtdSub.textContent =
      economyRuntime.totalEarned > 0 || economyRuntime.totalPayroll > 0
        ? `${startPart}Sales +${fmtMoney(economyRuntime.totalEarned)} · Pay −${fmtMoney(economyRuntime.totalPayroll)}`
        : `${startPart}Visitors buy stocked goods at the Stand`;
  }
  if (elWalletPayday) {
    elWalletPayday.textContent = paydayInfo.isPaydayToday
      ? 'Today! 🎉'
      : `In ${paydayInfo.daysUntil} ${paydayInfo.daysUntil === 1 ? 'day' : 'days'}`;
  }
  if (elWalletPaydaySub) {
    const nCrew = payroll.items.length;
    elWalletPaydaySub.textContent = `Every 14d · ${fmtMoney(payroll.totalWage)} for ${nCrew} ${nCrew === 1 ? 'farmer' : 'farmers'}`;
  }
  if (elWalletToday) elWalletToday.textContent = `${economyRuntime.deliveredCount}`;
  if (elWalletAvgSub) {
    elWalletAvgSub.textContent = `${economyRuntime.fishCount} fish · ${mods.combinedMult.toFixed(2)}× market`;
  }
  if (elWalletMult) {
    elWalletMult.textContent = `${mods.combinedMult.toFixed(2)}×`;
    elWalletMult.style.color =
      mods.combinedMult >= 1.25 ? '#26783e' : mods.combinedMult <= 0.85 ? '#a63e2e' : '';
  }
  if (elWalletMultSub) {
    elWalletMultSub.textContent = mods.notes[0] || `${season} · ${weather}`;
    elWalletMultSub.title = mods.notes.join(' · ');
  }
  if (elWalletFates) {
    elWalletFates.textContent = `${ytd.boonCount} Boons · ${ytd.mishapCount} Mishaps`;
  }
  if (elWalletProjSub) {
    const liveBirthMoment = currentAlmanac && currentFarmBirth
      ? getFarmNowMoment(currentAlmanac, new Date(), currentFarmBirth)
      : null;
    elWalletProjSub.textContent = liveBirthMoment
      ? `Founded ${liveBirthMoment.foundedRealLabel} · ${liveBirthMoment.ageLabel}`
      : `Est. ${fmtMoney(ytd.annualProjection)} / ${almanacState.year}`;
  }
  if (elWalletModPill) {
    elWalletModPill.textContent = effectiveEv
      ? `${effectiveEv.icon || '★'} ${effectiveEv.shortName}`
      : `${weather} · ${tempInfo.tempF}°F`;
  }

  if (elWalletGoodsList) {
    elWalletGoodsList.innerHTML = economyRuntime.goods
      .map((g) => {
        const qty = economyRuntime.stock[g.id] || 0;
        const pct = Math.min(100, Math.round((qty / 12) * 100));
        const honeyBonus = g.role === 'honey' ? mods.honeyMult : 1;
        const livePrice = Math.max(2, Math.round(g.basePrice * mods.priceMult * honeyBonus));
        return `
          <div class="wg-row">
            <span class="wg-icon">${g.icon}</span>
            <div class="wg-info">
              <div class="wg-name-row">
                <span>${g.name}</span>
                <span class="wg-price">$${livePrice}/${g.unit}</span>
              </div>
              <div class="wg-bar-track"><div class="wg-bar-fill" style="width:${pct}%;background:${g.color}"></div></div>
            </div>
            <span class="wg-qty">${qty}</span>
          </div>
        `;
      })
      .join('');
  }

  if (elWalletLogList) {
    if (!economyRuntime.log.length) {
      elWalletLogList.innerHTML = `<div class="wlog-empty">Watch your farmers carry harvests &amp; fresh fish to the Roadside Farm Stand to earn coins!</div>`;
    } else {
      elWalletLogList.innerHTML = economyRuntime.log
        .map((entry) => {
          const amtHtml =
            entry.amount > 0
              ? `<span class="wlog-amt">+$${entry.amount}</span>`
              : entry.amount < 0
              ? `<span class="wlog-amt is-payroll">−$${Math.abs(entry.amount)}</span>`
              : entry.kind === 'payroll'
              ? `<span class="wlog-amt is-payroll">IOU</span>`
              : `<span class="wlog-amt is-stock">to stand</span>`;
          return `
            <div class="wlog-row">
              <span class="wlog-left">
                <span>${entry.icon}</span>
                <span class="wlog-text" title="${entry.text}">${entry.text}</span>
                <span class="wlog-time">${entry.time}</span>
              </span>
              ${amtHtml}
            </div>
          `;
        })
        .join('');
    }
  }

  if (elWalletCrewList) {
    const timeSec = getWorldTimeSec();
    const currentWorldHours =
      almanacState.year * 8760 + (almanacState.dayOfYear - 1) * 24 + almanacState.hour;
    const nightSleep = !forceSkating && !forceFishing && !forceIceFishing && !forceStargaze && isNightSleepHour(almanacState.hour, lighting);
    const skatingNow =
      !nightSleep &&
      !forceIceFishing &&
      isIceSkatingActive(currentParcel, season, activePhenology, forceSkating, {
        timeSec,
        worldHours: currentWorldHours,
      });
    const fishingNow =
      !nightSleep && !skatingNow && isFishingBreakActive(currentParcel, season, weather, activePhenology, forceFishing);
    const burglarNow = evaluateNightBurglar(currentParcel, timeSec, {
      nightSleep,
      lighting,
      weather,
      worldHours: currentWorldHours,
      crewProfiles: crewProfile.crew,
    });
    const liveStates = evaluateParcelFarmers(currentParcel, timeSec, {
      season,
      worldHours: currentWorldHours,
      skatingActive: skatingNow,
      forceSkating,
      fishingActive: fishingNow,
      forceFishing,
      forceIceFishing,
      forceSquareDance,
      forceSquareRomance,
      forceCampfire,
      forceBench,
      forceCoupleBench,
      forceDrama,
      forceNightcap,
      forceSmokeCircle,
      weather,
      nightSleep,
      crewProfiles: crewProfile.crew,
      burglarState: burglarNow,
      relationshipGraph,
      campfirePos: getActiveCampfirePos(currentParcel, activeEvent),
      isFollower: isWorldSyncFollower(),
      wavingVillagers: getLastWavingVillagerHints(currentParcel),
    });
    if (elFarmersCrewTitle) {
      const n = crewProfile.crew.length;
      elFarmersCrewTitle.textContent = `${n} ${n === 1 ? 'Farmer' : 'Farmers'} on ${currentParcel.title}`;
    }
    if (elFarmersCrewSub) {
      elFarmersCrewSub.textContent = `Avg ${crewProfile.avgHarvestMult.toFixed(2)}× harvest · mood, personality & bonds`;
    }
    elWalletCrewList.innerHTML = crewProfile.crew
      .map((member, idx) =>
        buildFarmerSummaryCardHtml(idx, {
          member,
          liveState: liveStates[idx],
          focused: focusedFarmerIdx === idx,
        })
      )
      .join('');
    if (focusedFarmerIdx >= 0 && almanacState.open && almanacState.tab === 'farmers') {
      requestAnimationFrame(() => {
        const card = elWalletCrewList?.querySelector(`[data-farmer-card-idx="${focusedFarmerIdx}"]`);
        card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }

    if (elFarmersSplitGrid) elFarmersSplitGrid.classList.add('is-solo');
    renderFarmGossipFeeds();
  }
  renderSelectedFarmerCard();
  renderFarmerSummaryFloat({ statusOnly: true });
  updateLiveGossipDockVisibility();
  lastRenderedWalletVersion = economyRuntime.version;
}

function buildFarmerSummaryCardHtml(idx, { member = null, liveState = null, focused = false, showClose = false } = {}) {
  const crewProfile = member ? null : getCurrentCrewProfile();
  const m = member || crewProfile?.crew?.[idx];
  if (!m) return '';
  const fObj = currentParcel?.farmers?.[idx];
  const st = liveState;
  const actLabel = getFarmerActivityLabel(st) || '🌿 Tending';
  const actShort = actLabel.replace(/^[^\s]+\s/, '');
  const effClass =
    m.effectiveHarvestMult >= 1.12 ? 'is-high' : m.effectiveHarvestMult <= 0.88 ? 'is-low' : '';
  const breakVal = Number.isFinite(m.breakShare) ? m.breakShare : m.personality?.breakTendency ?? 0.5;
  const breakPct = Math.max(14, Math.min(100, Math.round(breakVal * 100)));
  const isFollowingMe = camState.followFarmer && camState.followKind === 'farmer' && camState.followIdx === idx;
  const moodDot = m.happiness >= 72 ? 'is-good' : m.happiness <= 35 ? 'is-low' : 'is-mid';
  const harvestHint =
    m.effectiveHarvestMult >= 1.12 ? '↑ strong' : m.effectiveHarvestMult <= 0.88 ? '↓ below avg' : 'on pace';
  const breakHint = breakPct >= 70 ? 'rested' : breakPct <= 40 ? 'busy' : 'balanced';
  const titleTip = `${m.personality?.summary || ''} · ${m.mood?.label} (${m.happiness}/100, ${m.effectiveHarvestMult.toFixed(2)}×)`;
  return `
    <div class="wcrew-card fc-card ${focused ? 'is-focused' : ''}" data-farmer-card-idx="${idx}" title="${titleTip}">
      <div class="fc-head">
        <span class="fc-avatar wcrew-avatar">
          ${buildFarmerAvatarSvg(fObj?.assetId)}
          <i class="fc-status-dot ${moodDot}" aria-hidden="true"></i>
        </span>
        <div class="fc-head-copy">
          <div class="fc-title-row">
            <span class="wcrew-name fc-name">${m.name}</span>
            <div class="fc-head-actions">
              <button type="button" class="wcrew-follow-btn fc-follow ${isFollowingMe ? 'is-following' : ''}" data-follow-idx="${idx}" title="${isFollowingMe ? 'Unfollow' : 'Follow'}">${isFollowingMe ? 'Following' : '⌖ Follow'}</button>
              ${showClose ? '<button type="button" class="fc-float-close" data-summary-close aria-label="Close summary">×</button>' : ''}
            </div>
          </div>
          <div class="fc-sub">${actShort} · $${m.biweeklyWage} / 2 wk${m.cozyBadge ? ` · ${m.cozyBadge}` : ''}${m.paydayBadge ? ` · ${m.paydayBadge}` : ''}</div>
        </div>
      </div>
      ${renderMoodBlockHtml(m)}
      <div class="fc-stat-grid">
        <div class="fc-stat ${effClass}">
          <span class="fc-stat-label">Harvest</span>
          <strong class="fc-stat-val">${m.effectiveHarvestMult.toFixed(2)}×</strong>
          <span class="fc-stat-hint ${effClass}">${harvestHint}</span>
        </div>
        <div class="fc-stat">
          <span class="fc-stat-label">Breaks</span>
          <strong class="fc-stat-val">${breakPct}%</strong>
          <span class="fc-stat-hint is-breaks">${breakHint}</span>
        </div>
      </div>
      ${renderTemperamentBarsHtml(m)}
      ${renderFarmerBondBarsHtml(m.farmerId)}
    </div>
  `;
}

function buildGossipPillsHtml() {
  if (!relationshipGraph) return '';
  const sum = relationshipGraph.getRelationshipSummary();
  const pills = [];
  if (sum.couples > 0) pills.push(`<span class="gossip-pill is-love">💞 ${sum.couples}</span>`);
  if (sum.crushes > 0) pills.push(`<span class="gossip-pill is-love">💘 ${sum.crushes}</span>`);
  if (sum.friends > 0) pills.push(`<span class="gossip-pill">🤝 ${sum.friends}</span>`);
  if (sum.visitorBonds > 0) pills.push(`<span class="gossip-pill">👋 ${sum.visitorBonds}</span>`);
  if (sum.rivals > 0) pills.push(`<span class="gossip-pill is-drama">⚡ ${sum.rivals}</span>`);
  if (sum.heartbroken > 0) pills.push(`<span class="gossip-pill is-drama">💔 ${sum.heartbroken}</span>`);
  if (!pills.length) pills.push('<span class="gossip-pill">👋</span>');
  return pills.join('');
}

function noteFarmDiary(partial) {
  if (!currentParcel?.seed || !partial?.text) return null;
  const entry = pushFarmDiaryEntry(currentParcel.seed, {
    ...partial,
    time: partial.time || formatHour12(almanacState.hour),
  });
  if (entry) renderFarmGossipFeeds();
  return entry;
}

function buildGossipListHtml({ maxRows = 12, emptyHub = false } = {}) {
  const entries = mergeFarmFeedEntries(
    currentParcel?.seed,
    relationshipGraph?.log || [],
    maxRows
  );
  if (!entries.length) {
    return emptyHub
      ? '<div class="farm-gossip-empty">Farm Feed logs hellos, dances, bandits, mishaps &amp; shared moments as they happen.</div>'
      : '<div class="farm-gossip-empty">Waiting for today’s farm stories…</div>';
  }
  return entries
    .map(
      (ev) => `
      <div class="farm-gossip-row is-${ev.kind || 'life'}">
        <span>${ev.icon || '🌾'} ${ev.text}</span>
        ${ev.time ? `<span class="farm-gossip-time">${ev.time}</span>` : ''}
      </div>`
    )
    .join('');
}

function renderFarmGossipFeeds() {
  const pillsHtml = buildGossipPillsHtml();
  if (elFarmGossipPills) elFarmGossipPills.innerHTML = pillsHtml;
  if (elFarmGossipList) elFarmGossipList.innerHTML = buildGossipListHtml({ maxRows: 16, emptyHub: true });
  if (elLiveGossipPills) elLiveGossipPills.innerHTML = pillsHtml;
  if (elLiveGossipList) elLiveGossipList.innerHTML = buildGossipListHtml({ maxRows: 8, emptyHub: false });
  requestAnimationFrame(() => updateLiveCornerStack());
}

function updateLiveCornerStack() {
  if (typeof document === 'undefined') return;
  const gap = 8;
  const gossipVisible = Boolean(elLiveGossipDock && !elLiveGossipDock.hidden);
  const badgeVisible = Boolean(elFarmerFocusCard && !elFarmerFocusCard.hidden);
  const summaryVisible = Boolean(elFarmerSummaryFloat && !elFarmerSummaryFloat.hidden);
  const gossipH = gossipVisible ? Math.ceil(elLiveGossipDock.getBoundingClientRect().height || 0) : 0;
  const badgeH = badgeVisible ? Math.ceil(elFarmerFocusCard.getBoundingClientRect().height || 0) : 0;
  // Farmer chip sits just above Farm Feed (measured height — no reserved empty gap when feed is short).
  const belowBadge = gossipH > 0 ? gossipH + gap : 0;
  // Summary sits above chip + feed.
  const belowSummary =
    (gossipH > 0 ? gossipH + gap : 0) + (badgeH > 0 ? badgeH + gap : summaryVisible ? 48 : 0);
  const root = document.documentElement;
  root.style.setProperty('--live-stack-below-badge', `${belowBadge}px`);
  root.style.setProperty('--live-stack-below-summary', `${belowSummary}px`);
  // Remeasure once after layout if the badge just appeared — first paint can be 0-height.
  if (badgeVisible && badgeH < 8) {
    requestAnimationFrame(() => {
      const h = Math.ceil(elFarmerFocusCard.getBoundingClientRect().height || 0);
      if (h > 0) {
        const nextSummary = (gossipH > 0 ? gossipH + gap : 0) + h + gap;
        root.style.setProperty('--live-stack-below-summary', `${nextSummary}px`);
      }
    });
  }
}

function updateLiveGossipDockVisibility() {
  const onFarm = viewMode === 'illustrated' || viewMode === 'split';
  const hubOpen = Boolean(almanacState?.open);
  const showDock = onFarm && !hubOpen && liveGossipPinned;
  if (elLiveGossipDock) elLiveGossipDock.hidden = !showDock;
  if (typeof document !== 'undefined') {
    document.body.classList.toggle('has-live-gossip', showDock);
    document.body.classList.remove('gossip-dock-collapsed');
  }
  // Measure after show/hide so the follow chip stacks tight on top of gossip.
  requestAnimationFrame(() => updateLiveCornerStack());
}

function pinGossipToFarm() {
  liveGossipPinned = true;
  setFarmFeedPinnedPreference(true);
  renderFarmGossipFeeds();
  if (almanacState.open) toggleAlmanac(false);
  updateLiveGossipDockVisibility();
  showToast('Farm Feed pinned — close with × anytime');
}

function dismissLiveGossip() {
  if (!liveGossipPinned) return;
  liveGossipPinned = false;
  setFarmFeedPinnedPreference(false);
  updateLiveGossipDockVisibility();
}

function getFarmerActivityLabel(st) {
  return st?.state === 'sleeping'
    ? '💤 Sleeping'
    : st?.state === 'indoors'
    ? '🏠 In House'
    : st?.state === 'birthday_star'
    ? '🎂 Birthday Star!'
    : st?.state === 'birthday_cheer'
    ? '🎉 Birthday Party'
    : st?.state === 'bouquet_give' || st?.state === 'bouquet_receive'
    ? '💐 Wildflower Bouquet'
    : st?.state === 'lovers_picnic'
    ? '🧺 Lovers Picnic'
    : st?.state === 'lovers_stargaze'
    ? '✨ Stargazing'
    : st?.state === 'bench_date'
    ? '🪑💕 Bench Date'
    : st?.state === 'bench_relaxing'
    ? '🪑 Relaxing by Creek'
    : st?.state === 'apologizing'
    ? '🕊️ Making Up'
    : st?.state === 'comforting'
    ? '🍲 Checking In'
    : st?.state === 'kissing'
    ? '💕 Kissing'
    : st?.state === 'flirting'
    ? '✨ Flirting'
    : st?.state === 'joking'
    ? '😂 Joking'
    : st?.state === 'chatting'
    ? '💬 Chatting'
    : st?.state === 'heartbroken_shock'
    ? '💔 Heartbroken'
    : st?.benchPhase === 'walk_to_bench'
    ? '🪑 To Bench'
    : st?.state === 'petting_pet'
    ? st?.pettingKind === 'cat_farm'
      ? '🐱 Petting Cat'
      : '🐶 Petting Dog'
    : st?.state === 'ice_drilling'
    ? '⛏️ Cutting Ice Hole'
    : st?.state === 'ice_fishing'
    ? '🧊🎣 Ice Fishing'
    : st?.state === 'fishing'
    ? '🎣 Fishing'
    : st?.fishingPhase === 'walk_to_pond'
    ? '🎣 To Pond'
    : st?.carryingGood === 'fish'
    ? '🐟 To Stand'
    : st?.state === 'skating'
    ? '⛸ Skating'
    : st?.state === 'milling'
    ? '⚙️ Milling Flour'
    : st?.state === 'checking_wheel' || st?.state === 'entering_mill' || st?.state === 'exiting_mill'
    ? '🔧 Millwheel'
    : st?.state === 'inside_barn' || st?.state === 'entering_barn' || st?.state === 'exiting_barn'
    ? '🏚 Inside Barn'
    : st?.state === 'feeding_chickens'
    ? '🐔 Feeding Hens'
    : st?.state === 'tending_animals'
    ? '🐑 Tending Flock'
    : st?.state === 'barn_chores'
    ? '🌾 Barn Chores'
    : st?.state === 'harvesting'
    ? '🌾 Harvesting'
    : st?.carryingGood
    ? '🧺 Carrying'
    : '🌿 Tending';
}

function getLiveFarmerStatesNow() {
  if (!currentParcel) return [];
  const tSec = getWorldTimeSec();
  const crewProfile = getCurrentCrewProfile();
  const currentWorldHours =
    almanacState.year * 8760 + (almanacState.dayOfYear - 1) * 24 + almanacState.hour;
  const nightSleep = !forceSkating && !forceFishing && !forceIceFishing && !forceStargaze && isNightSleepHour(almanacState.hour, lighting);
  const skatingNow =
    !nightSleep &&
    !forceIceFishing &&
    isIceSkatingActive(currentParcel, season, activePhenology, forceSkating, {
      timeSec: tSec,
      worldHours: currentWorldHours,
    });
  const fishingNow =
    !nightSleep &&
    !skatingNow &&
    isFishingBreakActive(currentParcel, season, weather, activePhenology, forceFishing);
  const dayInfoNow = currentAlmanac?.days?.[Math.max(0, Math.min(364, (almanacState.dayOfYear || 1) - 1))];
  const tempInfo = dayInfoNow ? evaluateTemperatureAtHour(dayInfoNow, almanacState.hour) : null;
  const barnContext = evaluateParcelBarnAnimals(currentParcel, tSec, {
    weather,
    lighting,
    tempC: tempInfo?.tempC,
  });
  const rawFC1 = getActivePetCuddles(currentParcel);
  const petStates = evaluateParcelPets(currentParcel, tSec, {
    activePetCuddles: [
      ...(rawFC1 instanceof Map ? rawFC1.values() : Array.isArray(rawFC1) ? rawFC1 : []),
      ...(getActiveVillagerPetCuddles(currentParcel) || []),
    ],
    nightSleep,
    worldHours: currentWorldHours,
    isFollower: isWorldSyncFollower(),
  });
  const petPoops = getParcelPetPoops(currentParcel, currentWorldHours);
  const states = evaluateParcelFarmers(currentParcel, tSec, {
    season,
    worldHours: currentWorldHours,
    skatingActive: skatingNow,
    forceSkating,
    fishingActive: fishingNow,
    forceFishing,
    forceIceFishing,
    forceSquareDance,
    forceSquareRomance,
    forceCampfire,
    birthdayFarmerIds: getTodayBirthdayFarmerIds(),
    forceBirthday,
    forceLoversBouquet,
    forceLoversPicnic,
    forceStargaze,
    forceNightcap,
    forceSmokeCircle,
    forceBench,
    forceCoupleBench,
    forceDrama,
    forcePetCuddle,
    weather,
    nightSleep,
    crewProfiles: crewProfile.crew,
    barnContext,
    petStates,
    petPoops,
    relationshipGraph,
    campfirePos: getActiveCampfirePos(currentParcel, activeEvent),
    isFollower: isWorldSyncFollower(),
    wavingVillagers: getLastWavingVillagerHints(currentParcel),
  });
  rememberFarmerStatesForContagion(states);
  return states;
}

const DOG_BREED_NAMES = ['Golden Farm Retriever', 'Border Collie', 'Spotted Barn Hound'];
const CAT_BREED_NAMES = ['Ginger Barn Tabby', 'Tuxedo Farm Cat', 'Calico Meadow Cat'];

function getLivePetsAndVillagersNow(farmerStates = null) {
  if (!currentParcel) return { petStates: [], villagers: [] };
  const tSec = getWorldTimeSec();
  const currentWorldHours = almanacState.year * 8760 + (almanacState.dayOfYear - 1) * 24 + almanacState.hour;
  const nightSleep = !forceSkating && !forceFishing && !forceIceFishing && !forceStargaze && isNightSleepHour(almanacState.hour, lighting);
  const rawFC = getActivePetCuddles(currentParcel);
  const petStates = evaluateParcelPets(currentParcel, tSec, {
    activePetCuddles: [
      ...(rawFC instanceof Map ? rawFC.values() : Array.isArray(rawFC) ? rawFC : []),
      ...(getActiveVillagerPetCuddles(currentParcel) || []),
    ],
    nightSleep,
    worldHours: currentWorldHours,
  });
  const fStates = farmerStates || getLiveFarmerStatesNow();
  const villagers = evaluateParcelVillagers(currentParcel, tSec, {
    nightSleep,
    weather,
    hasStock: economyRuntime ? economyRuntime.goods.some((g) => (economyRuntime.stock[g.id] || 0) > 0) : true,
    farmerStates: fStates,
    petStates,
    petPoops: getParcelPetPoops(currentParcel, currentWorldHours),
    forceActivity: forceSquareDance ? 'square_dance' : null,
    activeEvent,
    bakerPos: getActivePieBakerPos(currentParcel, activeEvent, tSec)?.pos || null,
    ciderStandPos: getActiveCiderStandPos(currentParcel, activeEvent),
  });
  return { petStates, villagers };
}

function getPetActivityLabel(pet, st) {
  if (!st) return '🐾 Exploring';
  if (st.state === 'sleeping') return st.sleepShelter === 'barn' ? '💤 Napping in Barn' : '💤 Napping in Cottage';
  if (st.goingToBed) return '🌙 Heading to Bed';
  if (st.state === 'being_petted') return `💛 Cuddles with ${st.pettedBy || 'a friend'}!`;
  if (st.state === 'pooping') return '💩 Nature Call';
  if (st.state === 'walking') return pet?.assetId === 'cat_farm' ? '🐾 Prowling the Farm' : '🐾 Trotting Around';
  if (st.state === 'sniffing') return '👃 Sniffing Around';
  return pet?.assetId === 'cat_farm' ? '😺 Lounging Cozy' : '🐶 Resting Happy';
}

function getVillagerActivityLabel(vst) {
  if (!vst) return '🚶 Visiting';
  if (vst.dancing) return vst.meadowDance ? '🎶 Dancing in the Meadow' : '🎶 Dancing in Farm Square';
  if (vst.fishing) return '🎣 Fishing by the Water';
  if (vst.picnicking) return '🧺 Enjoying a Meadow Picnic';
  if (vst.pettingPet) return '💛 Petting a Farm Pet';
  if (vst.drinkingCider || vst.holdingMug) return '🍎 Sipping Fair Cider';
  if (vst.gotCider && vst.dancing) return '🎶 Cider-Happy Dancing';
  if (vst.holdingPie || vst.gotPie) return '🥧 Enjoying Fair Pie';
  if (vst.activity === 'bench' && vst.phase === 'sitting_bench') return '🪑 Relaxing on the Bench';
  if (vst.browsing) return '🛍️ Browsing Farm Stand';
  if (vst.carryingBag) return '🛍️ Carrying Fresh Harvest';
  if (vst.activity === 'square_dance' && vst.phase === 'walking_to_activity') return '🎶 Heading to Farm Square';
  if (vst.activity === 'picnic' && vst.phase === 'walking_to_activity') return '🧺 Heading to Picnic Spot';
  if (vst.activity === 'fish' && vst.phase === 'walking_to_activity') return '🎣 Walking to Fishing Bank';
  if (vst.activity === 'pet_dog' && vst.phase === 'walking_to_activity') return '🐾 Going to Pet a Friend';
  if (vst.activity === 'bench' && vst.phase === 'walking_to_activity') return '🪑 Heading to River Bench';
  return '🚶 Strolling Through Farm';
}

function getAllInspectableCharacters() {
  if (!currentParcel) return [];
  const list = [];
  const farmers = currentParcel.farmers || [];
  for (let i = 0; i < farmers.length; i++) {
    list.push({ kind: 'farmer', idx: i, key: farmers[i].id || String(i) });
  }
  const pets = currentParcel.fauna?.pets || [];
  for (let i = 0; i < pets.length; i++) {
    list.push({ kind: 'pet', idx: i, key: pets[i].id || `pet_${i}` });
  }
  const { villagers } = getLivePetsAndVillagersNow();
  for (const vst of villagers) {
    if (!vst || vst.isBurglar) continue;
    list.push({ kind: 'villager', idx: -1, key: vst.visitKey || vst.villager?.id });
  }
  for (const g of getFollowableEventGuests(currentParcel, activeEvent, getWorldTimeSec())) {
    list.push({ kind: 'guest', idx: -1, key: g.key, name: g.name, icon: g.icon });
  }
  return list;
}

function characterMatchKey(a, b) {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'villager' || a.kind === 'guest') return a.key === b.key;
  return a.idx === b.idx;
}

function cycleSelectedCharacter(delta = 1) {
  const all = getAllInspectableCharacters();
  if (all.length === 0) return;
  let curIdx = -1;
  if (selectedCharacter) {
    curIdx = all.findIndex((c) => characterMatchKey(c, selectedCharacter));
  }
  const next = all[(curIdx + delta + all.length) % all.length];
  setSelectedCharacter(next);
  if (camState.followFarmer) {
    camState.followKind = next.kind;
    camState.followIdx = next.idx ?? -1;
    camState.followKey = next.key ?? null;
    if (next.kind === 'pet' && camState.targetZoom < 2.6) camState.targetZoom = 2.65;
    else if (camState.targetZoom < 2.2) camState.targetZoom = 2.4;
    updateCamUI();
  }
  renderSelectedFarmerCard();
}

function startFollowForCharacter(target) {
  if (!target || !currentParcel) return;
  camState.followFarmer = true;
  camState.followKind = target.kind;
  camState.followIdx = target.idx ?? -1;
  camState.followKey = target.key ?? null;
  const minZoom = target.kind === 'pet' ? 2.55 : 2.3;
  if (camState.targetZoom < minZoom) camState.targetZoom = minZoom;
  updateCamUI();
}

function stopFollowCharacter() {
  camState.followFarmer = false;
  camState.followKind = 'farmer';
  camState.followIdx = -1;
  camState.followKey = null;
  updateCamUI();
}

function toggleFollowForSelected(target = selectedCharacter) {
  if (!target || !currentParcel) return;
  const isSame =
    camState.followFarmer &&
    camState.followKind === target.kind &&
    (target.kind === 'villager' || target.kind === 'guest'
      ? camState.followKey === target.key
      : camState.followIdx === target.idx);
  if (isSame) {
    // Gently unlock Follow-Cam right where you are so you can pan freely without snapping out!
    stopFollowCharacter();
  } else {
    startFollowForCharacter(target);
  }
  renderSelectedFarmerCard();
  renderAlmanacRolloverAndWallet();
}

function getSelectedCharacterChipInfo() {
  if (!selectedCharacter || !currentParcel) return null;
  if (selectedCharacter.kind === 'pet') {
    const pets = currentParcel.fauna?.pets || [];
    const pet = pets[selectedCharacter.idx];
    if (!pet) return null;
    const isDog = pet.assetId === 'dog_farm';
    const breed = isDog
      ? DOG_BREED_NAMES[(pet.variant ?? 0) % DOG_BREED_NAMES.length]
      : CAT_BREED_NAMES[(pet.variant ?? 0) % CAT_BREED_NAMES.length];
    return { icon: isDog ? '🐶' : '🐱', name: breed, kindLabel: isDog ? 'Farm Dog' : 'Barn Cat' };
  }
  if (selectedCharacter.kind === 'villager') {
    const { villagers } = getLivePetsAndVillagersNow();
    const vst = villagers.find((v) => !v.isBurglar && (v.visitKey || v.villager?.id) === selectedCharacter.key);
    if (!vst) return null;
    const castId = vst.villager?.id;
    const bonds =
      castId && relationshipGraph?.getSummariesForVisitor
        ? relationshipGraph.getSummariesForVisitor(castId)
        : [];
    const top = bonds[0];
    const activity = getVillagerActivityLabel(vst);
    let kindLabel = activity || 'Visitor';
    if (top) {
      const tag = top.myTag?.label || top.badge?.label || 'Acquaintance';
      kindLabel = `👋 Knows ${top.otherName} · ${tag}`;
    } else if (vst.waving) {
      kindLabel = '👋 Waving hello';
    }
    return { icon: '🚶', name: vst.villager?.name || 'Townsfolk', kindLabel };
  }
  if (selectedCharacter.kind === 'guest') {
    const guests = getFollowableEventGuests(currentParcel, activeEvent, getWorldTimeSec());
    const guest = guests.find((g) => g.key === selectedCharacter.key);
    if (!guest) return null;
    return { icon: guest.icon || '⭐', name: guest.name || 'Guest', kindLabel: 'Guest' };
  }
  const fObj = currentParcel.farmers?.[selectedFarmerIdx];
  if (!fObj) return null;
  const crewProfile = getCurrentCrewProfile();
  const member = crewProfile.crew?.[selectedFarmerIdx];
  const mood = member?.mood;
  const hap = Number.isFinite(member?.happiness) ? member.happiness : null;
  const moodLabel = mood
    ? `${mood.emoji || ''} ${mood.label || 'Mood'}${hap != null ? ` · ${hap}` : ''}`.trim()
    : member?.personality?.label || 'Farmer';
  return {
    iconHtml: buildFarmerAvatarSvg(fObj.assetId),
    name: fObj.shortName || fObj.name || member?.shortName || 'Farmer',
    kindLabel: moodLabel,
    moodId: mood?.id || null,
    happiness: hap,
  };
}

function renderSelectedFarmerCard({ statusOnly = false } = {}) {
  if (!elFarmerFocusCard) return;
  if (viewMode !== 'illustrated' || !currentParcel || !selectedCharacter) {
    elFarmerFocusCard.hidden = true;
    elFarmerFocusCard.dataset.renderedKey = '';
    if (typeof document !== 'undefined') document.body.classList.remove('has-focus-card');
    requestAnimationFrame(() => updateLiveCornerStack());
    return;
  }

  const info = getSelectedCharacterChipInfo();
  if (!info) {
    setSelectedCharacter(null);
    elFarmerFocusCard.hidden = true;
    elFarmerFocusCard.dataset.renderedKey = '';
    if (typeof document !== 'undefined') document.body.classList.remove('has-focus-card');
    requestAnimationFrame(() => updateLiveCornerStack());
    return;
  }

  const isFollowingMe =
    camState.followFarmer &&
    camState.followKind === selectedCharacter.kind &&
    (selectedCharacter.kind === 'villager' || selectedCharacter.kind === 'guest'
      ? camState.followKey === selectedCharacter.key
      : camState.followIdx === selectedCharacter.idx);
  const renderKey = `chip:${selectedCharacter.kind}:${selectedCharacter.key || selectedCharacter.idx}:${isFollowingMe ? 1 : 0}:${info.name}:${info.kindLabel || ''}:${info.happiness ?? ''}`;
  if (statusOnly && elFarmerFocusCard.dataset.renderedKey === renderKey && !elFarmerFocusCard.hidden) {
    return;
  }

  if (typeof document !== 'undefined') document.body.classList.add('has-focus-card');
  elFarmerFocusCard.hidden = false;
  elFarmerFocusCard.dataset.renderedKey = renderKey;
  const avatarInner = info.iconHtml || info.icon || '👤';
  const moodClass = info.moodId ? ` is-mood-${info.moodId}` : '';
  const openHint =
    selectedCharacter.kind === 'farmer'
      ? 'Open farmer profile'
      : isFollowingMe
      ? 'Click to unfollow'
      : 'Click to follow';
  elFarmerFocusCard.innerHTML = `
    <button type="button" class="follow-chip ${isFollowingMe ? 'is-following' : ''}${moodClass}" data-focus-open-profile title="${openHint}">
      <span class="follow-chip-avatar">${avatarInner}</span>
      <span class="follow-chip-copy">
        <strong class="follow-chip-name">${info.name}</strong>
        <span class="follow-chip-meta">${info.kindLabel || ''}</span>
      </span>
    </button>
    <button type="button" class="follow-chip-close" data-focus-close aria-label="Clear selection">×</button>
  `;
  requestAnimationFrame(() => updateLiveCornerStack());
}

function closeFarmerSummaryFloat() {
  farmerSummaryOpen = false;
  focusedFarmerIdx = -1;
  if (elFarmerSummaryFloat) {
    elFarmerSummaryFloat.hidden = true;
    elFarmerSummaryFloat.innerHTML = '';
  }
  if (typeof document !== 'undefined') document.body.classList.remove('has-farmer-summary');
  requestAnimationFrame(() => updateLiveCornerStack());
}

function renderFarmerSummaryFloat({ statusOnly = false } = {}) {
  if (!elFarmerSummaryFloat) return;
  if (
    !farmerSummaryOpen ||
    viewMode === 'gallery' ||
    viewMode === 'workbench' ||
    !currentParcel ||
    focusedFarmerIdx < 0 ||
    !currentParcel.farmers?.[focusedFarmerIdx]
  ) {
    if (elFarmerSummaryFloat && !elFarmerSummaryFloat.hidden) {
      elFarmerSummaryFloat.hidden = true;
      elFarmerSummaryFloat.innerHTML = '';
    }
    if (typeof document !== 'undefined') document.body.classList.remove('has-farmer-summary');
    return;
  }
  const liveStates = getLiveFarmerStatesNow();
  const html = buildFarmerSummaryCardHtml(focusedFarmerIdx, {
    liveState: liveStates[focusedFarmerIdx],
    focused: true,
    showClose: true,
  });
  const key = `${focusedFarmerIdx}:${camState.followIdx}:${liveStates[focusedFarmerIdx]?.state || ''}`;
  if (statusOnly && elFarmerSummaryFloat.dataset.renderedKey === key && !elFarmerSummaryFloat.hidden) {
    return;
  }
  elFarmerSummaryFloat.hidden = false;
  elFarmerSummaryFloat.dataset.renderedKey = key;
  elFarmerSummaryFloat.innerHTML = html;
  if (typeof document !== 'undefined') document.body.classList.add('has-farmer-summary');
  requestAnimationFrame(() => updateLiveCornerStack());
}

function openFarmerProfileFromBadge(target = selectedCharacter) {
  if (!target) return;
  if (target.kind === 'farmer' && Number.isFinite(target.idx)) {
    if (farmerSummaryOpen && focusedFarmerIdx === target.idx) {
      closeFarmerSummaryFloat();
      renderSelectedFarmerCard();
      return;
    }
    focusedFarmerIdx = target.idx;
    farmerSummaryOpen = true;
    if (!camState.followFarmer || camState.followKind !== 'farmer' || camState.followIdx !== target.idx) {
      camState.followFarmer = true;
      camState.followKind = 'farmer';
      camState.followIdx = target.idx;
      camState.followKey = null;
      updateCamUI();
    }
    renderFarmerSummaryFloat();
    renderSelectedFarmerCard();
    return;
  }
  // Pets / villagers / guests: badge still toggles follow.
  toggleFollowForSelected(target);
  renderSelectedFarmerCard();
}

function hitTestCharacterAtClientPoint(clientX, clientY, isTouch = false) {
  if (!currentParcel || viewMode !== 'illustrated') return null;
  const rect = canvasIllustrated.getBoundingClientRect();
  const px = clientX - rect.left;
  const py = clientY - rect.top;
  if (px < 0 || py < 0 || px > rect.width || py > rect.height) return null;

  const vp = createIllustratedViewport(
    currentParcel.bounds,
    rect.width || 1200,
    rect.height || 675,
    camState.zoom,
    camState.panU,
    camState.panV
  );
  const fStates = getLiveFarmerStatesNow();
  const { petStates, villagers } = getLivePetsAndVillagersNow(fStates);

  let best = null;
  let bestDist = Infinity;
  const touchPad = isTouch ? 1.38 : 1.0;

  // 1. Farmers
  const halfW = Math.max(26, vp.scale * 1.1) * touchPad;
  const headH = Math.max(52, vp.scale * 2.5) * touchPad;
  const footPad = Math.max(14, vp.scale * 0.55) * touchPad;
  for (let i = 0; i < fStates.length; i++) {
    const st = fStates[i];
    if (!st || !st.visible || (st.opacity ?? 1) <= 0.1) continue;
    const [sx, sy] = vp.project(st.pos);
    const dx = px - sx;
    const dy = py - (sy - headH * 0.42);
    if (Math.abs(dx) <= halfW && py >= sy - headH && py <= sy + footPad) {
      const d = Math.hypot(dx, dy);
      if (d < bestDist) {
        bestDist = d;
        best = { kind: 'farmer', idx: i, key: currentParcel.farmers[i]?.id || String(i) };
      }
    }
  }

  // 2. Visiting Villagers
  for (const vst of villagers) {
    if (!vst || vst.isBurglar || !vst.pos) continue;
    const [vx, vy] = vp.project(vst.pos);
    const dx = px - vx;
    const dy = py - (vy - headH * 0.42);
    if (Math.abs(dx) <= halfW && py >= vy - headH && py <= vy + footPad) {
      const d = Math.hypot(dx, dy);
      if (d < bestDist) {
        bestDist = d;
        best = { kind: 'villager', idx: -1, key: vst.visitKey || vst.villager?.id };
      }
    }
  }

  // 3. Farm Pets (Dogs & Cats)
  const petHalfW = Math.max(22, vp.scale * 0.88) * touchPad;
  const petHeadH = Math.max(30, vp.scale * 1.45) * touchPad;
  for (let i = 0; i < petStates.length; i++) {
    const pst = petStates[i];
    if (!pst || pst.visible === false || (pst.opacity ?? 1) <= 0.1 || !pst.pos) continue;
    const [psx, psy] = vp.project(pst.pos);
    const dx = px - psx;
    const dy = py - (psy - petHeadH * 0.35);
    if (Math.abs(dx) <= petHalfW && py >= psy - petHeadH && py <= psy + footPad) {
      const d = Math.hypot(dx, dy);
      if (d < bestDist) {
        bestDist = d;
        best = { kind: 'pet', idx: i, key: currentParcel.fauna?.pets?.[i]?.id || `pet_${i}` };
      }
    }
  }

  // 4. Holiday / guest characters (Village Pie Baker, Bell Ringer, Peddler, …)
  for (const guest of getFollowableEventGuests(currentParcel, activeEvent, getWorldTimeSec())) {
    if (!guest?.pos) continue;
    const [gx, gy] = vp.project([guest.pos[0], guest.pos[1], guest.pos[2] || 0]);
    const dx = px - gx;
    const dy = py - (gy - headH * 0.42);
    if (Math.abs(dx) <= halfW && py >= gy - headH && py <= gy + footPad) {
      const d = Math.hypot(dx, dy);
      if (d < bestDist) {
        bestDist = d;
        best = { kind: 'guest', idx: -1, key: guest.key, name: guest.name, icon: guest.icon };
      }
    }
  }

  return best;
}

function updateDatePill() {
  if (!elDatePill || !currentAlmanac) return;
  elDatePill.hidden = almanacState.open;
  elDatePill.dataset.season = season;
  elDatePill.dataset.light = lighting;
  elDatePill.classList.toggle('is-event', !!(almanacState.driven && activeEvent));

  const shownDay = almanacState.dayOfYear;
  const shownHour = almanacState.hour;
  const farmToday = getFarmNowMoment(currentAlmanac, new Date(), currentFarmBirth);
  const isToday = shownDay === farmToday.dayOfYear;
  const dayInfo = currentAlmanac.days[Math.max(0, Math.min(364, shownDay - 1))];
  const { tempF } = evaluateTemperatureAtHour(dayInfo, shownHour);

  const seasonWord =
    season === 'spring'
      ? 'Spring'
      : season === 'summer'
      ? 'Summer'
      : season === 'autumn'
      ? 'Autumn'
      : 'Winter';
  const weatherWord =
    weather === 'blizzard'
      ? 'Blizzard'
      : weather === 'snow'
      ? 'Snow'
      : weather === 'storm'
      ? 'Storm'
      : weather === 'rain'
      ? 'Rain'
      : weather === 'blossoms'
      ? season === 'autumn'
        ? 'Leaves'
        : 'Petals'
      : lighting === 'moonlit'
      ? 'Moonlit'
      : lighting === 'golden'
      ? 'Golden Hour'
      : 'Clear';

  const pillTimeSec = getWorldTimeSec();
  const pillWorldHours =
    almanacState.year * 8760 + (shownDay - 1) * 24 + shownHour;
  const activeIceHole =
    currentParcel && season === 'winter'
      ? getActiveIceFishingHole(currentParcel, pillTimeSec, {
          season,
          worldHours: pillWorldHours,
        })
      : null;
  const iceFishingNow = Boolean(
    currentParcel?.pond && season === 'winter' && (forceIceFishing || activeIceHole)
  );
  const skatingNow =
    !iceFishingNow &&
    isIceSkatingActive(currentParcel, season, activePhenology, forceSkating, {
      timeSec: pillTimeSec,
      worldHours: pillWorldHours,
      weather,
    });
  const fishingNow =
    !skatingNow &&
    !iceFishingNow &&
    isFishingBreakActive(currentParcel, season, weather, activePhenology, forceFishing);
  const rolloverNow = isNewYearsRolloverHour(shownDay, shownHour);
  const sealGlyph =
    rolloverNow
      ? '🎆'
      : almanacState.driven && activeEvent
      ? activeEvent.icon || '✦'
      : iceFishingNow
      ? '🎣'
      : skatingNow
      ? '⛸'
      : forceFishing && fishingNow
      ? '🎣'
      : lighting === 'moonlit'
      ? '☾'
      : weather === 'blizzard'
      ? '🌨'
      : weather === 'snow'
      ? '❄'
      : weather === 'storm'
      ? '⛈'
      : weather === 'rain'
      ? '☂'
      : weather === 'blossoms'
      ? season === 'autumn'
        ? '❧'
        : '✿'
      : '☀';

  if (elDatePillSeal) elDatePillSeal.textContent = sealGlyph;
  if (elDatePillKicker) {
    if (rolloverNow) {
      elDatePillKicker.textContent = `✨ New Year's Roll Hour · ${almanacState.year}`;
    } else if (almanacState.driven && activeEvent) {
      elDatePillKicker.textContent = `★ ${activeEvent.shortName} · ${tempF}°F`;
    } else if (iceFishingNow) {
      const remLabel =
        activeIceHole && !activeIceHole.activeFisher
          ? `Ice Hole (${Math.max(1, Math.ceil(activeIceHole.remainingMinutes))}m)`
          : 'Ice Fishing';
      elDatePillKicker.textContent = `${isToday ? 'Today · ' : ''}${remLabel} · ${tempF}°F`;
    } else if (skatingNow) {
      elDatePillKicker.textContent = `${isToday ? 'Today · ' : ''}Ice Skating · ${tempF}°F`;
    } else if (forceFishing && fishingNow) {
      elDatePillKicker.textContent = `${isToday ? 'Today · ' : ''}Pond Fishing · ${tempF}°F`;
    } else if (isToday) {
      elDatePillKicker.textContent = `Today · ${seasonWord} · ${tempF}°F`;
    } else {
      elDatePillKicker.textContent = `${seasonWord} · ${weatherWord} · ${tempF}°F`;
    }
  }
  if (elDatePillMain) {
    elDatePillMain.textContent = `${formatDayOfYear(shownDay)} · ${formatHour12(shownHour)}`;
  }
  if (elDatePillSub) {
    elDatePillSub.textContent = `🧭 ${currentAlmanac.latitudeLabel} · ${currentAlmanac.climateShort} · Hub ▴`;
  }
}

function renderAlmanacEventsBar() {
  if (!currentAlmanac || !elAlmEventsBar) return;
  const allEvents = currentAlmanac.events || [];
  const counts = {
    all: allEvents.length,
    holiday: allEvents.filter((e) => e.kind === 'holiday').length,
    guest: allEvents.filter((e) => e.kind === 'guest').length,
    wildlife: allEvents.filter((e) => e.kind === 'wildlife').length,
    crop: allEvents.filter((e) => e.kind === 'crop').length,
  };

  if (elAlmEvTabs) {
    const labels = {
      all: `All (${counts.all})`,
      holiday: `Holidays (${counts.holiday})`,
      guest: `★ Visitors (${counts.guest})`,
      wildlife: `★ Wildlife (${counts.wildlife})`,
      crop: `⚡ Crop Events (${counts.crop})`,
    };
    for (const tab of elAlmEvTabs.querySelectorAll('.alm-ev-tab')) {
      const f = tab.dataset.evFilter;
      if (labels[f]) tab.textContent = labels[f];
      tab.classList.toggle('is-active', f === almanacState.eventFilter);
    }
  }

  const filtered =
    almanacState.eventFilter === 'all'
      ? allEvents
      : allEvents.filter((e) => e.kind === almanacState.eventFilter);

  const curEvId = almanacState.driven && activeEvent ? activeEvent.id : '';
  elAlmEventsBar.innerHTML = '';
  for (const ev of filtered) {
    const isUnique = ev.kind === 'guest' || ev.kind === 'wildlife';
    const isCrop = ev.kind === 'crop';
    const cropCls = isCrop ? (ev.polarity === 'mishap' ? ' is-crop-mishap' : ' is-crop-boon') : '';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `alm-ev-chip${isUnique ? ' is-unique' : ''}${cropCls}${ev.id === curEvId ? ' is-active' : ''}`;
    btn.dataset.eventId = ev.id;
    btn.style.setProperty('--ev-accent', ev.accent);
    const uniqueTag = isUnique
      ? ' [Plot-Unique Discovery]'
      : isCrop
      ? ` [${almanacState.year} Annual Crop Fate]`
      : '';
    btn.title = `${ev.name} (${ev.dateLabel})${uniqueTag} — ${ev.description}`;
    const prefix = isCrop ? `${ev.icon || '⚡'} ` : isUnique ? '★ ' : '';
    btn.innerHTML = `<i class="alm-ev-dot"></i><span>${prefix}${ev.shortName}</span><span class="alm-ev-date">${ev.dateLabel}</span>`;
    btn.addEventListener('click', () => {
      if (almanacState.testDayJumpEnabled) {
        almanacState.playing = false;
        almanacState.inspectDay = null;
        setAlmanacMoment(ev.dayOfYear, ev.recommendedHour, { openDrawer: true, syncUrl: true });
      } else {
        almanacState.inspectDay = ev.dayOfYear;
        updateAlmanacReadout();
      }
    });
    elAlmEventsBar.appendChild(btn);
  }
}

function renderAlmanacHeader() {
  if (!currentAlmanac || !elAlmClimateBadge) return;
  elAlmClimateBadge.textContent = `${currentAlmanac.isRare ? '★ ' : ''}${currentAlmanac.climateName} · ${currentAlmanac.regionTag}`;
  elAlmClimateBadge.classList.toggle('is-rare', !!currentAlmanac.isRare);
  if (elAlmSeasonPills) {
    const sc = currentAlmanac.seasonCounts;
    elAlmSeasonPills.innerHTML = `
      <span class="alm-sp"><i class="alm-dot" style="background:#f59ab7"></i>Spr ${sc.spring}d</span>
      <span class="alm-sp"><i class="alm-dot" style="background:#44a655"></i>Sum ${sc.summer}d</span>
      <span class="alm-sp"><i class="alm-dot" style="background:#df6d38"></i>Aut ${sc.autumn}d</span>
      <span class="alm-sp"><i class="alm-dot" style="background:#8ebde0"></i>Win ${sc.winter}d</span>
    `;
  }
  renderAlmanacEventsBar();
}

function applyAlmanacMomentToScene({ syncUrl = true, animateLighting = true } = {}) {
  if (!currentAlmanac) return;
  const idx = Math.max(0, Math.min(364, Math.round(almanacState.dayOfYear) - 1));
  const dayInfo = currentAlmanac.days[idx];
  const { lighting: nextLight } = evaluateLightingAtHour(dayInfo, almanacState.hour);
  const temp = evaluateTemperatureAtHour(dayInfo, almanacState.hour);
  season = dayInfo.season;
  weather = evaluateWeatherAtHour(dayInfo, almanacState.hour);
  transitionLightingTo(nextLight, { animate: animateLighting });
  activePhenology = {
    blossomActive: dayInfo.blossomActive,
    snowOnRoofs: dayInfo.snowOnRoofs,
    snowCover: dayInfo.snowCover,
    seasonProgress: dayInfo.seasonProgress,
    dayOfYear: dayInfo.dayOfYear,
    tempC: temp.tempC,
    tempF: temp.tempF,
    feelLabel: temp.feelLabel,
  };
  activeEvent = dayInfo.event || null;
  almanacState.driven = true;
  if (almanacGrid && almanacState.open) {
    almanacGrid.setData(currentAlmanac, almanacState.dayOfYear);
  }
  updateUI();
  if (syncUrl) syncHash();
  drawIllustratedFrame();
  drawWorkbenchFrame();
}

function setAlmanacMoment(
  dayOfYear,
  hour = almanacState.hour,
  { openDrawer = true, syncUrl = true, isLiveNow = false } = {}
) {
  almanacState.dayOfYear = Math.max(1, Math.min(365, Math.round(dayOfYear)));
  almanacState.hour = isLiveNow
    ? Math.max(0, Math.min(23 + 55 / 60, Math.floor(hour * 12) / 12))
    : Math.max(0, Math.min(23.75, Math.round(hour * 4) / 4));
  almanacState.liveNow = !!isLiveNow;
  if (openDrawer) almanacState.open = true;
  applyAlmanacMomentToScene({ syncUrl });
}

function toggleAlmanac(forceOpen = null) {
  const nextOpen = forceOpen === null ? !almanacState.open : !!forceOpen;
  almanacState.open = nextOpen;
  if (!nextOpen) {
    almanacState.playing = false;
    focusedFarmerIdx = -1;
    updateUI();
    updateLiveGossipDockVisibility();
    syncHash();
    return;
  }
  // Opening the Almanac snaps cleanly into this plot's deterministic 365-day year!
  applyAlmanacMomentToScene({ syncUrl: true });
  updateLiveGossipDockVisibility();
  requestAnimationFrame(() => {
    if (almanacGrid && currentAlmanac) {
      almanacGrid.setData(currentAlmanac, almanacState.dayOfYear);
      updateAlmanacReadout();
    }
  });
}

function rebuildCurrentAlmanac() {
  if (!currentParcel) return;
  almanacState.rerollNonce = getSavedYearRollNonce(currentParcel.seed, almanacState.year);
  currentAlmanac = generateFarmAlmanac(currentParcel, {
    year: almanacState.year,
    rerollNonce: almanacState.rerollNonce,
  });
  economyRuntime = createFarmEconomyRuntime(currentParcel, almanacState.year, {
    startingFunds: currentFarmBirth?.startingFunds,
    bornAtRealMs: currentFarmBirth?.bornAtRealMs,
    birthTimeLabel: currentFarmBirth ? formatHour12(currentFarmBirth.startHour) : undefined,
  });
  lastRenderedWalletVersion = -1;
  renderAlmanacHeader();
}

function setAlmanacYear(nextYear, { openDrawer = true } = {}) {
  const clamped = Math.max(2020, Math.min(2099, Math.round(nextYear)));
  almanacState.year = clamped;
  rebuildCurrentAlmanac();
  if (openDrawer) almanacState.open = true;
  applyAlmanacMomentToScene({ syncUrl: true });
  requestAnimationFrame(() => {
    if (almanacGrid && almanacState.open) {
      almanacGrid.setData(currentAlmanac, almanacState.dayOfYear);
      updateAlmanacReadout();
    }
  });
  showToast(`📅 Loaded ${clamped} Almanac (${currentAlmanac.cropEvents?.length || 0} annual crop events)`);
}

function rerollCurrentYearEvents() {
  if (!currentParcel || !currentAlmanac) return false;
  if (!isNewYearsRolloverHour(almanacState.dayOfYear, almanacState.hour)) {
    showToast(`🔒 Annual events are locked for ${almanacState.year} — only Jan 1, 12:00–12:59 AM can re-roll!`);
    return false;
  }
  const nextNonce = incrementYearRollNonce(currentParcel.seed, almanacState.year);
  almanacState.rerollNonce = nextNonce;
  currentAlmanac = generateFarmAlmanac(currentParcel, {
    year: almanacState.year,
    rerollNonce: nextNonce,
  });
  renderAlmanacHeader();
  applyAlmanacMomentToScene({ syncUrl: true });
  requestAnimationFrame(() => {
    if (almanacGrid && almanacState.open) {
      almanacGrid.setData(currentAlmanac, almanacState.dayOfYear);
      updateAlmanacReadout();
    }
  });
  const cropNames = (currentAlmanac.cropEvents || []).slice(0, 3).map((e) => e.shortName).join(', ');
  showToast(`🎆 Re-rolled ${almanacState.year} (Roll #${nextNonce + 1}): ${cropNames}…`);
  return true;
}

function loadSeed(seedStr, { snapToFarmNow = false, targetMoment = null } = {}) {
  if (currentParcel) saveFarmShortTermMemory(currentParcel);
  forceSkating = false;
  forceFishing = false;
  forceIceFishing = false;
  forceSquareDance = false;
  forceSquareRomance = false;
  forceCampfire = false;
  forceBirthday = false;
  forceLoversBouquet = false;
  forceLoversPicnic = false;
  forceStargaze = false;
  forceNightcap = false;
  forceSmokeCircle = false;
  forceBench = false;
  forceCoupleBench = false;
  forceDrama = null;
  forcePetCuddle = false;
  farmerPetBoostUntil.clear();
  farmerBenchBoostUntil.clear();
  farmerLoveBoostUntil.clear();
  farmerBirthdayBoostUntil.clear();
  farmerBouquetBoostUntil.clear();
  farmerPicnicBoostUntil.clear();
  farmerStargazeBoostUntil.clear();
  farmerPieBoostUntil.clear();
  farmerCiderBoostUntil.clear();
  farmerHeartbreakUntil.clear();
  farmerUneasyUntil.clear();
  farmerComfortBoostUntil.clear();
  farmerPoopPenaltyUntil.clear();
  lastPoopStepSeen.clear();
  lastPieGiftSeen.clear();
  lastCiderGiftSeen.clear();
  lastPetCuddleSeen.clear();
  lastBenchRelaxSeen.clear();
  lastSocialSeqSeen = -1;
  lastVisitorGreetSeqSeen = -1;
  lastBenchDateSeqSeen = -1;
  setSelectedCharacter(null);
  hoveredCharacter = null;
  currentSeed = normalizeSeed(seedStr);
  currentParcel = generateParcel(currentSeed);
  ensureCreatedSeed(currentSeed);
  relationshipGraph = createFarmRelationshipGraph(currentParcel);
  // First resolve the farm's permanent birth record & always-alive local clock before building the year-seeded Almanac
  const nowMs = Date.now();
  const baseAlm = generateFarmAlmanac(currentParcel);
  currentFarmBirth = getOrCreateFarmBirth(currentParcel, baseAlm, nowMs);
  const farmNow = targetMoment || getFarmNowMoment(baseAlm, new Date(nowMs), currentFarmBirth);
  if (targetMoment || snapToFarmNow || almanacState.liveNow) {
    almanacState.year = farmNow.year || new Date().getUTCFullYear();
  }
  rebuildCurrentAlmanac();
  // Silently catch up any elapsed real-world time while off-screen (logged in Ledger only — no stale popups on open!)
  economyRuntime.simulateElapsedAway({
    parcel: currentParcel,
    almanac: currentAlmanac,
    nowMs,
    birth: currentFarmBirth,
  });
  restoreFarmShortTermMemory(currentParcel, getWorldTimeSec());
  attachGlobalFarmSync(currentParcel);
  resetCamera(true);
  if (targetMoment || snapToFarmNow || almanacState.liveNow) {
    almanacState.dayOfYear = farmNow.dayOfYear;
    almanacState.hour = farmNow.hour;
    almanacState.driven = true;
    almanacState.liveNow = true;
  }
  if (almanacState.driven) {
    applyAlmanacMomentToScene({ syncUrl: true, animateLighting: false });
    requestAnimationFrame(() => {
      if (almanacGrid && almanacState.open) {
        almanacGrid.setData(currentAlmanac, almanacState.dayOfYear);
        updateAlmanacReadout();
      }
    });
  } else {
    activePhenology = null;
    activeEvent = null;
    updateUI();
    syncHash();
    drawStaticPlan();
    drawIllustratedFrame();
    drawWorkbenchFrame();
  }
  if (viewMode === 'gallery') {
    renderGalleryView();
  }
}

function findRepresentativeDayForSeason(almanac, targetSeason) {
  if (!almanac || !almanac.days) return almanacState.dayOfYear;
  const matching = almanac.days.filter((d) => d.season === targetSeason);
  if (!matching.length) return almanacState.dayOfYear;
  return matching[Math.floor(matching.length * 0.5)].dayOfYear;
}

function setLighting(mode) {
  transitionLightingTo(mode, { animate: true });
  almanacState.driven = false;
  almanacState.liveNow = false;
  almanacState.playing = false;
  activePhenology = null;
  activeEvent = null;
  almanacState.hour = mode === 'moonlit' ? 21.25 : mode === 'golden' ? 18.25 : 13.5;
  // Lighting changes MUST NOT regenerate parcel data
  updateUI();
  syncHash();
  drawIllustratedFrame();
  drawWorkbenchFrame();
}

function setSeason(nextSeason) {
  if (!['spring', 'summer', 'autumn', 'winter'].includes(nextSeason)) return;
  season = nextSeason;
  if (season !== 'winter') {
    forceSkating = false;
    forceIceFishing = false;
  }
  if (season === 'winter') forceFishing = false;
  weather = sanitizeWeatherForSeason(season, weather);
  almanacState.driven = false;
  almanacState.liveNow = false;
  almanacState.playing = false;
  activePhenology = null;
  activeEvent = null;
  if (currentAlmanac) {
    almanacState.dayOfYear = findRepresentativeDayForSeason(currentAlmanac, nextSeason);
  }
  // Season changes MUST NOT regenerate parcel data
  updateUI();
  syncHash();
  drawIllustratedFrame();
  drawWorkbenchFrame();
}

function setWeather(nextWeather) {
  if (!['clear', 'rain', 'storm', 'blossoms', 'snow', 'blizzard'].includes(nextWeather)) return;
  if (!isWeatherAllowedInSeason(season, nextWeather)) return;
  weather = nextWeather;
  almanacState.driven = false;
  almanacState.liveNow = false;
  almanacState.playing = false;
  activeEvent = null;
  updateUI();
  syncHash();
  drawIllustratedFrame();
}

function setPixelArt(enabled) {
  pixelArt = !!enabled;
  wbState.pixelArt = pixelArt;
  updateUI();
  syncHash();
  if (viewMode === 'gallery') {
    renderGalleryView();
  } else {
    drawIllustratedFrame();
    drawWorkbenchFrame();
  }
}

function generateAndOpenNewFarm() {
  let candidate = randomSeedString();
  if (candidate === currentSeed) candidate = randomSeedString(Date.now() + 997);
  if (viewMode === 'gallery' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  almanacState.playing = false;
  ensureCreatedSeed(candidate);
  loadSeed(candidate, { snapToFarmNow: true });
}

const galleryController = elPanelGallery
  ? createGalleryController(elPanelGallery, {
      onOpenSeed(seed, snap) {
        viewMode = 'illustrated';
        almanacState.open = false;
        almanacState.playing = false;
        loadSeed(seed, { snapToFarmNow: true, targetMoment: snap?.moment || null });
      },
      onNewFarm() {
        generateAndOpenNewFarm();
      },
      onTogglePin(seed, pinned) {
        updatePinButton();
        showToast(pinned ? `Pinned ${seed} to your Gallery` : `Removed ${seed} from Saved Farms`);
      },
      onDeleteFarm(seed, title) {
        purgeLocalFarmData(seed);
        updatePinButton();
        showToast(`Deleted ${title || seed}`);
        if (currentParcel && normalizeSeed(currentParcel.seed) === normalizeSeed(seed)) {
          // Stay on gallery; keep a showcase seed loaded underneath so state stays valid
          const fallback = SHOWCASE_GALLERY_SEEDS[0] || 'WILLOW-07';
          loadSeed(fallback, { snapToFarmNow: true });
          setViewMode('gallery');
        }
      },
    })
  : null;

function renderGalleryView() {
  if (!galleryController || viewMode !== 'gallery') return;
  galleryController.render({
    lowPoly3D,
    pixelArt,
    activeSeed: currentSeed,
  });
}

function setViewMode(mode) {
  const prevMode = viewMode;
  viewMode = mode;
  if ((mode === 'gallery' || mode === 'workbench') && isFullscreenMode) {
    setFullscreenMode(false);
  }
  syncWorldSyncActiveFlag();
  if (prevMode === 'gallery' && mode !== 'gallery' && galleryController) {
    galleryController.cancelQueue();
  }
  updateUI();
  updateLiveGossipDockVisibility();
  if (mode === 'gallery' || mode === 'workbench') closeFarmerSummaryFloat();
  else renderFarmerSummaryFloat({ statusOnly: true });
  syncHash();
  if (mode === 'gallery') {
    renderGalleryView();
    return;
  }
  requestAnimationFrame(() => {
    drawStaticPlan();
    drawIllustratedFrame();
    drawWorkbenchFrame();
  });
}

function setShowTraits(visible) {
  showTraits = !!visible;
  renderTraitsPlaque();
  syncHash();
}

function drawStaticPlan() {
  if (!currentParcel || (viewMode !== 'plan' && viewMode !== 'split')) return;
  renderOverheadPlan(canvasPlan, currentParcel);
}

function stepFarmEconomy(timeSec) {
  if (!currentParcel || !currentAlmanac || !economyRuntime || !currentParcel.farmstand) return;
  const currentWorldHours =
    almanacState.year * 8760 + (almanacState.dayOfYear - 1) * 24 + almanacState.hour;
  const nightSleep = !forceSkating && !forceFishing && !forceIceFishing && !forceStargaze && isNightSleepHour(almanacState.hour, lighting);
  const skatingActive =
    !nightSleep &&
    !forceIceFishing &&
    isIceSkatingActive(currentParcel, season, activePhenology, forceSkating, {
      timeSec,
      worldHours: currentWorldHours,
    });
  const fishingActive =
    !nightSleep && !skatingActive && isFishingBreakActive(currentParcel, season, weather, activePhenology, forceFishing);
  const crewProfile = getCurrentCrewProfile();
  const rawFC2 = getActivePetCuddles(currentParcel);
  const petStates = evaluateParcelPets(currentParcel, timeSec, {
    activePetCuddles: [
      ...(rawFC2 instanceof Map ? rawFC2.values() : Array.isArray(rawFC2) ? rawFC2 : []),
      ...(getActiveVillagerPetCuddles(currentParcel) || []),
    ],
    nightSleep,
    worldHours: currentWorldHours,
    isFollower: isWorldSyncFollower(),
  });
  const petPoops = getParcelPetPoops(currentParcel, currentWorldHours);
  const hasStock = economyRuntime.goods.some((g) => (economyRuntime.stock[g.id] || 0) > 0);
  const ciderStandPosEarly = getActiveCiderStandPos(currentParcel, activeEvent);
  const activePicnics = getActiveVillagerPicnics(currentParcel, timeSec, {
    nightSleep,
    weather,
    hasStock,
    petStates,
    activeEvent,
    ciderStandPos: ciderStandPosEarly,
    bakerPos: getActivePieBakerPos(currentParcel, activeEvent, timeSec)?.pos || null,
  });
  const squareDanceInfo = getActiveSquareDancers(currentParcel, timeSec, {
    nightSleep,
    weather,
    hasStock,
    petStates,
    forceActivity: forceSquareDance ? 'square_dance' : null,
    activeEvent,
    ciderStandPos: ciderStandPosEarly,
    bakerPos: getActivePieBakerPos(currentParcel, activeEvent, timeSec)?.pos || null,
  });
  const burglarState = evaluateNightBurglar(currentParcel, timeSec, {
    nightSleep,
    lighting,
    weather,
    worldHours: currentWorldHours,
    crewProfiles: crewProfile.crew,
  });
  const states = evaluateParcelFarmers(currentParcel, timeSec, {
    season,
    worldHours: currentWorldHours,
    skatingActive,
    forceSkating,
    fishingActive,
    forceFishing,
    forceIceFishing,
    forceSquareDance,
    forceSquareRomance,
    forceCampfire,
    birthdayFarmerIds: getTodayBirthdayFarmerIds(),
    forceBirthday,
    forceLoversBouquet,
    forceLoversPicnic,
    forceStargaze,
    forceNightcap,
    forceSmokeCircle,
    forceBench,
    forceCoupleBench,
    forceDrama,
    forcePetCuddle,
    weather,
    nightSleep,
    crewProfiles: crewProfile.crew,
    burglarState,
    activePicnics,
    squareDanceActive: squareDanceInfo.active,
    occupiedSquareSpots: squareDanceInfo.spots,
    villagerSquareDancerCount: Array.isArray(squareDanceInfo.spots) ? squareDanceInfo.spots.length : 0,
    petStates,
    petPoops,
    relationshipGraph,
    campfirePos: getActiveCampfirePos(currentParcel, activeEvent),
    isFollower: isWorldSyncFollower(),
    wavingVillagers: getLastWavingVillagerHints(currentParcel),
  });
  rememberFarmerStatesForContagion(states);
  const standPos = currentParcel.farmstand.position;
  const dayIdx = Math.max(0, Math.min(364, almanacState.dayOfYear - 1));
  const dayInfo = currentAlmanac.days[dayIdx];
  const tempInfo = evaluateTemperatureAtHour(dayInfo, almanacState.hour);
  const effectiveEv = activeEvent || dayInfo.cropEvent || dayInfo.event || null;
  const mods = evaluateEconomicModifiers(currentParcel, {
    season,
    weather,
    tempC: tempInfo.tempC,
    activeEvent: effectiveEv,
    crewHarvestMult: crewProfile.avgHarvestMult,
  });
  const pieBakerLive = getActivePieBakerPos(currentParcel, activeEvent, timeSec);
  const pieBakerPos = pieBakerLive?.pos || null;
  const ciderStandPos = getActiveCiderStandPos(currentParcel, activeEvent);

  // 1. Detect ONLY when a farmer physically carries goods to the Roadside Farm Stand and deposits them!
  (currentParcel.farmers || []).forEach((f, idx) => {
    const st = states[idx];
    const member = crewProfile.crew[idx];
    const distToStand =
      st && st.pos && standPos ? Math.hypot(st.pos[0] - standPos[0], st.pos[1] - standPos[1]) : Infinity;

    if (st && st.workPhase === 'carrying' && st.cycleIdx != null) {
      economyRuntime.lastCarryingCycleSeen.set(f.id, st.cycleIdx);
    }

    if (
      st &&
      st.workPhase === 'stocking' &&
      st.cycleIdx != null &&
      distToStand <= 4.0 &&
      economyRuntime.lastCarryingCycleSeen.get(f.id) === st.cycleIdx
    ) {
      const prevCycle = economyRuntime.lastFarmerCycleSeen.get(f.id);
      if (prevCycle !== st.cycleIdx) {
        economyRuntime.lastFarmerCycleSeen.set(f.id, st.cycleIdx);
        const goodRole = st.standGoodRole || f.standGoodRole || 'primary';
        const good =
          economyRuntime.goods.find((g) => g.role === goodRole) || economyRuntime.goods[0];
        const baseQty = 2;
        const mult =
          (goodRole === 'honey' ? mods.honeyMult : mods.yieldMult) *
          (member ? member.effectiveHarvestMult : 1);
        const qty = Math.max(1, Math.round(baseQty * mult));
        economyRuntime.recordDelivery({
          farmerName: f.shortName || f.name,
          moodEmoji: member?.mood?.emoji || '',
          good,
          qty,
          timeSec,
          hour: almanacState.hour,
          standPos,
          modifiers: mods,
        });
      }
    }

    // 1b. Step 1 of fishing: farmer catches a fish at the pond (or frozen winter ice hole!) & puts it in their basket (no cash yet!)
    if (st && (st.state === 'fishing' || st.state === 'ice_fishing') && st.catchingFish && st.fishCatchCycle != null) {
      const prevFishCycle = economyRuntime.lastFishCatchSeen.get(f.id);
      if (prevFishCycle !== st.fishCatchCycle) {
        economyRuntime.lastFishCatchSeen.set(f.id, st.fishCatchCycle);
        economyRuntime.recordFishCatch({
          farmerId: f.id,
          farmerName: f.shortName || f.name,
          moodEmoji: member?.mood?.emoji || '',
          fishingMult: member?.effectiveFishingMult || 1,
          timeSec,
          hour: almanacState.hour,
          fishPos: st.bobberPos || st.pos,
          catchKey: `${currentParcel.seed}|${almanacState.year}|${almanacState.dayOfYear}|${f.id}|${st.fishCatchCycle}`,
        });
      }
    }

    // 1c. Step 2 of fishing: farmer walks back to the Roadside Farm Stand & deposits their caught fish -> earns coins!
    if (
      st &&
      st.workPhase === 'stocking_fish' &&
      st.fishDeliveryCycle != null &&
      distToStand <= 4.0 &&
      economyRuntime.pendingFishByFarmer.has(f.id)
    ) {
      const prevDropCycle = economyRuntime.lastFishDropSeen.get(f.id);
      if (prevDropCycle !== st.fishDeliveryCycle) {
        economyRuntime.lastFishDropSeen.set(f.id, st.fishDeliveryCycle);
        economyRuntime.recordFishDelivery({
          farmerId: f.id,
          farmerName: f.shortName || f.name,
          moodEmoji: member?.mood?.emoji || '',
          fishingMult: member?.effectiveFishingMult || 1,
          timeSec,
          hour: almanacState.hour,
          standPos,
          modifiers: mods,
          catchKey: `${currentParcel.seed}|${almanacState.year}|${almanacState.dayOfYear}|${f.id}|${st.fishDeliveryCycle}`,
        });
      }
    }

    // 1d. Petting a farm cat or dog makes BOTH the pet and the farmer happier!
    if (st && st.state === 'petting_pet' && st.petCuddleCycle != null) {
      const prevCuddle = lastPetCuddleSeen.get(f.id);
      if (prevCuddle !== st.petCuddleCycle) {
        lastPetCuddleSeen.set(f.id, st.petCuddleCycle);
        farmerPetBoostUntil.set(f.id, timeSec + 70);
        economyRuntime.popups.push({
          text: '+10',
          bornAt: timeSec,
          worldPos: [st.pos[0], st.pos[1], 3.1],
          bg: 'rgba(232, 252, 238, 0.52)',
          color: '#1b7f3c',
          kind: 'happiness',
        });
        economyRuntime.version += 1;
      }
    }

    // 1e. Relaxing on the riverside cedar bench restores farmer spirits!
    if (st && st.state === 'bench_relaxing' && st.benchRelaxCycle > 0) {
      const prevBench = lastBenchRelaxSeen.get(f.id) || 0;
      if (prevBench !== st.benchRelaxCycle) {
        lastBenchRelaxSeen.set(f.id, st.benchRelaxCycle);
        farmerBenchBoostUntil.set(f.id, timeSec + 75);
        economyRuntime.popups.push({
          text: '+12',
          bornAt: timeSec,
          worldPos: [st.pos[0], st.pos[1], 3.2],
          bg: 'rgba(232, 252, 238, 0.52)',
          color: '#1b7f3c',
          kind: 'happiness',
        });
        economyRuntime.version += 1;
      }
    }

    // 1e-milestone. Live Birthday Celebration & Lovers Bouquet / Meadow Picnic happiness boosts!
    if (st && st.state === 'birthday_star') {
      farmerBirthdayBoostUntil.set(f.id, timeSec + 180);
    } else if (st && (st.state === 'bouquet_give' || st.state === 'bouquet_receive')) {
      farmerBouquetBoostUntil.set(f.id, timeSec + 150);
    } else if (st && st.state === 'lovers_picnic') {
      farmerPicnicBoostUntil.set(f.id, timeSec + 180);
    } else if (st && st.state === 'lovers_stargaze') {
      farmerStargazeBoostUntil.set(f.id, timeSec + 200);
    }

    // 1e-pie. Village Pie Baker hands out warm fair pie — farmers get happier!
    if (st && st.visible && pieBakerPos && f?.id) {
      const dPie = Math.hypot(st.pos[0] - pieBakerPos[0], st.pos[1] - pieBakerPos[1]);
      if (dPie <= 3.5) {
        const pieKey = `${activeEvent?.id || 'pie'}:${Math.floor(timeSec / 90)}`;
        if (lastPieGiftSeen.get(f.id) !== pieKey) {
          lastPieGiftSeen.set(f.id, pieKey);
          farmerPieBoostUntil.set(f.id, timeSec + 150);
          st.happyGlow = Math.max(st.happyGlow || 0, 1.0);
          st.gotPie = true;
          if (economyRuntime) {
            economyRuntime.popups.push({
              text: '🥧 +18',
              bornAt: timeSec,
              worldPos: [st.pos[0], st.pos[1], 3.3],
              bg: 'rgba(255, 248, 230, 0.56)',
              color: '#b45a1a',
              kind: 'happiness',
            });
            economyRuntime.version += 1;
          }
        } else if (farmerPieBoostUntil.has(f.id) && farmerPieBoostUntil.get(f.id) > timeSec) {
          st.happyGlow = Math.max(st.happyGlow || 0, 0.75);
          st.gotPie = true;
        }
      } else if (farmerPieBoostUntil.has(f.id) && farmerPieBoostUntil.get(f.id) > timeSec) {
        st.happyGlow = Math.max(st.happyGlow || 0, 0.55);
        st.gotPie = true;
      }
    }

    // 1e-cider. Scarecrow Fair cider booth — a warm mug makes farmers happier (and dance-ready)!
    if (st && st.visible && ciderStandPos && f?.id) {
      const dCider = Math.hypot(st.pos[0] - ciderStandPos[0], st.pos[1] - ciderStandPos[1]);
      if (dCider <= 3.8) {
        const ciderKey = `cider:${Math.floor(timeSec / 100)}`;
        if (lastCiderGiftSeen.get(f.id) !== ciderKey) {
          lastCiderGiftSeen.set(f.id, ciderKey);
          farmerCiderBoostUntil.set(f.id, timeSec + 160);
          st.happyGlow = Math.max(st.happyGlow || 0, 1.0);
          st.gotCider = true;
          if (economyRuntime) {
            economyRuntime.popups.push({
              text: '🍎 +16',
              bornAt: timeSec,
              worldPos: [st.pos[0], st.pos[1], 3.35],
              bg: 'rgba(255, 244, 230, 0.56)',
              color: '#a34d18',
              kind: 'happiness',
            });
            economyRuntime.version += 1;
          }
        } else if (farmerCiderBoostUntil.has(f.id) && farmerCiderBoostUntil.get(f.id) > timeSec) {
          st.happyGlow = Math.max(st.happyGlow || 0, 0.7);
          st.gotCider = true;
        }
      } else if (farmerCiderBoostUntil.has(f.id) && farmerCiderBoostUntil.get(f.id) > timeSec) {
        st.happyGlow = Math.max(st.happyGlow || 0, 0.5);
        st.gotCider = true;
      }
    }

    // 1e-poop. Stepping in pet poop drops the farmer's daily happiness & mood for ~3 real minutes!
    if (st && st.state === 'stepped_in_poop' && st.steppedPoopId) {
      const prevPoop = lastPoopStepSeen.get(f.id);
      if (prevPoop !== st.steppedPoopId) {
        lastPoopStepSeen.set(f.id, st.steppedPoopId);
        farmerPoopPenaltyUntil.set(f.id, timeSec + 180);
        economyRuntime.popups.push({
          text: '💩 -14',
          bornAt: timeSec,
          worldPos: [st.pos[0], st.pos[1], 3.4],
          bg: 'rgba(255, 240, 238, 0.54)',
          color: '#a31c2a',
          kind: 'cozy',
        });
        economyRuntime.version += 1;
        noteFarmDiary({
          icon: '💩',
          text: `${f.shortName || f.name} stepped in pet poop`,
          kind: 'poop',
          dedupeKey: `poop:${f.id}:${st.steppedPoopId}`,
        });
      }
    }

    // 1f. Farmer-to-Farmer Social Moments (Chatting, Flirting, Kissing, Apologies & Witnessed-Kiss Heartbreak!)
    if (st?.socialCompleted && relationshipGraph && st.socialCompleted.seq !== lastSocialSeqSeen) {
      const sc = st.socialCompleted;
      lastSocialSeqSeen = sc.seq;
      if (forceDrama) forceDrama = null;
      const fA = currentParcel.farmers[sc.idxA];
      const fB = currentParcel.farmers[sc.idxB];
      const witnessFarmers = (sc.witnessIdxs || []).map((wi) => currentParcel.farmers[wi]).filter(Boolean);
      const crewNow = getCurrentCrewProfile()?.crew || [];
      const tellerHumor =
        sc.tellerHumor != null ? sc.tellerHumor : (crewNow[sc.idxA]?.temperament?.funny ?? 50) / 100;
      const listenerHumor =
        sc.listenerHumor != null ? sc.listenerHumor : (crewNow[sc.idxB]?.temperament?.funny ?? 50) / 100;
      const tellerShy = sc.tellerShy != null ? sc.tellerShy : (crewNow[sc.idxA]?.temperament?.shy ?? 50) / 100;
      const listenerShy =
        sc.listenerShy != null ? sc.listenerShy : (crewNow[sc.idxB]?.temperament?.shy ?? 50) / 100;
      const res = relationshipGraph.recordSocialMoment({
        farmerA: fA,
        farmerB: fB,
        kind: sc.kind,
        witnessFarmers,
        timeLabel: formatHour12(almanacState.hour),
        year: almanacState.year,
        dayOfYear: almanacState.dayOfYear,
        holidayBoost: Boolean(effectiveEv?.kind === 'holiday'),
        tellerHumor,
        listenerHumor,
        tellerShy,
        listenerShy,
        tellerJokeNudge: sc.tellerJokeNudge ?? crewNow[sc.idxA]?.behavior?.joke ?? 0,
        listenerJokeNudge: sc.listenerJokeNudge ?? crewNow[sc.idxB]?.behavior?.joke ?? 0,
        tellerRomanceNudge: sc.tellerRomanceNudge ?? crewNow[sc.idxA]?.behavior?.romance ?? 0,
        listenerRomanceNudge: sc.listenerRomanceNudge ?? crewNow[sc.idxB]?.behavior?.romance ?? 0,
      });
      if (sc.kind === 'kiss') {
        farmerLoveBoostUntil.set(fA.id, timeSec + 110);
        farmerLoveBoostUntil.set(fB.id, timeSec + 110);
        economyRuntime.popups.push({
          text: `💕 ${fA.shortName} & ${fB.shortName}`,
          bornAt: timeSec,
          worldPos: [sc.midpoint[0], sc.midpoint[1], 3.3],
          bg: 'rgba(255, 236, 244, 0.96)',
          color: '#b82458',
          kind: 'cozy',
        });
      } else if (sc.kind === 'joke') {
        const landed = res.jokeLanded !== false;
        economyRuntime.popups.push({
          text: landed
            ? `😂 ${fA.shortName} → ${fB.shortName}`
            : `😬 ${fA.shortName}'s joke flopped`,
          bornAt: timeSec,
          worldPos: [sc.midpoint[0], sc.midpoint[1], 3.3],
          bg: landed ? 'rgba(255, 248, 230, 0.96)' : 'rgba(245, 238, 232, 0.96)',
          color: landed ? '#8a5a18' : '#6e4a3a',
          kind: 'cozy',
        });
      } else if (sc.kind === 'comfort') {
        farmerComfortBoostUntil.set(fA.id, timeSec + 140);
        farmerComfortBoostUntil.set(fB.id, timeSec + 160);
        farmerUneasyUntil.delete(fA.id);
        farmerUneasyUntil.delete(fB.id);
        economyRuntime.popups.push({
          text: `🍲 ${fA.shortName} checked in on ${fB.shortName}`,
          bornAt: timeSec,
          worldPos: [sc.midpoint[0], sc.midpoint[1], 3.3],
          bg: 'rgba(255, 246, 236, 0.96)',
          color: '#9a4a1c',
          kind: 'cozy',
        });
      } else if (sc.kind === 'apologize') {
        const reconciled = res.rel && !res.rel.betrayed;
        if (reconciled) {
          farmerHeartbreakUntil.delete(fA.id);
          farmerHeartbreakUntil.delete(fB.id);
        }
        farmerUneasyUntil.delete(fA.id);
        farmerUneasyUntil.delete(fB.id);
        economyRuntime.popups.push({
          text: reconciled ? `🌈 ${fA.shortName} & ${fB.shortName} made up!` : `🕊️ ${fA.shortName} apologized`,
          bornAt: timeSec,
          worldPos: [sc.midpoint[0], sc.midpoint[1], 3.3],
          bg: 'rgba(235, 250, 238, 0.96)',
          color: '#22663a',
          kind: 'cozy',
        });
      }
      for (const b of res.betrayals || []) {
        farmerHeartbreakUntil.set(b.witnessId, timeSec + 140);
        economyRuntime.popups.push({
          text: `💔 ${b.witnessName} saw ${b.cheaterName}!`,
          bornAt: timeSec,
          worldPos: [sc.midpoint[0], sc.midpoint[1] + 0.6, 3.9],
          bg: 'rgba(255, 226, 230, 0.98)',
          color: '#9e1c2b',
          kind: 'cozy',
        });
      }
      for (const j of res.jealousies || []) {
        farmerUneasyUntil.set(j.witnessId, timeSec + 120);
        economyRuntime.popups.push({
          text: `😟 ${j.witnessName} looked uneasy`,
          bornAt: timeSec,
          worldPos: [sc.midpoint[0], sc.midpoint[1] + 0.45, 3.7],
          bg: 'rgba(255, 244, 236, 0.96)',
          color: '#8a4a28',
          kind: 'cozy',
        });
      }
      economyRuntime.version += 1;
      renderFarmGossipFeeds();
    }

    // 1f2. Reciprocal townsfolk hello → visitor↔farmer acquaintance edge
    if (
      st?.visitorGreetCompleted &&
      relationshipGraph &&
      st.visitorGreetCompleted.seq !== lastVisitorGreetSeqSeen
    ) {
      const vg = st.visitorGreetCompleted;
      lastVisitorGreetSeqSeen = vg.seq;
      const farmer = currentParcel.farmers[vg.farmerIdx] || f;
      const dayKey = `${almanacState.year}:${almanacState.dayOfYear}`;
      const res = relationshipGraph.recordVisitorGreeting({
        visitorCastId: vg.visitorId,
        visitorName: vg.visitorName,
        farmer,
        timeLabel: formatHour12(almanacState.hour),
        dayKey,
      });
      if (res.recorded && economyRuntime) {
        economyRuntime.popups.push({
          text: `👋 ${vg.visitorName} & ${farmer.shortName || farmer.name}`,
          bornAt: timeSec,
          worldPos: [vg.midpoint[0], vg.midpoint[1], 3.25],
          bg: 'rgba(236, 248, 240, 0.96)',
          color: '#2b6b45',
          kind: 'cozy',
        });
        economyRuntime.version += 1;
        renderFarmGossipFeeds();
      }
    }

    // 1g. Cozy Couple Bench Date completion!
    if (st?.benchDateCompleted && relationshipGraph && st.benchDateCompleted.seq !== lastBenchDateSeqSeen) {
      const bd = st.benchDateCompleted;
      lastBenchDateSeqSeen = bd.seq;
      const fA = currentParcel.farmers[bd.idxA];
      const fB = currentParcel.farmers[bd.idxB];
      if (fA && fB) {
        relationshipGraph.recordBenchDate({
          farmerA: fA,
          farmerB: fB,
          timeLabel: formatHour12(almanacState.hour),
          year: almanacState.year,
          dayOfYear: almanacState.dayOfYear,
          holidayBoost: Boolean(effectiveEv?.kind === 'holiday'),
        });
        farmerLoveBoostUntil.set(fA.id, timeSec + 120);
        farmerLoveBoostUntil.set(fB.id, timeSec + 120);
        const benchObj = findRiversideBench(currentParcel);
        const bPos = benchObj?.origin || st.pos;
        economyRuntime.popups.push({
          text: `🪑💕 ${fA.shortName} & ${fB.shortName}`,
          bornAt: timeSec,
          worldPos: [bPos[0], bPos[1], 3.4],
          bg: 'rgba(255, 238, 245, 0.96)',
          color: '#b82458',
          kind: 'cozy',
        });
        economyRuntime.version += 1;
        renderFarmGossipFeeds();
      }
    }
  });

  // 2. Biweekly Farmer Payday (every 14 days at noon on the farm's calendar!)
  // Wait for global sync hydration before firing, and ONLY show floating Payday popups when it's happening live right now!
  const waitingForSyncWelcome =
    Boolean(activeWorldSync?.enabled) && !worldSyncHydrated && performance.now() - farmOpenedPerfMs < 2500;
  if (isPaydayDay(almanacState.dayOfYear) && almanacState.hour >= 11.75 && !waitingForSyncWelcome) {
    const farmerPositions = states.map((s) => (s?.pos ? [s.pos[0], s.pos[1]] : standPos));
    const justOpened = performance.now() - farmOpenedPerfMs < 3000;
    const isLivePaydayMoment = almanacState.hour <= 12.75 && !justOpened;
    economyRuntime.processBiweeklyPayday({
      parcel: currentParcel,
      dayOfYear: almanacState.dayOfYear,
      hour: almanacState.hour,
      timeSec,
      farmerPositions,
      standPos,
      silentPopups: !isLivePaydayMoment,
    });
  }

  // Visiting Villagers purchasing fresh goods at the Farm Stand -> real Farm Wallet revenue!
  const villagers = evaluateParcelVillagers(currentParcel, timeSec, {
    nightSleep,
    weather,
    hasStock,
    farmerStates: states,
    petStates,
    petPoops,
    activeEvent,
    bakerPos: pieBakerPos,
    ciderStandPos,
  });
  for (const v of villagers) {
    if (v.purchaseReady && !economyRuntime.villagerVisitsSeen.has(v.visitKey)) {
      economyRuntime.recordVillagerPurchase({
        visitKey: v.visitKey,
        villagerName: v.villager.name,
        timeSec,
        hour: almanacState.hour,
        standPos: v.standPos || currentParcel.farmstand.position,
        modifiers: mods,
      });
      noteFarmDiary({
        icon: '🛍️',
        text: `${v.villager?.name || 'A visitor'} bought fresh goods at the stand`,
        kind: 'visit',
        dedupeKey: `buy:${v.visitKey}`,
      });
    }
  }

  // Nighttime Masked Burglar Event -> real robbery loss if uncontested or farmer flees, or Hero log if called out!
  if (burglarState) {
    if (burglarState.robberyReady) {
      economyRuntime.recordBurglarRobbery({
        eventKey: burglarState.eventKey,
        amount: burglarState.robberyAmount,
        timeSec,
        hour: almanacState.hour,
        standPos: burglarState.standPos || currentParcel.farmstand?.position,
      });
      noteFarmDiary({
        icon: '🥷',
        text: `A masked bandit emptied the stand (−$${Math.round(burglarState.robberyAmount || 0)})`,
        kind: 'bandit',
        dedupeKey: `bandit-rob:${burglarState.eventKey}`,
      });
    } else if (burglarState.foiledReady) {
      const heroFarmer =
        burglarState.responderFarmerIdx >= 0 ? currentParcel.farmers?.[burglarState.responderFarmerIdx] : null;
      economyRuntime.recordBurglarFoiled({
        eventKey: burglarState.eventKey,
        farmerName: heroFarmer?.shortName || heroFarmer?.name || 'Farmer',
        timeSec,
        hour: almanacState.hour,
        standPos: burglarState.standPos || currentParcel.farmstand?.position,
      });
      noteFarmDiary({
        icon: '🛡️',
        text: `${heroFarmer?.shortName || heroFarmer?.name || 'A farmer'} foiled a nighttime bandit`,
        kind: 'bandit',
        dedupeKey: `bandit-foil:${burglarState.eventKey}`,
      });
    }
  }

  // Dance party diary — when square/meadow dancers gather into a lively crew
  {
    const farmerDancers = states.filter(
      (s) => s && s.visible && (s.state === 'dancing' || s.state === 'square_romance')
    ).length;
    const villagerDancers = villagers.filter((v) => v && v.dancing).length;
    const totalDancers = farmerDancers + villagerDancers;
    const dayKey = `${almanacState.year}:${almanacState.dayOfYear}`;
    if (totalDancers >= 3 && lastDancePartyDayKey !== dayKey) {
      lastDancePartyDayKey = dayKey;
      noteFarmDiary({
        icon: '🎶',
        text:
          villagerDancers > 0
            ? `Dance party! ${farmerDancers} farmers & ${villagerDancers} townsfolk joined in`
            : `Dance party! ${farmerDancers} farmers lit up the square`,
        kind: 'dance',
        dedupeKey: `dance:${dayKey}`,
      });
    }
  }

  economyRuntime.prunePopups(timeSec);
  const nowPerf = performance.now();
  if (nowPerf - lastMemSaveMs > 2500) {
    lastMemSaveMs = nowPerf;
    saveFarmShortTermMemory(currentParcel);
  }
  if (economyRuntime.version !== lastRenderedWalletVersion) {
    renderAlmanacRolloverAndWallet();
  }
  if (activeWorldSync && activeWorldSync.isLeader()) {
    const econChanged = economyRuntime.version !== lastSyncEconVersion;
    const relChanged = relationshipGraph ? relationshipGraph.version !== lastSyncRelVersion : false;
    const payload = buildGlobalCheckpointPayload();
    if (payload && activeWorldSync.sendCheckpoint(payload, { force: econChanged || relChanged })) {
      lastSyncEconVersion = economyRuntime.version;
      if (relationshipGraph) lastSyncRelVersion = relationshipGraph.version;
    }
  }
}

function drawIllustratedFrame() {
  if (!currentParcel || (viewMode !== 'illustrated' && viewMode !== 'split')) return;
  const timeSec = getWorldTimeSec();
  stepFarmEconomy(timeSec);

  // Gently track the active farmer when Follow Farmer mode is enabled
  if (camState.followFarmer) {
    camState.inertiaVelU = 0;
    camState.inertiaVelV = 0;
    const target = getHeroFarmerTarget(timeSec);
    if (target) {
      const cssW = canvasIllustrated.clientWidth || 1200;
      const cssH = canvasIllustrated.clientHeight || 675;
      const baseVp = createIllustratedViewport(currentParcel.bounds, cssW, cssH, 1, 0, 0);
      const c = clampCameraPan(
        camState.targetZoom,
        target.u - baseVp.centerU,
        target.v - baseVp.centerV
      );
      camState.targetPanU = c.panU;
      camState.targetPanV = c.panV;
    }
  } else if (!camState.dragging && (Math.abs(camState.inertiaVelU) > 0.03 || Math.abs(camState.inertiaVelV) > 0.03)) {
    // Smooth touch/mouse pan momentum glide after release!
    const nowPerf = performance.now();
    const dtI = camState.lastInertiaMs ? Math.min(0.05, Math.max(0.004, (nowPerf - camState.lastInertiaMs) * 0.001)) : 0.016;
    camState.lastInertiaMs = nowPerf;
    const c = clampCameraPan(
      camState.targetZoom,
      camState.targetPanU + camState.inertiaVelU * dtI,
      camState.targetPanV + camState.inertiaVelV * dtI
    );
    camState.targetPanU = c.panU;
    camState.targetPanV = c.panV;
    const decay = Math.exp(-6.5 * dtI);
    camState.inertiaVelU *= decay;
    camState.inertiaVelV *= decay;
    if (Math.hypot(camState.inertiaVelU, camState.inertiaVelV) < 0.04) {
      camState.inertiaVelU = 0;
      camState.inertiaVelV = 0;
    }
  } else {
    camState.lastInertiaMs = 0;
  }

  // Smooth exponential camera glide (snappy when dragging, silky when zooming or following!)
  const ease = camState.dragging ? 0.45 : 0.16;
  camState.zoom += (camState.targetZoom - camState.zoom) * ease;
  camState.panU += (camState.targetPanU - camState.panU) * ease;
  camState.panV += (camState.targetPanV - camState.panV) * ease;
  if (Math.abs(camState.zoom - 1) < 0.002 && camState.targetZoom === 1) {
    camState.zoom = 1;
  }

  const rolloverNow = isNewYearsRolloverHour(almanacState.dayOfYear, almanacState.hour);
  const crewProfile = getCurrentCrewProfile();
  const dayInfoNow = currentAlmanac?.days?.[Math.max(0, Math.min(364, (almanacState.dayOfYear || 1) - 1))];
  const tempNow = dayInfoNow ? evaluateTemperatureAtHour(dayInfoNow, almanacState.hour) : null;
  const { lightingFrom, lightingBlend } = getLightingFadeState();
  renderIllustratedView(canvasIllustrated, currentParcel, {
    lighting,
    lightingFrom,
    lightingBlend,
    season,
    weather,
    tempC: tempNow?.tempC,
    phenology: activePhenology,
    activeEvent,
    timeSec,
    worldHours: almanacState.year * 8760 + (almanacState.dayOfYear - 1) * 24 + almanacState.hour,
    zoom: camState.zoom,
    panU: camState.panU,
    panV: camState.panV,
    dpr: getEffectiveCanvasDpr(),
    pixelArt,
    lowPoly3D,
    floraTrial,
    forceSkating,
    forceFishing,
    forceIceFishing,
    forceSquareDance,
    forceSquareRomance,
    forceCampfire,
    birthdayFarmerIds: getTodayBirthdayFarmerIds(),
    forceBirthday,
    forceLoversBouquet,
    forceLoversPicnic,
    forceStargaze,
    forceNightcap,
    forceSmokeCircle,
    forceVisitorActivity: forceSquareDance ? 'square_dance' : null,
    forceBench,
    forceCoupleBench,
    forceDrama,
    forcePetCuddle,
    crewProfiles: crewProfile.crew,
    relationshipGraph,
    standHasStock: economyRuntime ? economyRuntime.goods.some((g) => (economyRuntime.stock[g.id] || 0) > 0) : true,
    hour: almanacState.hour,
    newYearsRollover: rolloverNow,
    economyPopups: economyRuntime?.popups || null,
    weatherMicro: ensureWeatherMicroForSeed(currentParcel.seed),
    selectedCharacter,
    hoveredCharacter,
    isFollower: isWorldSyncFollower(),
  });
}

function drawWorkbenchFrame() {
  if (viewMode !== 'workbench') return;
  const timeSec = getWorldTimeSec();
  const item = getWorkbenchItem(wbState.assetId);
  const headingRad =
    item.rotatable && wbState.spin
      ? (timeSec * 0.65) % (Math.PI * 2)
      : (wbState.headingDeg * Math.PI) / 180;
  renderAssetWorkbench(canvasWorkbench, {
    assetId: wbState.assetId,
    lighting,
    season,
    heading: headingRad,
    variant: wbState.variant,
    zoom: wbState.zoom,
    panX: wbState.panX,
    panY: wbState.panY,
    showGrid: wbState.showGrid,
    showGuides: wbState.showGuides,
    pixelArt: wbState.pixelArt,
    lowPoly3D: wbState.lowPoly3D,
    timeSec,
  });
}

let lastFocusCardRefreshMs = 0;

function tick(nowMs = performance.now()) {
  requestAnimationFrame(tick);
  try {
    // Cozy Almanac Play Year timelapse (~14 days/sec so a full 365-day year glides by in ~26s!)
    if (almanacState.playing && currentAlmanac) {
      if (!almanacState.lastPlayMs) almanacState.lastPlayMs = nowMs;
      const dt = Math.min(0.12, Math.max(0, (nowMs - almanacState.lastPlayMs) * 0.001));
      almanacState.lastPlayMs = nowMs;
      almanacState.playAccum += dt * 14;
      if (almanacState.playAccum >= 1) {
        const step = Math.floor(almanacState.playAccum);
        almanacState.playAccum -= step;
        almanacState.dayOfYear = ((almanacState.dayOfYear - 1 + step) % 365) + 1;
        applyAlmanacMomentToScene({ syncUrl: false });
      }
    } else {
      almanacState.lastPlayMs = 0;
    }

    if (viewMode === 'illustrated' || viewMode === 'split') {
      updateAdaptiveDpr(nowMs);
      drawIllustratedFrame();
      const hubOpen = Boolean(almanacState?.open);
      if ((selectedCharacter || hubOpen) && nowMs - lastFocusCardRefreshMs > 700) {
        lastFocusCardRefreshMs = nowMs;
        if (selectedCharacter) renderSelectedFarmerCard({ statusOnly: true });
        if (hubOpen && elWalletCrewList) {
          const liveStates = getLiveFarmerStatesNow();
          const actNodes = elWalletCrewList.querySelectorAll('.wcrew-act');
          actNodes.forEach((node, idx) => {
            const nextTxt = getFarmerActivityLabel(liveStates[idx]);
            if (node.textContent !== nextTxt) node.textContent = nextTxt;
          });
        }
      }
    } else if (viewMode === 'workbench') {
      drawWorkbenchFrame();
    }
  } catch (err) {
    console.error('Artazen frame render error:', err);
  }
}

function closeExportMenu() {
  elExportMenu.hidden = true;
  elBtnExportMenu.setAttribute('aria-expanded', 'false');
}

// ==================== Event Bindings ====================
if (elSeedForm) {
  elSeedForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (viewMode === 'gallery' || viewMode === 'workbench') viewMode = 'illustrated';
    loadSeed(elSeedInput.value, { snapToFarmNow: true });
  });
}

elBtnNew.addEventListener('click', () => {
  generateAndOpenNewFarm();
});

if (elBtnBrandHome) {
  elBtnBrandHome.addEventListener('click', () => {
    closeExportMenu();
    setViewMode('gallery');
  });
}

if (elBtnViewGallery) {
  elBtnViewGallery.addEventListener('click', () => {
    closeExportMenu();
    setViewMode(viewMode === 'gallery' ? 'illustrated' : 'gallery');
  });
}

if (elBtnPinFarm) {
  elBtnPinFarm.addEventListener('click', () => {
    if (!currentParcel) return;
    const res = togglePinnedSeed(currentParcel.seed);
    updatePinButton();
    showToast(
      res.pinned
        ? `Pinned ${currentParcel.title} (${currentParcel.seed}) to your Gallery`
        : `Removed ${currentParcel.title} from Saved Farms`
    );
  });
}

if (elBtnDeleteFarm) {
  elBtnDeleteFarm.addEventListener('click', () => {
    deleteCurrentUserFarm();
  });
}

elBtnDay.addEventListener('click', () => setLighting('day'));
elBtnGolden.addEventListener('click', () => setLighting('golden'));
elBtnMoonlit.addEventListener('click', () => setLighting('moonlit'));
if (elBtnPixelArt) {
  if (elChkPixelArt) {
    elChkPixelArt.addEventListener('change', () => setPixelArt(elChkPixelArt.checked));
  } else if (elBtnPixelArt) {
    elBtnPixelArt.addEventListener('click', () => setPixelArt(!pixelArt));
  }
}

elBtnViewIllustrated.addEventListener('click', () => { closeExportMenu(); setViewMode('illustrated'); });
elBtnViewSplit.addEventListener('click', () => { closeExportMenu(); setViewMode('split'); });
elBtnViewPlan.addEventListener('click', () => { closeExportMenu(); setViewMode('plan'); });
elBtnViewWorkbench.addEventListener('click', () => { closeExportMenu(); setViewMode('workbench'); });

function focusCameraOnWorldPoint(pt, targetZoom = 2.05) {
  if (!currentParcel || !pt) return;
  const cssW = canvasIllustrated.clientWidth || 1200;
  const cssH = canvasIllustrated.clientHeight || 675;
  const baseVp = createIllustratedViewport(currentParcel.bounds, cssW, cssH, 1, 0, 0);
  const [u, v] = worldToCameraSpace([pt[0], pt[1], 0]);
  const c = clampCameraPan(targetZoom, u - baseVp.centerU, v - baseVp.centerV);
  camState.followFarmer = false;
  camState.targetZoom = targetZoom;
  camState.targetPanU = c.panU;
  camState.targetPanV = c.panV;
  updateCamUI();
}

function jumpToLiveToday({ openDrawer = false, toast = true } = {}) {
  forceSkating = false;
  forceIceFishing = false;
  forceFishing = false;
  almanacState.playing = false;
  almanacState.inspectDay = null;
  const farmNow = currentAlmanac
    ? getFarmNowMoment(currentAlmanac, new Date(), currentFarmBirth)
    : getTodayDayAndHour();
  setAlmanacMoment(farmNow.dayOfYear, farmNow.hour, {
    openDrawer,
    syncUrl: true,
    isLiveNow: true,
  });
  resetCamera(false);
  if (toast) {
    showToast(`Jumped to live Today on ${currentParcel?.title || 'this farm'} (${currentAlmanac?.timezoneLabel || 'local'})`);
  }
}

function previewIceSkating(toggle = true) {
  if (toggle && forceSkating && season === 'winter' && currentParcel?.pond) {
    jumpToLiveToday({ openDrawer: false, toast: false });
    updateUI();
    drawIllustratedFrame();
    showToast('Ice skating preview off — back to live Today');
    return;
  }
  const needsPondParcel = viewMode === 'gallery' || !currentParcel?.pond;
  if (needsPondParcel) {
    viewMode = 'illustrated';
    loadSeed('WILLOW-07', { snapToFarmNow: false });
  } else if (viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  forceSkating = true;
  forceFishing = false;
  forceIceFishing = false;
  almanacState.playing = false;
  almanacState.liveNow = false;
  // Pick a crisp clear winter afternoon day on this farm's Almanac so skaters shine!
  if (currentAlmanac?.days) {
    const winDays = currentAlmanac.days.filter((d) => d.season === 'winter');
    const clearWin = winDays.find((d) => d.weather === 'clear') || winDays[Math.floor(winDays.length * 0.45)];
    const dayNum = clearWin ? clearWin.dayOfYear : 15;
    setAlmanacMoment(dayNum, 13.5, { openDrawer: false, syncUrl: true, isLiveNow: false });
  } else {
    season = 'winter';
    transitionLightingTo('day', { animate: true });
    weather = 'clear';
    updateUI();
    drawIllustratedFrame();
  }
  if (currentParcel?.pond?.center) {
    requestAnimationFrame(() => focusCameraOnWorldPoint(currentParcel.pond.center, 2.05));
  }
  const skaters = currentParcel?.farmers || [];
  const who =
    skaters.length >= 2
      ? `${skaters[0].shortName || skaters[0].name} & ${skaters[skaters.length - 1].shortName || skaters[skaters.length - 1].name} are`
      : skaters.length === 1
      ? `${skaters[0].shortName || skaters[0].name} is`
      : 'Farmers are';
  showToast(`⛸ ${who} ice skating on ${currentParcel.title}'s frozen pond!`);
}

function previewIceFishing(toggle = true) {
  if (toggle && forceIceFishing && season === 'winter' && currentParcel?.pond) {
    forceIceFishing = false;
    resetCamera(false);
    updateUI();
    drawIllustratedFrame();
    showToast('Winter ice fishing preview off');
    return;
  }
  const needsPondParcel = viewMode === 'gallery' || !currentParcel?.pond;
  if (needsPondParcel) {
    viewMode = 'illustrated';
    loadSeed('WILLOW-07', { snapToFarmNow: false });
  } else if (viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  forceSkating = false;
  forceFishing = false;
  forceSquareDance = false;
  forceSquareRomance = false;
  forceCampfire = false;
  forceIceFishing = true;
  almanacState.playing = false;
  almanacState.liveNow = false;
  if (currentAlmanac?.days) {
    const winDays = currentAlmanac.days.filter((d) => d.season === 'winter');
    const clearWin = winDays.find((d) => d.weather === 'clear') || winDays[Math.floor(winDays.length * 0.45)];
    const dayNum = clearWin ? clearWin.dayOfYear : 15;
    setAlmanacMoment(dayNum, 13.5, { openDrawer: false, syncUrl: true, isLiveNow: false });
  } else {
    season = 'winter';
    transitionLightingTo('day', { animate: true });
    weather = 'clear';
    updateUI();
    drawIllustratedFrame();
  }
  if (currentParcel?.pond?.center) {
    requestAnimationFrame(() => focusCameraOnWorldPoint(currentParcel.pond.center, 2.15));
  }
  showToast(`🧊🎣 Heading to ${currentParcel.title}'s frozen pond to ice fish — the hole stays open for 30 in-world minutes!`);
}

function previewTownSquareDance(toggle = true) {
  if (toggle && forceSquareDance && currentParcel?.farmSquare) {
    forceSquareDance = false;
    resetCamera(false);
    updateUI();
    drawIllustratedFrame();
    showToast('Town Square dance preview off');
    return;
  }
  const needsSquareParcel = viewMode === 'gallery' || !currentParcel?.farmSquare;
  if (needsSquareParcel) {
    viewMode = 'illustrated';
    loadSeed('WILLOW-07', { snapToFarmNow: false });
  } else if (viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  forceSkating = false;
  forceFishing = false;
  forceIceFishing = false;
  forceSquareRomance = false;
  forceCampfire = false;
  forceBench = false;
  forceCoupleBench = false;
  forceSquareDance = true;
  almanacState.playing = false;
  almanacState.liveNow = false;
  if (season === 'winter') season = 'summer';
  weather = 'clear';
  transitionLightingTo('day', { animate: true });
  almanacState.hour = 13.5;
  updateUI();
  syncHash();
  drawIllustratedFrame();
  if (currentParcel?.farmSquare?.center) {
    requestAnimationFrame(() => focusCameraOnWorldPoint(currentParcel.farmSquare.center, 2.35));
  }
  showToast(`💃 Town Square Dance on ${currentParcel.title} — visiting villager & farmers are gathering to dance!`);
}

function previewTownSquareRomance(toggle = true) {
  if (toggle && forceSquareRomance && currentParcel?.farmSquare) {
    forceSquareRomance = false;
    resetCamera(false);
    updateUI();
    drawIllustratedFrame();
    showToast('Town Square slow-dance preview off');
    return;
  }
  const needsSquareCouple =
    viewMode === 'gallery' || !currentParcel?.farmSquare || (currentParcel.farmers?.length || 0) < 2;
  if (needsSquareCouple) {
    viewMode = 'illustrated';
    loadSeed('WILLOW-07', { snapToFarmNow: false });
  } else if (viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  forceSkating = false;
  forceFishing = false;
  forceIceFishing = false;
  forceSquareDance = false;
  forceCampfire = false;
  forceBench = false;
  forceCoupleBench = false;
  forceSquareRomance = true;
  almanacState.playing = false;
  almanacState.liveNow = false;
  if (season === 'winter') season = 'autumn';
  weather = 'clear';
  transitionLightingTo('golden', { animate: true });
  almanacState.hour = 18.0;
  updateUI();
  syncHash();
  drawIllustratedFrame();
  if (currentParcel?.farmSquare?.center) {
    requestAnimationFrame(() => focusCameraOnWorldPoint(currentParcel.farmSquare.center, 2.45));
  }
  showToast(`💞 Couple slow-dancing under the glowing lanterns in ${currentParcel.title}'s Town Square!`);
}

function previewCampfire(toggle = true) {
  if (toggle && forceCampfire && currentParcel && getActiveCampfirePos(currentParcel, activeEvent)) {
    forceCampfire = false;
    resetCamera(false);
    updateUI();
    drawIllustratedFrame();
    showToast('Campfire gathering preview off');
    return;
  }
  if (viewMode === 'gallery' || viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  forceSkating = false;
  forceFishing = false;
  forceIceFishing = false;
  forceSquareDance = false;
  forceSquareRomance = false;
  forceBench = false;
  forceCoupleBench = false;
  forceCampfire = true;
  almanacState.playing = false;
  almanacState.liveNow = false;
  if (currentAlmanac?.days) {
    const fireDay =
      currentAlmanac.days.find((d) => d.event?.id === 'harvest_moon' || d.event?.id === 'harvest_supper') || null;
    if (fireDay) {
      setAlmanacMoment(fireDay.dayOfYear, 18.5, { openDrawer: false, syncUrl: true, isLiveNow: false });
    }
  }
  if (!getActiveCampfirePos(currentParcel, activeEvent)) {
    activeEvent = { id: 'harvest_moon', name: 'Harvest Moon Bonfire', category: 'holiday' };
  }
  weather = 'clear';
  transitionLightingTo('golden', { animate: true });
  updateUI();
  syncHash();
  drawIllustratedFrame();
  const firePos = getActiveCampfirePos(currentParcel, activeEvent);
  if (firePos) {
    requestAnimationFrame(() => focusCameraOnWorldPoint(firePos, 2.3));
  }
  showToast(`🔥 Cozy Harvest Moon Campfire on ${currentParcel.title} — farmers are gathering for s'mores & warmth!`);
}

function previewBirthdayParty(toggle = true) {
  if (!currentParcel || !currentParcel.farmers?.length) return;
  if (toggle && forceBirthday) {
    forceBirthday = false;
    updateUI();
    drawIllustratedFrame();
    showToast('Birthday party preview off');
    return;
  }
  if (viewMode === 'gallery' || viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  forceSkating = false;
  forceFishing = false;
  forceIceFishing = false;
  forceSquareDance = false;
  forceSquareRomance = false;
  forceCampfire = false;
  forceBench = false;
  forceCoupleBench = false;
  forceLoversBouquet = false;
  forceLoversPicnic = false;
  forceStargaze = false;
  forceNightcap = false;
  forceSmokeCircle = false;
  forceBirthday = true;
  almanacState.playing = false;
  almanacState.liveNow = false;
  const star = currentParcel.farmers[0];
  const bday = getFarmerBirthday(star);
  if (bday) {
    setAlmanacMoment(bday.dayOfYear, 13.5, { openDrawer: false, syncUrl: true, isLiveNow: false });
  }
  weather = 'clear';
  transitionLightingTo('day', { animate: true });
  updateUI();
  syncHash();
  drawIllustratedFrame();
  const spot = findBirthdayGatheringSpot(currentParcel);
  if (spot?.center) {
    requestAnimationFrame(() => focusCameraOnWorldPoint(spot.center, 2.35));
  }
  showToast(`🎂 Happy Birthday, ${star.shortName || star.name}! Crew is gathering to celebrate!`);
}

function ensurePreviewLoversPair() {
  if (!currentParcel || !relationshipGraph || (currentParcel.farmers?.length || 0) < 2) return null;
  const fA = currentParcel.farmers[0];
  const fB = currentParcel.farmers[1];
  const rel = relationshipGraph.getPair(fA.id, fB.id);
  if (rel && rel.stage !== 'partners') {
    rel.aToB = Math.max(rel.aToB ?? 0, 72);
    rel.bToA = Math.max(rel.bToA ?? 0, 72);
    rel.aRomance = Math.max(rel.aRomance ?? 0, 82);
    rel.bRomance = Math.max(rel.bRomance ?? 0, 82);
    rel.stage = 'partners';
    relationshipGraph.version += 1;
  }
  return { fA, fB };
}

function previewLoversBouquet(toggle = true) {
  if (!currentParcel || (currentParcel.farmers?.length || 0) < 2) {
    showToast('Need at least 2 farmers on this farm for a Lovers Bouquet!');
    return;
  }
  if (toggle && forceLoversBouquet) {
    forceLoversBouquet = false;
    updateUI();
    drawIllustratedFrame();
    showToast('Lovers Bouquet preview off');
    return;
  }
  if (viewMode === 'gallery' || viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  forceSkating = false;
  forceFishing = false;
  forceIceFishing = false;
  forceSquareDance = false;
  forceSquareRomance = false;
  forceCampfire = false;
  forceBench = false;
  forceCoupleBench = false;
  forceBirthday = false;
  forceLoversPicnic = false;
  forceStargaze = false;
  forceNightcap = false;
  forceSmokeCircle = false;
  forceLoversBouquet = true;
  almanacState.playing = false;
  almanacState.liveNow = false;
  const pair = ensurePreviewLoversPair();
  weather = 'clear';
  transitionLightingTo('golden', { animate: true });
  updateUI();
  syncHash();
  drawIllustratedFrame();
  if (pair) {
    const live = getLiveFarmerStatesNow();
    const mid = live[0]?.pos && live[1]?.pos
      ? [(live[0].pos[0] + live[1].pos[0]) * 0.5, (live[0].pos[1] + live[1].pos[1]) * 0.5]
      : [0, 0];
    requestAnimationFrame(() => focusCameraOnWorldPoint(mid, 2.4));
    showToast(`💐 ${pair.fA.shortName || pair.fA.name} is bringing a wildflower bouquet to ${pair.fB.shortName || pair.fB.name}!`);
  }
}

function previewLoversPicnic(toggle = true) {
  if (!currentParcel || (currentParcel.farmers?.length || 0) < 2) {
    showToast('Need at least 2 farmers on this farm for a Lovers Picnic!');
    return;
  }
  if (toggle && forceLoversPicnic) {
    forceLoversPicnic = false;
    updateUI();
    drawIllustratedFrame();
    showToast('Lovers Picnic preview off');
    return;
  }
  if (viewMode === 'gallery' || viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  forceSkating = false;
  forceFishing = false;
  forceIceFishing = false;
  forceSquareDance = false;
  forceSquareRomance = false;
  forceCampfire = false;
  forceBench = false;
  forceCoupleBench = false;
  forceBirthday = false;
  forceLoversBouquet = false;
  forceStargaze = false;
  forceNightcap = false;
  forceSmokeCircle = false;
  forceLoversPicnic = true;
  almanacState.playing = false;
  almanacState.liveNow = false;
  const pair = ensurePreviewLoversPair();
  weather = 'clear';
  transitionLightingTo('golden', { animate: true });
  updateUI();
  syncHash();
  drawIllustratedFrame();
  const live = getLiveFarmerStatesNow();
  const midAnchor =
    live[0]?.pos && live[1]?.pos
      ? [(live[0].pos[0] + live[1].pos[0]) * 0.5, (live[0].pos[1] + live[1].pos[1]) * 0.5]
      : null;
  const spot = findLoversPicnicSpot(currentParcel, midAnchor);
  if (spot?.center) {
    requestAnimationFrame(() => focusCameraOnWorldPoint(spot.center, 2.4));
  }
  if (pair) {
    showToast(`🧺 ${pair.fA.shortName || pair.fA.name} & ${pair.fB.shortName || pair.fB.name} are spreading a Lovers Meadow Picnic!`);
  }
}

function previewLoversStargaze(toggle = true) {
  if (!currentParcel || (currentParcel.farmers?.length || 0) < 2) {
    showToast('Need at least 2 farmers on this farm for a Lovers Stargaze!');
    return;
  }
  if (toggle && forceStargaze) {
    forceStargaze = false;
    updateUI();
    drawIllustratedFrame();
    showToast('Lovers Stargaze preview off');
    return;
  }
  if (viewMode === 'gallery' || viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  forceSkating = false;
  forceFishing = false;
  forceIceFishing = false;
  forceSquareDance = false;
  forceSquareRomance = false;
  forceCampfire = false;
  forceBench = false;
  forceCoupleBench = false;
  forceBirthday = false;
  forceLoversBouquet = false;
  forceLoversPicnic = false;
  forceNightcap = false;
  forceSmokeCircle = false;
  forceStargaze = true;
  almanacState.playing = false;
  almanacState.liveNow = false;
  const pair = ensurePreviewLoversPair();
  weather = 'clear';
  // Park the clock in moonlit dusk so the blanket reads under starlight!
  if (typeof almanacState.hour === 'number') {
    almanacState.hour = Math.max(19.6, Math.min(20.8, almanacState.hour < 19.5 ? 20.2 : almanacState.hour));
  } else {
    almanacState.hour = 20.2;
  }
  transitionLightingTo('moonlit', { animate: true });
  updateUI();
  syncHash();
  drawIllustratedFrame();
  const live = getLiveFarmerStatesNow();
  const midAnchor =
    live[0]?.pos && live[1]?.pos
      ? [(live[0].pos[0] + live[1].pos[0]) * 0.5, (live[0].pos[1] + live[1].pos[1]) * 0.5]
      : null;
  const spot = findLoversPicnicSpot(currentParcel, midAnchor);
  if (spot?.center) {
    requestAnimationFrame(() => focusCameraOnWorldPoint(spot.center, 2.4));
  }
  if (pair) {
    showToast(`✨ ${pair.fA.shortName || pair.fA.name} & ${pair.fB.shortName || pair.fB.name} are stargazing on a meadow blanket!`);
  }
}

function ensurePreviewFriendsPair() {
  if (!currentParcel || !relationshipGraph || (currentParcel.farmers?.length || 0) < 2) return null;
  const fA = currentParcel.farmers[0];
  const fB = currentParcel.farmers[1];
  const rel = relationshipGraph.getPair(fA.id, fB.id);
  if (rel) {
    // Prefer platonic found-family for nightcap / smoke previews.
    if (rel.stage === 'dating' || rel.stage === 'partners') {
      rel.stage = 'close_friends';
    } else if (rel.stage !== 'close_friends' && rel.stage !== 'friends') {
      rel.stage = 'friends';
    }
    rel.aToB = Math.max(rel.aToB ?? 0, 58);
    rel.bToA = Math.max(rel.bToA ?? 0, 58);
    rel.aRomance = Math.min(rel.aRomance ?? 0, 18);
    rel.bRomance = Math.min(rel.bRomance ?? 0, 18);
    relationshipGraph.version += 1;
  }
  return { fA, fB };
}

function clearLeisureForceFlagsExcept(keep = null) {
  forceSkating = false;
  forceFishing = false;
  forceIceFishing = false;
  forceSquareDance = false;
  forceSquareRomance = false;
  forceCampfire = false;
  forceBench = false;
  forceCoupleBench = false;
  forceBirthday = false;
  forceLoversBouquet = false;
  forceLoversPicnic = false;
  forceStargaze = false;
  forceNightcap = false;
  forceSmokeCircle = false;
  if (keep === 'nightcap') forceNightcap = true;
  if (keep === 'smoke') forceSmokeCircle = true;
  if (keep === 'stargaze') forceStargaze = true;
}

function previewPorchNightcap(toggle = true) {
  if (!currentParcel || (currentParcel.farmers?.length || 0) < 2) {
    showToast('Need at least 2 farmers for a porch nightcap!');
    return;
  }
  if (toggle && forceNightcap) {
    forceNightcap = false;
    updateUI();
    drawIllustratedFrame();
    showToast('Porch nightcap preview off');
    return;
  }
  if (viewMode === 'gallery' || viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  clearLeisureForceFlagsExcept('nightcap');
  almanacState.playing = false;
  almanacState.liveNow = false;
  const pair = ensurePreviewFriendsPair();
  weather = 'clear';
  almanacState.hour = 21.4;
  transitionLightingTo('moonlit', { animate: true });
  updateUI();
  syncHash();
  drawIllustratedFrame();
  const porch = findCottagePorchSeats(currentParcel);
  if (porch?.center) {
    requestAnimationFrame(() => focusCameraOnWorldPoint(porch.center, 2.55));
  }
  if (pair) {
    showToast(`🍵 ${pair.fA.shortName || pair.fA.name} & ${pair.fB.shortName || pair.fB.name} are sharing a porch nightcap!`);
  }
}

function previewSmokeCircle(toggle = true) {
  if (!currentParcel || (currentParcel.farmers?.length || 0) < 2) {
    showToast('Need at least 2 farmers for a greenhouse smoke circle!');
    return;
  }
  const spots = findGreenhouseSmokeSpots(currentParcel, 3);
  if (!spots) {
    showToast('This farm needs a greenhouse for the smoke circle!');
    return;
  }
  if (toggle && forceSmokeCircle) {
    forceSmokeCircle = false;
    updateUI();
    drawIllustratedFrame();
    showToast('Smoke circle preview off');
    return;
  }
  if (viewMode === 'gallery' || viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  clearLeisureForceFlagsExcept('smoke');
  almanacState.playing = false;
  almanacState.liveNow = false;
  const pair = ensurePreviewFriendsPair();
  weather = 'clear';
  almanacState.hour = 21.5;
  transitionLightingTo('moonlit', { animate: true });
  updateUI();
  syncHash();
  drawIllustratedFrame();
  requestAnimationFrame(() => focusCameraOnWorldPoint(spots.center, 2.45));
  if (pair) {
    showToast(`🌿 Friends are lingering by the greenhouse after dark!`);
  }
}

function getActiveEconomicModifiers() {
  if (!currentParcel || !currentAlmanac) return evaluateEconomicModifiers(null, {});
  const dayIdx = Math.max(0, Math.min(364, almanacState.dayOfYear - 1));
  const dayInfo = currentAlmanac.days[dayIdx];
  const tempInfo = evaluateTemperatureAtHour(dayInfo, almanacState.hour);
  const effectiveEv = activeEvent || dayInfo.cropEvent || dayInfo.event || null;
  const crewProfile = getCurrentCrewProfile();
  return evaluateEconomicModifiers(currentParcel, {
    season,
    weather,
    tempC: tempInfo.tempC,
    activeEvent: effectiveEv,
    crewHarvestMult: crewProfile.avgHarvestMult,
  });
}

function triggerFishCatchNow() {
  if (!currentParcel || !economyRuntime) return null;
  const timeSec = getWorldTimeSec();
  const mods = getActiveEconomicModifiers();
  const crewProfile = getCurrentCrewProfile();
  const spot = findFishingSpot(currentParcel);
  const angler =
    [...crewProfile.crew].sort(
      (a, b) =>
        (b.personality.id === 'angler' ? 0.5 : 0) +
        b.effectiveBreakShare -
        ((a.personality.id === 'angler' ? 0.5 : 0) + a.effectiveBreakShare)
    )[0] || crewProfile.crew[0];
  const res = economyRuntime.recordFishCatch({
    farmerName: angler?.name || 'Farmer',
    moodEmoji: angler?.mood?.emoji || '',
    fishingMult: angler?.effectiveFishingMult || 1,
    timeSec,
    hour: almanacState.hour,
    fishPos: spot?.bobberPt || currentParcel.pond?.center || [0, 0],
    priceMult: mods.priceMult,
    catchKey: `${currentParcel.seed}|manual|${economyRuntime.fishCount}|${Math.round(timeSec * 10)}`,
  });
  renderAlmanacRolloverAndWallet();
  return res;
}

function previewPondFishing(toggle = true) {
  if (toggle && forceFishing && season !== 'winter' && findFishingSpot(currentParcel)) {
    forceFishing = false;
    resetCamera(false);
    updateUI();
    drawIllustratedFrame();
    showToast('Pond fishing preview off');
    return;
  }
  const needsWaterParcel = viewMode === 'gallery' || !findFishingSpot(currentParcel);
  if (needsWaterParcel) {
    viewMode = 'illustrated';
    loadSeed('WILLOW-07', { snapToFarmNow: false });
  } else if (viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  forceSkating = false;
  forceFishing = true;
  forceIceFishing = false;
  almanacState.playing = false;
  almanacState.liveNow = false;
  if (currentAlmanac?.days) {
    const sumDays = currentAlmanac.days.filter((d) => d.season === 'summer');
    const clearSum =
      sumDays.find((d) => d.weather === 'clear') || sumDays[Math.floor(sumDays.length * 0.45)];
    const dayNum = clearSum ? clearSum.dayOfYear : 195;
    setAlmanacMoment(dayNum, 15.0, { openDrawer: false, syncUrl: true, isLiveNow: false });
  } else {
    season = 'summer';
    transitionLightingTo('day', { animate: true });
    weather = 'clear';
    updateUI();
    drawIllustratedFrame();
  }
  const spot = findFishingSpot(currentParcel);
  if (spot) {
    const focusPt = [
      (spot.bankPt[0] + spot.bobberPt[0]) * 0.5,
      (spot.bankPt[1] + spot.bobberPt[1]) * 0.5,
    ];
    requestAnimationFrame(() => focusCameraOnWorldPoint(focusPt, 2.2));
  }
  const crewProfile = getCurrentCrewProfile();
  const angler =
    [...crewProfile.crew].sort(
      (a, b) =>
        (b.personality.id === 'angler' ? 0.5 : 0) +
        b.effectiveBreakShare -
        ((a.personality.id === 'angler' ? 0.5 : 0) + a.effectiveBreakShare)
    )[0];
  showToast(
    `🎣 ${angler?.name || 'Farmer'} (${angler?.personality?.label || 'Angler'}, ${angler?.mood?.emoji || ''} ${angler?.mood?.label || 'Content'}) is walking to the pond to fish — they'll carry their catch back to the Farm Stand to cash in!`
  );
}

function shuffleCrewMoods() {
  moodNonce += 1;
  renderAlmanacRolloverAndWallet();
  drawIllustratedFrame();
  const crewProfile = getCurrentCrewProfile();
  const summary = crewProfile.crew
    .map((m) => `${m.name}: ${m.mood.emoji} ${m.mood.label} (${m.effectiveHarvestMult.toFixed(2)}×)`)
    .join(' · ');
  showToast(`🎭 New daily moods — ${summary}`);
}

function triggerStandStockNow(role = null) {
  if (!currentParcel || !economyRuntime) return null;
  const timeSec = getWorldTimeSec();
  const mods = getActiveEconomicModifiers();
  const standPos = currentParcel.farmstand?.position || [0, 0];
  const worker =
    currentParcel.farmers?.find((f) => f.worksStand && (!role || f.standGoodRole === role)) ||
    currentParcel.farmers?.[0];
  const good =
    (role ? economyRuntime.goods.find((g) => g.role === role) : null) ||
    economyRuntime.goods[economyRuntime.stockedCount % economyRuntime.goods.length];
  const mult = good.role === 'honey' ? mods.honeyMult : mods.yieldMult;
  const qty = Math.max(1, Math.round(2 * mult));
  const res = economyRuntime.recordDelivery({
    farmerName: worker?.shortName || worker?.name || 'Farmer',
    good,
    qty,
    timeSec,
    hour: almanacState.hour,
    standPos,
  });
  renderAlmanacRolloverAndWallet();
  return res;
}

function triggerStandSaleNow() {
  if (!currentParcel || !economyRuntime) return null;
  const timeSec = getWorldTimeSec();
  const mods = getActiveEconomicModifiers();
  const standPos = currentParcel.farmstand?.position || [0, 0];
  const sale = economyRuntime.recordSale({
    timeSec,
    hour: almanacState.hour,
    standPos,
    modifiers: mods,
  });
  if (!sale) {
    showToast('🧺 Stand is empty — a farmer must drop off goods before it can earn money!');
    return null;
  }
  renderAlmanacRolloverAndWallet();
  return sale;
}

function previewFarmStand() {
  if (viewMode === 'gallery' || viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  forceSkating = false;
  forceFishing = false;
  forceIceFishing = false;
  almanacState.playing = false;
  almanacState.liveNow = false;
  if (currentAlmanac?.days) {
    const sumDays = currentAlmanac.days.filter((d) => d.season === 'summer' || d.season === 'autumn');
    const sunny = sumDays.find((d) => d.weather === 'clear') || sumDays[0];
    if (sunny) {
      setAlmanacMoment(sunny.dayOfYear, 13.5, { openDrawer: true, syncUrl: true, isLiveNow: false });
    }
  }
  setAlmanacTab('wallet');
  if (currentParcel?.farmstand?.position) {
    requestAnimationFrame(() => focusCameraOnWorldPoint(currentParcel.farmstand.position, 2.2));
  }
  showToast(`🧺 Watching ${currentParcel.title}'s Roadside Farm Stand — sales earn coins once a farmer drops off harvests!`);
}

function previewOddCropEvent(specificId = null) {
  if (viewMode === 'gallery' || viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  forceSkating = false;
  forceFishing = false;
  forceIceFishing = false;
  almanacState.playing = false;
  almanacState.liveNow = false;
  let ev = null;
  if (specificId && ODD_CROP_EVENTS[specificId]) {
    ev = ODD_CROP_EVENTS[specificId];
  } else {
    testCropCycleIdx = (testCropCycleIdx + 1) % ODD_CROP_EVENT_IDS.length;
    ev = ODD_CROP_EVENTS[ODD_CROP_EVENT_IDS[testCropCycleIdx]];
  }
  // If this event is naturally scheduled this year, jump to its exact date; otherwise preview it on a sunny harvest day!
  const scheduled = currentAlmanac?.cropEvents?.find((c) => c.id === ev.id);
  const targetDay =
    scheduled?.dayOfYear ??
    findRepresentativeDayForSeason(
      currentAlmanac,
      ev.id === 'late_frost_nip' ? 'spring' : ev.id === 'prize_giant_crop' ? 'autumn' : 'summer'
    );
  setAlmanacMoment(targetDay, ev.recommendedHour || 14.0, {
    openDrawer: false,
    syncUrl: true,
    isLiveNow: false,
  });
  activeEvent = {
    ...ev,
    dayOfYear: targetDay,
    dateLabel: formatDayOfYear(targetDay),
    season,
  };
  updateUI();
  renderAlmanacRolloverAndWallet();
  drawIllustratedFrame();
  const focusArea =
    ev.id === 'golden_honey_bloom'
      ? currentParcel?.farmAreas?.find((a) => a.role === 'apiary')
      : currentParcel?.farmAreas?.find((a) => a.role === 'primary');
  if (focusArea?.center) {
    requestAnimationFrame(() => focusCameraOnWorldPoint(focusArea.center, 1.85));
  }
  const mods = getActiveEconomicModifiers();
  showToast(`${ev.icon} ${ev.name} (${mods.combinedMult.toFixed(2)}× market) — ${ev.description}`);
}

function previewNewYearsRollover() {
  if (viewMode === 'gallery' || viewMode === 'plan' || viewMode === 'workbench') {
    viewMode = 'illustrated';
  }
  forceSkating = false;
  forceFishing = false;
  forceIceFishing = false;
  almanacState.playing = false;
  almanacState.liveNow = false;
  resetCamera(false);
  // Jump strictly to Jan 1 · 12:15 AM — the 1-hour New Year's Randomization Window!
  setAlmanacMoment(1, 0.25, { openDrawer: true, syncUrl: true, isLiveNow: false });
  setAlmanacTab('calendar');
  almanacState.eventFilter = 'crop';
  renderAlmanacEventsBar();
  if (almanacGrid) almanacGrid.setEventFilter('crop');
  showToast(`🎆 Jan 1 · 12:15 AM — New Year's Hour! Click "🎲 Re-roll Year Events" to randomize ${almanacState.year}!`);
}

  if (elBtnTestSkate) {
  elBtnTestSkate.addEventListener('click', () => {
    closeExportMenu();
    previewIceSkating(true);
  });
}
if (elBtnTestIceFish) {
  elBtnTestIceFish.addEventListener('click', () => {
    closeExportMenu();
    previewIceFishing(true);
  });
}
if (elBtnTestFish) {
  elBtnTestFish.addEventListener('click', () => {
    closeExportMenu();
    previewPondFishing(true);
  });
}
if (elBtnTestSquareDance) {
  elBtnTestSquareDance.addEventListener('click', () => {
    closeExportMenu();
    previewTownSquareDance(true);
  });
}
if (elBtnTestSquareRomance) {
  elBtnTestSquareRomance.addEventListener('click', () => {
    closeExportMenu();
    previewTownSquareRomance(true);
  });
}
if (elBtnTestCampfire) {
  elBtnTestCampfire.addEventListener('click', () => {
    closeExportMenu();
    previewCampfire(true);
  });
}
if (elBtnTestBirthday) {
  elBtnTestBirthday.addEventListener('click', () => {
    closeExportMenu();
    previewBirthdayParty(true);
  });
}
if (elBtnTestLoversBouquet) {
  elBtnTestLoversBouquet.addEventListener('click', () => {
    closeExportMenu();
    previewLoversBouquet(true);
  });
}
if (elBtnTestLoversPicnic) {
  elBtnTestLoversPicnic.addEventListener('click', () => {
    closeExportMenu();
    previewLoversPicnic(true);
  });
}
if (elBtnTestLoversStargaze) {
  elBtnTestLoversStargaze.addEventListener('click', () => {
    closeExportMenu();
    previewLoversStargaze(true);
  });
}
if (elBtnTestNightcap) {
  elBtnTestNightcap.addEventListener('click', () => {
    closeExportMenu();
    previewPorchNightcap(true);
  });
}
if (elBtnTestSmokeCircle) {
  elBtnTestSmokeCircle.addEventListener('click', () => {
    closeExportMenu();
    previewSmokeCircle(true);
  });
}
if (elBtnWalletShuffleMoods) {
  elBtnWalletShuffleMoods.addEventListener('click', () => {
    shuffleCrewMoods();
  });
}
if (elBtnTestStand) {
  elBtnTestStand.addEventListener('click', () => {
    closeExportMenu();
    previewFarmStand();
  });
}
if (elBtnTestCropEvent) {
  elBtnTestCropEvent.addEventListener('click', () => {
    closeExportMenu();
    previewOddCropEvent();
  });
}
if (elBtnTestNewYear) {
  elBtnTestNewYear.addEventListener('click', () => {
    closeExportMenu();
    previewNewYearsRollover();
  });
}
if (elBtnTestCoupleBench) {
  elBtnTestCoupleBench.addEventListener('click', () => {
    if (!currentParcel || (currentParcel.farmers?.length || 0) < 2) {
      showToast('Need at least 2 farmers on this parcel for a Couple Bench Date!');
      return;
    }
    forceSkating = false;
    forceFishing = false;
    forceBench = false;
    forceCoupleBench = !forceCoupleBench;
    elBtnTestCoupleBench.setAttribute('aria-pressed', String(forceCoupleBench));
    elBtnTestCoupleBench.classList.toggle('is-active', forceCoupleBench);
    if (forceCoupleBench) {
      transitionLightingTo('day', { animate: true });
      weather = 'clear';
      showToast('🪑💕 Couple walking to the cedar bench together!');
    }
    drawIllustratedFrame();
  });
}
function triggerDramaPreview(mode) {
  if (!currentParcel || !relationshipGraph) return;
  const crew = currentParcel.farmers || [];
  if (crew.length < 2) {
    showToast('Need at least 2 farmers on this parcel for relationship moments!');
    return;
  }
  if (mode === 'heartbreak' && crew.length < 3) {
    showToast('Heartbreak drama needs 3+ farmers on a parcel (try Daisy Pasture or Alder Meadow)!');
    return;
  }
  forceSkating = false;
  forceFishing = false;
  forceIceFishing = false;
  forceBench = false;
  forceCoupleBench = false;
  transitionLightingTo('day', { animate: true });
  const timeLabel = formatHour12(almanacState.hour);
  if (mode === 'heartbreak') {
    // Ensure A & C are actively dating, then trigger A & B kissing so C catches them!
    const [fA, fB, fC] = crew;
    const relAC = relationshipGraph.getPair(fA.id, fC.id);
    if (relAC && relAC.stage !== 'dating' && relAC.stage !== 'partners') {
      relAC.affinity = Math.max(relAC.affinity, 62);
      relAC.romance = Math.max(relAC.romance, 65);
      relAC.betrayed = false;
      relAC.stage = 'dating';
    }
    forceDrama = 'heartbreak';
    // Also record an immediate live witness moment if farmers are currently far apart so Gossip & badges react right away!
    const res = relationshipGraph.recordSocialMoment({
      farmerA: fA,
      farmerB: fB,
      kind: 'kiss',
      witnessFarmers: [fC],
      timeLabel,
    });
    if (res.betrayals.length > 0 && economyRuntime) {
      const b = res.betrayals[0];
      farmerHeartbreakUntil.set(b.witnessId, getWorldTimeSec() + 140);
      economyRuntime.popups.push({
        text: `💔 ${b.witnessName} saw ${b.cheaterName} kiss ${b.otherName}!`,
        bornAt: getWorldTimeSec(),
        worldPos: [fC.home?.[0] || 0, fC.home?.[1] || 0, 3.6],
        bg: 'rgba(255, 226, 230, 0.98)',
        color: '#9e1c2b',
        kind: 'cozy',
      });
      economyRuntime.version += 1;
    }
    renderWalletPanel();
    showToast(`💔 ${fC.shortName} caught ${fA.shortName} kissing ${fB.shortName}! Check the Farmers Gossip feed.`);
  } else {
    const [fA, fB] = crew;
    const relAB = relationshipGraph.getPair(fA.id, fB.id);
    if (relAB) {
      relAB.affinity = Math.max(relAB.affinity, 55);
      relAB.romance = Math.max(relAB.romance, 58);
      relAB.betrayed = false;
      relAB.stage = 'dating';
    }
    forceDrama = 'kiss';
    relationshipGraph.recordSocialMoment({
      farmerA: fA,
      farmerB: fB,
      kind: 'kiss',
      witnessFarmers: [],
      timeLabel,
    });
    farmerLoveBoostUntil.set(fA.id, getWorldTimeSec() + 110);
    farmerLoveBoostUntil.set(fB.id, getWorldTimeSec() + 110);
    if (economyRuntime) economyRuntime.version += 1;
    renderWalletPanel();
    showToast(`💋 ${fA.shortName} & ${fB.shortName} shared a sweet kiss!`);
  }
  drawIllustratedFrame();
}
if (elBtnTestKiss) {
  elBtnTestKiss.addEventListener('click', () => triggerDramaPreview('kiss'));
}
if (elBtnTestHeartbreak) {
  elBtnTestHeartbreak.addEventListener('click', () => triggerDramaPreview('heartbreak'));
}

if (elBtnAlmTabCal) {
  elBtnAlmTabCal.addEventListener('click', () => setAlmanacTab('calendar'));
}
if (elBtnAlmTabFarmers) {
  elBtnAlmTabFarmers.addEventListener('click', () => setAlmanacTab('farmers'));
}
if (elBtnAlmTabWallet) {
  elBtnAlmTabWallet.addEventListener('click', () => setAlmanacTab('wallet'));
}
if (elBtnAlmTabFarm) {
  elBtnAlmTabFarm.addEventListener('click', () => setAlmanacTab('farm'));
}
if (elBtnAlmTabTest) {
  elBtnAlmTabTest.addEventListener('click', () => setAlmanacTab('test'));
}
if (elBtnBackToFarm) {
  elBtnBackToFarm.addEventListener('click', () => setViewMode('illustrated'));
}
if (elBtnMoreGallery) {
  elBtnMoreGallery.addEventListener('click', () => {
    closeExportMenu();
    setViewMode('gallery');
  });
}
if (elChkGalPixel) {
  elChkGalPixel.addEventListener('change', () => setPixelArt(elChkGalPixel.checked));
}
if (elWalletCrewList) {
  elWalletCrewList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-follow-idx]');
    if (!btn) return;
    const idx = Number(btn.dataset.followIdx);
    if (!Number.isFinite(idx)) return;
    if (camState.followFarmer && camState.followKind === 'farmer' && camState.followIdx === idx) {
      resetCamera(false);
    } else {
      camState.followFarmer = true;
      camState.followKind = 'farmer';
      camState.followIdx = idx;
      camState.followKey = currentParcel?.farmers?.[idx]?.id || String(idx);
      setSelectedCharacter({ kind: 'farmer', idx, key: camState.followKey });
      if (camState.targetZoom < 2.2) camState.targetZoom = 2.6;
      updateCamUI();
      renderSelectedFarmerCard();
      const fName = currentParcel?.farmers?.[idx]?.shortName || 'farmer';
      showToast(`Following ${fName}`);
    }
    renderAlmanacRolloverAndWallet();
  });
}
if (elBtnDockFollow) {
  elBtnDockFollow.addEventListener('click', () => {
    if (elBtnCamFollow) elBtnCamFollow.click();
  });
}
if (elBtnTestPayday) {
  elBtnTestPayday.addEventListener('click', () => {
    if (!currentParcel || !economyRuntime) return;
    const timeSec = getWorldTimeSec();
    const nightSleep = !forceSkating && !forceFishing && !forceStargaze && isNightSleepHour(almanacState.hour, lighting);
    const skatingNow = !nightSleep && isIceSkatingActive(currentParcel, season, activePhenology, forceSkating);
    const fishingNow =
      !nightSleep && !skatingNow && isFishingBreakActive(currentParcel, season, weather, activePhenology, forceFishing);
    const crewProfile = getCurrentCrewProfile();
    const liveStates = evaluateParcelFarmers(currentParcel, timeSec, {
      skatingActive: skatingNow,
      fishingActive: fishingNow,
      forceFishing,
      forceBench,
      forceCoupleBench,
      forceDrama,
      weather,
      nightSleep,
      crewProfiles: crewProfile.crew,
      relationshipGraph,
    });
    const standPos = currentParcel.farmstand?.position || [0, 0];
    const farmerPositions = liveStates.map((s) => (s?.pos ? [s.pos[0], s.pos[1]] : standPos));
    const res = economyRuntime.processBiweeklyPayday({
      parcel: currentParcel,
      dayOfYear: almanacState.dayOfYear,
      hour: almanacState.hour,
      timeSec,
      farmerPositions,
      standPos,
      force: true,
    });
    renderAlmanacRolloverAndWallet();
    if (res) {
      if (res.status === 'paid') {
        showToast(`💸 Biweekly Payday! Paid ${res.items.length} farmers $${res.paid} — crew mood boosted!`);
      } else if (res.status === 'short') {
        showToast(`💸 Partial Payday: paid $${res.paid} of $${res.owed} (wallet now $0)`);
      } else {
        showToast(`📝 Payday IOU ($${res.owed}) — wallet is $0, crew feeling grumbly until stand earnings arrive!`);
      }
    }
  });
}
if (elBtnAlmYearPrev) {
  elBtnAlmYearPrev.addEventListener('click', () => setAlmanacYear(almanacState.year - 1));
}
if (elBtnAlmYearNext) {
  elBtnAlmYearNext.addEventListener('click', () => setAlmanacYear(almanacState.year + 1));
}
if (elBtnAlmRerollYear) {
  elBtnAlmRerollYear.addEventListener('click', () => rerollCurrentYearEvents());
}
if (elBtnWalletFocusStand) {
  elBtnWalletFocusStand.addEventListener('click', () => {
    if (currentParcel?.farmstand?.position) {
      focusCameraOnWorldPoint(currentParcel.farmstand.position, 2.25);
      showToast(`Focused on ${currentParcel.title}'s Roadside Farm Stand`);
    }
  });
}

// More / Export dropdown popover (upward from Collector Dock)
elBtnExportMenu.addEventListener('click', (e) => {
  e.stopPropagation();
  const willOpen = elExportMenu.hidden;
  elExportMenu.hidden = !willOpen;
  elBtnExportMenu.setAttribute('aria-expanded', String(willOpen));
});

document.addEventListener('click', (e) => {
  if (!elExportMenu.hidden && !elExportMenu.contains(e.target) && e.target !== elBtnExportMenu) {
    closeExportMenu();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeExportMenu();
  }
});

elBtnExportClean.addEventListener('click', async () => {
  closeExportMenu();
  showToast('Rendering 4K Clean Art (3840 × 2160)…');
  const timeSec = getWorldTimeSec();
  await exportClean4K(currentParcel, { lighting, season, weather, phenology: activePhenology, activeEvent, timeSec, pixelArt, lowPoly3D });
  showToast('Saved 4K Clean Art PNG!');
});

elBtnExportPrint.addEventListener('click', async () => {
  closeExportMenu();
  showToast('Rendering 4K Collector Print (3840 × 2160)…');
  const timeSec = getWorldTimeSec();
  await exportCollectorPrint4K(currentParcel, { lighting, season, weather, phenology: activePhenology, activeEvent, timeSec, pixelArt, lowPoly3D });
  showToast('Saved 4K Collector Print PNG!');
});

elBtnExportPlan.addEventListener('click', async () => {
  closeExportMenu();
  showToast('Rendering 2K Overhead Blueprint…');
  await exportOverheadBlueprint(currentParcel);
  showToast('Saved Overhead Blueprint PNG!');
});

elBtnExportAsset.addEventListener('click', async () => {
  closeExportMenu();
  const timeSec = getWorldTimeSec();
  await exportWorkbenchSpecimen({
    assetId: wbState.assetId,
    lighting,
    season,
    heading: (wbState.headingDeg * Math.PI) / 180,
    variant: wbState.variant,
    zoom: wbState.zoom,
    showGrid: wbState.showGrid,
    showGuides: wbState.showGuides,
    pixelArt: wbState.pixelArt,
    lowPoly3D: wbState.lowPoly3D,
    timeSec,
  });
  showToast(`Saved ${wbState.assetId} specimen PNG!`);
});

elBtnCopyLink.addEventListener('click', async () => {
  closeExportMenu();
  syncHash();
  try {
    await navigator.clipboard.writeText(location.href);
    showToast('Copied farm share link!');
  } catch {
    showToast(`Link ready in address bar (${currentSeed})`);
  }
});

// Workbench toolbar listeners
for (const btn of elWbHeadingGroup.querySelectorAll('[data-deg]')) {
  btn.addEventListener('click', () => {
    wbState.spin = false;
    wbState.headingDeg = Number(btn.dataset.deg);
    updateWorkbenchUI();
    drawWorkbenchFrame();
  });
}

elWbBtnSpin.addEventListener('click', () => {
  wbState.spin = !wbState.spin;
  updateWorkbenchUI();
});

for (const btn of elWbZoomGroup.querySelectorAll('[data-zoom]')) {
  btn.addEventListener('click', () => {
    const nextZoom = Number(btn.dataset.zoom);
    const ratio = nextZoom / Math.max(0.1, wbState.zoom);
    wbState.zoom = nextZoom;
    if (nextZoom <= 1.01) {
      wbState.panX = 0;
      wbState.panY = 0;
    } else {
      wbState.panX *= ratio;
      wbState.panY *= ratio;
    }
    updateWorkbenchUI();
    drawWorkbenchFrame();
  });
}

// Interactive Workbench scroll-wheel zoom (0.6×..6×) & drag-to-pan (double-click resets)
canvasWorkbench.style.cursor = 'grab';
canvasWorkbench.addEventListener(
  'wheel',
  (e) => {
    if (viewMode !== 'workbench') return;
    e.preventDefault();
    const rect = canvasWorkbench.getBoundingClientRect();
    const mx = e.clientX - rect.left - rect.width * 0.5;
    const my = e.clientY - rect.top - rect.height * 0.585;
    const prevZoom = wbState.zoom;
    const factor = Math.exp(-e.deltaY * 0.0022);
    const nextZoom = Math.max(0.6, Math.min(6.0, prevZoom * factor));
    const ratio = nextZoom / prevZoom;
    wbState.panX = mx - (mx - wbState.panX) * ratio;
    wbState.panY = my - (my - wbState.panY) * ratio;
    wbState.zoom = nextZoom;
    updateWorkbenchUI();
    drawWorkbenchFrame();
  },
  { passive: false }
);
canvasWorkbench.addEventListener('pointerdown', (e) => {
  if (viewMode !== 'workbench' || e.button !== 0) return;
  wbState.dragging = true;
  wbState.lastClientX = e.clientX;
  wbState.lastClientY = e.clientY;
  canvasWorkbench.style.cursor = 'grabbing';
  canvasWorkbench.setPointerCapture?.(e.pointerId);
});
canvasWorkbench.addEventListener('pointermove', (e) => {
  if (!wbState.dragging) return;
  wbState.panX += e.clientX - wbState.lastClientX;
  wbState.panY += e.clientY - wbState.lastClientY;
  wbState.lastClientX = e.clientX;
  wbState.lastClientY = e.clientY;
  drawWorkbenchFrame();
});
const endWbDrag = () => {
  if (!wbState.dragging) return;
  wbState.dragging = false;
  canvasWorkbench.style.cursor = 'grab';
};
canvasWorkbench.addEventListener('pointerup', endWbDrag);
canvasWorkbench.addEventListener('pointercancel', endWbDrag);
canvasWorkbench.addEventListener('dblclick', () => {
  if (viewMode !== 'workbench') return;
  wbState.zoom = 1;
  wbState.panX = 0;
  wbState.panY = 0;
  updateWorkbenchUI();
  drawWorkbenchFrame();
});

if (elWbBtnPixel) {
  elWbBtnPixel.addEventListener('click', () => {
    setPixelArt(!pixelArt);
  });
}

elWbBtnGrid.addEventListener('click', () => {
  wbState.showGrid = !wbState.showGrid;
  updateWorkbenchUI();
  drawWorkbenchFrame();
});

elWbBtnGuides.addEventListener('click', () => {
  wbState.showGuides = !wbState.showGuides;
  updateWorkbenchUI();
  drawWorkbenchFrame();
});

for (const chip of fixtureChips) {
  chip.addEventListener('click', () => {
    if (viewMode === 'gallery' || viewMode === 'workbench') viewMode = 'illustrated';
    loadSeed(chip.dataset.seed, { snapToFarmNow: true });
  });
}

// Season, Weather & 365-Day Almanac bindings
if (elBtnAlmanac) {
  elBtnAlmanac.addEventListener('click', () => toggleAlmanac());
}
if (elDatePill) {
  elDatePill.addEventListener('click', () => {
    if (viewMode === 'plan' || viewMode === 'workbench' || viewMode === 'gallery') setViewMode('illustrated');
    toggleAlmanac(true);
  });
}
if (elBtnAlmClose) {
  elBtnAlmClose.addEventListener('click', () => toggleAlmanac(false));
}
if (elBtnAlmToday) {
  elBtnAlmToday.addEventListener('click', () => {
    jumpToLiveToday({ openDrawer: true, toast: true });
  });
}
if (elTestDaySlider) {
  elTestDaySlider.addEventListener('input', () => {
    almanacState.playing = false;
    almanacState.inspectDay = null;
    const day = Math.max(1, Math.min(365, Math.round(Number(elTestDaySlider.value) || 1)));
    setAlmanacMoment(day, almanacState.hour, { openDrawer: true, syncUrl: true, isLiveNow: false });
  });
}
if (elBtnTestDayJump) {
  elBtnTestDayJump.addEventListener('click', () => {
    almanacState.testDayJumpEnabled = !almanacState.testDayJumpEnabled;
    elBtnTestDayJump.setAttribute('aria-pressed', String(almanacState.testDayJumpEnabled));
    elBtnTestDayJump.classList.toggle('is-active', almanacState.testDayJumpEnabled);
    elBtnTestDayJump.textContent = almanacState.testDayJumpEnabled ? '📅 Grid Jump: On' : '📅 Grid Jump: Off';
    showToast(
      almanacState.testDayJumpEnabled
        ? '🧪 Test Mode: Clicking any Almanac day will jump the farm to that date'
        : '📅 Almanac grid locked to view-only preview mode'
    );
  });
}
if (elBtnAlmPlay) {
  elBtnAlmPlay.addEventListener('click', () => {
    almanacState.playing = !almanacState.playing;
    almanacState.lastPlayMs = 0;
    almanacState.playAccum = 0;
    if (almanacState.playing) {
      almanacState.driven = true;
    } else {
      syncHash();
    }
    updateAlmanacReadout();
  });
}
if (elAlmEvTabs) {
  for (const tab of elAlmEvTabs.querySelectorAll('.alm-ev-tab')) {
    tab.addEventListener('click', () => {
      almanacState.eventFilter = tab.dataset.evFilter || 'all';
      renderAlmanacEventsBar();
      if (almanacGrid) almanacGrid.setEventFilter(almanacState.eventFilter);
    });
  }
}
if (elAlmHourSlider) {
  elAlmHourSlider.addEventListener('input', () => {
    const nextHour = Number(elAlmHourSlider.value);
    if (Number.isFinite(nextHour)) {
      setAlmanacMoment(almanacState.dayOfYear, nextHour, { openDrawer: true, syncUrl: true });
    }
  });
}
if (elEnvSeasonGroup) {
  for (const btn of elEnvSeasonGroup.querySelectorAll('[data-season]')) {
    btn.addEventListener('click', () => setSeason(btn.dataset.season));
  }
}
if (elEnvWeatherGroup) {
  for (const btn of elEnvWeatherGroup.querySelectorAll('[data-weather]')) {
    btn.addEventListener('click', () => setWeather(btn.dataset.weather));
  }
}
if (elWbSeasonGroup) {
  for (const btn of elWbSeasonGroup.querySelectorAll('[data-season]')) {
    btn.addEventListener('click', () => setSeason(btn.dataset.season));
  }
}

// Interactive Illustrated Camera Zoom, Pan & Follow Farmer bindings
if (elCamZoomGroup) {
  for (const btn of elCamZoomGroup.querySelectorAll('[data-cam-zoom]')) {
    btn.addEventListener('click', () => {
      const z = Number(btn.dataset.camZoom);
      if (z <= 1.01) {
        resetCamera(false);
      } else {
        setCameraZoom(z);
      }
    });
  }
}

if (elBtnVpZoomIn) {
  elBtnVpZoomIn.addEventListener('click', () => {
    noteCameraInteraction();
    camState.inertiaVelU = 0;
    camState.inertiaVelV = 0;
    const next = Math.min(5.5, (camState.targetZoom || 1) * 1.38);
    setCameraZoom(next);
  });
}

if (elBtnVpZoomOut) {
  elBtnVpZoomOut.addEventListener('click', () => {
    noteCameraInteraction();
    camState.inertiaVelU = 0;
    camState.inertiaVelV = 0;
    const next = (camState.targetZoom || 1) / 1.38;
    if (next <= 1.06) {
      resetCamera(false);
    } else {
      setCameraZoom(next);
    }
  });
}

if (elBtnVpZoomReset) {
  elBtnVpZoomReset.addEventListener('click', () => {
    noteCameraInteraction();
    camState.inertiaVelU = 0;
    camState.inertiaVelV = 0;
    resetCamera(false);
  });
}

if (elBtnVpFullscreen) {
  elBtnVpFullscreen.addEventListener('click', () => {
    toggleFullscreenMode();
  });
}

// Keep hybrid fullscreen UI synced if user exits native Fullscreen via browser Esc/gesture
const syncNativeFullscreen = () => {
  const nativeActive = Boolean(getNativeFullscreenElement());
  if (!nativeActive && isFullscreenMode) {
    applyFullscreenUIState(false);
  } else if (nativeActive && !isFullscreenMode) {
    applyFullscreenUIState(true);
  }
};
document.addEventListener('fullscreenchange', syncNativeFullscreen);
document.addEventListener('webkitfullscreenchange', syncNativeFullscreen);

if (elBtnCamFollow) {
  elBtnCamFollow.addEventListener('click', () => {
    camState.followFarmer = !camState.followFarmer;
    if (camState.followFarmer) {
      camState.targetZoom = Math.max(3.2, camState.targetZoom);
    } else {
      resetCamera(false);
    }
    updateCamUI();
  });
}

canvasIllustrated.addEventListener(
  'wheel',
  (e) => {
    if (viewMode !== 'illustrated' && viewMode !== 'split') return;
    if (!currentParcel) return;
    e.preventDefault();
    noteCameraInteraction();
    camState.inertiaVelU = 0;
    camState.inertiaVelV = 0;
    if (camState.followFarmer) {
      camState.followFarmer = false;
      if (selectedCharacter) renderSelectedFarmerCard();
    }
    // Shift+scroll (or mostly-horizontal two-finger swipe without pinch) -> smooth pan;
    // regular mouse wheel / trackpad vertical scroll / pinch -> smooth zoom right toward cursor!
    const isPanWheel =
      !e.ctrlKey &&
      !e.metaKey &&
      (e.shiftKey || (Math.abs(e.deltaX) > 2 && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.15));
    if (isPanWheel) {
      const cssW = canvasIllustrated.clientWidth || 1200;
      const cssH = canvasIllustrated.clientHeight || 675;
      const curVp = createIllustratedViewport(
        currentParcel.bounds,
        cssW,
        cssH,
        camState.zoom,
        camState.panU,
        camState.panV
      );
      const c = clampCameraPan(
        camState.targetZoom,
        camState.targetPanU + (e.deltaX * 0.85) / curVp.scale,
        camState.targetPanV + (e.deltaY * 0.85) / curVp.scale
      );
      camState.targetPanU = c.panU;
      camState.targetPanV = c.panV;
    } else {
      if (Math.abs(e.deltaY) < 0.5) return;
      const clampedDelta = Math.max(-90, Math.min(90, e.deltaY));
      const factor = Math.exp(-clampedDelta * (e.ctrlKey ? 0.0055 : 0.0034));
      const nextZoom = camState.targetZoom * factor;
      if (nextZoom <= 1.02) {
        camState.targetZoom = 1;
        const c = clampCameraPan(1, camState.targetPanU, camState.targetPanV);
        camState.targetPanU = c.panU;
        camState.targetPanV = c.panV;
        updateCamUI();
      } else {
        setCameraZoom(nextZoom, e.clientX, e.clientY);
      }
    }
  },
  { passive: false }
);

canvasIllustrated.addEventListener('dblclick', (e) => {
  if (viewMode !== 'illustrated' && viewMode !== 'split') return;
  if (camState.targetZoom > 1.35) {
    resetCamera(false);
  } else {
    camState.followFarmer = false;
    setCameraZoom(2.8, e.clientX, e.clientY);
  }
});

if (elFarmerFocusCard) {
  elFarmerFocusCard.addEventListener('click', (e) => {
    if (e.target.closest('[data-focus-close]')) {
      closeFarmerSummaryFloat();
      setSelectedCharacter(null);
      if (camState.followFarmer) {
        camState.followFarmer = false;
        camState.followKind = 'farmer';
        camState.followIdx = -1;
        camState.followKey = null;
        updateCamUI();
      }
      renderSelectedFarmerCard();
      return;
    }
    if (e.target.closest('[data-focus-prev]')) {
      cycleSelectedCharacter(-1);
      return;
    }
    if (e.target.closest('[data-focus-next]')) {
      cycleSelectedCharacter(1);
      return;
    }
    if (e.target.closest('[data-focus-open-profile]') || e.target.closest('[data-focus-follow-sel]')) {
      openFarmerProfileFromBadge(selectedCharacter);
      return;
    }
  });
}

if (elFarmerSummaryFloat) {
  elFarmerSummaryFloat.addEventListener('click', (e) => {
    if (e.target.closest('[data-summary-close]')) {
      closeFarmerSummaryFloat();
      return;
    }
    const btn = e.target.closest('[data-follow-idx]');
    if (!btn) return;
    const idx = Number(btn.dataset.followIdx);
    if (!Number.isFinite(idx)) return;
    if (camState.followFarmer && camState.followKind === 'farmer' && camState.followIdx === idx) {
      camState.followFarmer = false;
      camState.followIdx = -1;
      camState.followKey = null;
      updateCamUI();
      renderFarmerSummaryFloat();
      renderSelectedFarmerCard();
      showToast('Unfollowed');
    } else {
      camState.followFarmer = true;
      camState.followKind = 'farmer';
      camState.followIdx = idx;
      camState.followKey = currentParcel?.farmers?.[idx]?.id || String(idx);
      setSelectedCharacter({ kind: 'farmer', idx, key: camState.followKey });
      if (camState.targetZoom < 2.2) camState.targetZoom = 2.6;
      updateCamUI();
      renderFarmerSummaryFloat();
      renderSelectedFarmerCard();
      const fName = currentParcel?.farmers?.[idx]?.shortName || 'farmer';
      showToast(`Following ${fName}`);
    }
  });
}

if (elBtnLiveGossipClose) {
  elBtnLiveGossipClose.addEventListener('click', (e) => {
    e.stopPropagation();
    dismissLiveGossip();
  });
}
if (elBtnPinGossipFarm) {
  elBtnPinGossipFarm.addEventListener('click', (e) => {
    e.stopPropagation();
    pinGossipToFarm();
  });
}
if (elLiveGossipDock) {
  elLiveGossipDock.addEventListener('click', (e) => e.stopPropagation());
}

document.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable;
  if (e.key === 'Escape') {
    // Gossip stays open until the × close button — Escape does not dismiss it.
    if (liveGossipPinned) {
      return;
    }
    if (farmerSummaryOpen) {
      closeFarmerSummaryFloat();
      return;
    }
    if (selectedCharacter || camState.followFarmer) {
      setSelectedCharacter(null);
      if (camState.followFarmer) {
        camState.followFarmer = false;
        camState.followKind = 'farmer';
        camState.followIdx = -1;
        camState.followKey = null;
        updateCamUI();
      }
      renderSelectedFarmerCard();
      return;
    }
    if (isFullscreenMode) {
      setFullscreenMode(false);
    }
    return;
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  if (viewMode !== 'illustrated' && viewMode !== 'split') return;
  if (e.key === 'f' || e.key === 'F') {
    e.preventDefault();
    toggleFullscreenMode();
  } else if (e.key === '+' || e.key === '=') {
    e.preventDefault();
    setCameraZoom(Math.min(5.5, (camState.targetZoom || 1) * 1.32));
  } else if (e.key === '-' || e.key === '_') {
    e.preventDefault();
    const next = (camState.targetZoom || 1) / 1.32;
    if (next <= 1.06) resetCamera(false);
    else setCameraZoom(next);
  } else if (e.key === '0') {
    e.preventDefault();
    resetCamera(false);
  }
});

let pointerDownInfo = null;
const activePointers = new Map(); // pointerId -> { x, y }
let pinchState = null; // { dist, midX, midY }
let panVelEmaU = 0;
let panVelEmaV = 0;
let lastPanSampleMs = 0;

function getPinchMetrics() {
  if (activePointers.size < 2) return null;
  const pts = Array.from(activePointers.values());
  const a = pts[0];
  const b = pts[1];
  return {
    dist: Math.max(8, Math.hypot(b.x - a.x, b.y - a.y)),
    midX: (a.x + b.x) * 0.5,
    midY: (a.y + b.y) * 0.5,
  };
}

canvasIllustrated.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  noteCameraInteraction();
  camState.inertiaVelU = 0;
  camState.inertiaVelV = 0;
  panVelEmaU = 0;
  panVelEmaV = 0;
  lastPanSampleMs = performance.now();
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size >= 2) {
    // Enter two-finger pinch-to-zoom + simultaneous two-finger pan!
    pinchState = getPinchMetrics();
    if (pointerDownInfo) pointerDownInfo.moved = true;
    camState.dragging = true;
    if (camState.followFarmer) {
      camState.followFarmer = false;
      if (selectedCharacter) renderSelectedFarmerCard();
    }
    try {
      canvasIllustrated.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture not allowed
    }
    updateCamUI();
    return;
  }

  pointerDownInfo = {
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    moved: false,
  };
  camState.lastClientX = e.clientX;
  camState.lastClientY = e.clientY;
});

canvasIllustrated.addEventListener('pointermove', (e) => {
  if (!currentParcel) return;
  if (activePointers.has(e.pointerId)) {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  // Two-finger pinch-to-zoom around midpoint + smooth two-finger pan!
  if (activePointers.size >= 2 && pinchState) {
    const next = getPinchMetrics();
    if (next) {
      noteCameraInteraction();
      const ratio = next.dist / Math.max(8, pinchState.dist);
      const midDx = next.midX - pinchState.midX;
      const midDy = next.midY - pinchState.midY;
      pinchState = next;
      const cssW = canvasIllustrated.clientWidth || 1200;
      const cssH = canvasIllustrated.clientHeight || 675;
      const curVp = createIllustratedViewport(
        currentParcel.bounds,
        cssW,
        cssH,
        camState.zoom,
        camState.panU,
        camState.panV
      );
      if (Math.abs(midDx) > 0.1 || Math.abs(midDy) > 0.1) {
        const cPan = clampCameraPan(
          camState.targetZoom,
          camState.targetPanU - midDx / curVp.scale,
          camState.targetPanV - midDy / curVp.scale
        );
        camState.targetPanU = cPan.panU;
        camState.targetPanV = cPan.panV;
      }
      if (Math.abs(ratio - 1) > 0.002) {
        const nextZoom = Math.max(1, Math.min(5.5, camState.targetZoom * ratio));
        setCameraZoom(nextZoom, next.midX, next.midY);
      }
    }
    return;
  }

  if (pointerDownInfo && pointerDownInfo.pointerId === e.pointerId) {
    const moveDist = Math.hypot(e.clientX - pointerDownInfo.startX, e.clientY - pointerDownInfo.startY);
    if (!camState.dragging && moveDist >= 6) {
      pointerDownInfo.moved = true;
      camState.dragging = true;
      if (camState.followFarmer) {
        camState.followFarmer = false;
        if (selectedCharacter) renderSelectedFarmerCard();
      }
      try {
        canvasIllustrated.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      updateCamUI();
    }
  }

  if (!camState.dragging) {
    if (e.pointerType !== 'touch') {
      const hit = hitTestCharacterAtClientPoint(e.clientX, e.clientY);
      hoveredCharacter = hit;
      canvasIllustrated.classList.toggle('is-farmer-hover', !!hit);
    }
    return;
  }

  noteCameraInteraction();
  const dx = e.clientX - camState.lastClientX;
  const dy = e.clientY - camState.lastClientY;
  camState.lastClientX = e.clientX;
  camState.lastClientY = e.clientY;
  const cssW = canvasIllustrated.clientWidth || 1200;
  const cssH = canvasIllustrated.clientHeight || 675;
  const curVp = createIllustratedViewport(
    currentParcel.bounds,
    cssW,
    cssH,
    camState.zoom,
    camState.panU,
    camState.panV
  );
  const deltaU = -dx / curVp.scale;
  const deltaV = -dy / curVp.scale;
  const nowPerf = performance.now();
  const dtP = Math.max(0.004, Math.min(0.08, (nowPerf - lastPanSampleMs) * 0.001));
  lastPanSampleMs = nowPerf;
  panVelEmaU = panVelEmaU * 0.55 + (deltaU / dtP) * 0.45;
  panVelEmaV = panVelEmaV * 0.55 + (deltaV / dtP) * 0.45;
  const c = clampCameraPan(
    camState.targetZoom,
    camState.targetPanU + deltaU,
    camState.targetPanV + deltaV
  );
  camState.targetPanU = c.panU;
  camState.targetPanV = c.panV;
});

const endPan = (e) => {
  if (e && activePointers.has(e.pointerId)) {
    activePointers.delete(e.pointerId);
  }
  if (activePointers.size >= 2) {
    pinchState = getPinchMetrics();
    return;
  }
  if (pinchState) {
    pinchState = null;
    if (activePointers.size === 1) {
      const [remId, remPt] = Array.from(activePointers.entries())[0];
      pointerDownInfo = { pointerId: remId, startX: remPt.x, startY: remPt.y, moved: true };
      camState.lastClientX = remPt.x;
      camState.lastClientY = remPt.y;
      panVelEmaU = 0;
      panVelEmaV = 0;
      return;
    }
  }

  const wasDragging = camState.dragging;
  if (wasDragging) {
    camState.dragging = false;
    // Launch smooth pan inertia glide when user flicks/releases a drag while zoomed in!
    const recent = performance.now() - lastPanSampleMs < 85;
    if (recent && camState.targetZoom > 1.03 && !camState.followFarmer) {
      const spd = Math.hypot(panVelEmaU, panVelEmaV);
      if (spd > 1.2) {
        const cap = Math.min(1, 32 / spd);
        camState.inertiaVelU = panVelEmaU * cap * 0.72;
        camState.inertiaVelV = panVelEmaV * cap * 0.72;
        camState.lastInertiaMs = performance.now();
      }
    }
    updateCamUI();
  }
  const info = pointerDownInfo;
  pointerDownInfo = null;
  if (e && e.type === 'pointerup' && info && !info.moved && !wasDragging) {
    const isTouch = e.pointerType === 'touch';
    const hit = hitTestCharacterAtClientPoint(e.clientX, e.clientY, isTouch);
    if (hit) {
      lastTouchTap = null;
      const sameAsSelected = characterMatchKey(selectedCharacter, hit);
      setSelectedCharacter(hit);
      if (sameAsSelected) {
        // Clicking the already-selected character toggles Follow / Unfollow!
        toggleFollowForSelected(hit);
      } else {
        // Clicking any character on the map immediately starts Following them (green "Following ✓" button -> click to unfollow)!
        startFollowForCharacter(hit);
        renderSelectedFarmerCard();
        renderAlmanacRolloverAndWallet();
      }
    } else if (selectedCharacter) {
      lastTouchTap = null;
      setSelectedCharacter(null);
      if (camState.followFarmer) {
        stopFollowCharacter();
      }
      renderSelectedFarmerCard();
    } else if (isTouch && (viewMode === 'illustrated' || viewMode === 'split')) {
      // Mobile double-tap on empty ground -> smooth zoom in to 2.8× right at your thumb, or fit back to 1×!
      const nowTap = performance.now();
      if (
        lastTouchTap &&
        nowTap - lastTouchTap.time < 320 &&
        Math.hypot(e.clientX - lastTouchTap.x, e.clientY - lastTouchTap.y) < 34
      ) {
        lastTouchTap = null;
        if (camState.targetZoom > 1.35) {
          resetCamera(false);
        } else {
          camState.followFarmer = false;
          setCameraZoom(2.8, e.clientX, e.clientY);
        }
      } else {
        lastTouchTap = { time: nowTap, x: e.clientX, y: e.clientY };
      }
    }
  }
};
let lastTouchTap = null;
canvasIllustrated.addEventListener('pointerup', endPan);
canvasIllustrated.addEventListener('pointercancel', endPan);
// Prevent iOS Safari native page-pinch gestures on the farm canvas so two-finger pinch zooms the farm cleanly!
canvasIllustrated.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
canvasIllustrated.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });

const handleViewportResize = () => {
  drawStaticPlan();
  drawIllustratedFrame();
  drawWorkbenchFrame();
  if (almanacGrid && almanacState.open) {
    almanacGrid.render();
    updateAlmanacReadout();
  }
};
window.addEventListener('resize', handleViewportResize);
window.addEventListener('orientationchange', () => setTimeout(handleViewportResize, 120));
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', handleViewportResize);
}

// Expose helper for debugging / inspection
window.__ATLAS__ = {
  getParcel: () => currentParcel,
  getAlmanac: () => currentAlmanac,
  getTraits: () => extractParcelTraits(currentParcel, lighting, season, weather),
  loadSeed,
  setLighting,
  setSeason,
  setWeather,
  setPixelArt,
  toggleAlmanac,
  setAlmanacMoment,
  setViewMode,
  setShowTraits,
  selectWorkbenchAsset,
  previewIceSkating,
  previewIceFishing,
  getActiveIceFishingHole: () =>
    currentParcel
      ? getActiveIceFishingHole(currentParcel, getWorldTimeSec(), {
          season,
          worldHours: almanacState.year * 8760 + (almanacState.dayOfYear - 1) * 24 + almanacState.hour,
        })
      : null,
  previewPondFishing,
  previewTownSquareDance,
  previewBirthdayParty,
  previewLoversBouquet,
  previewLoversPicnic,
  previewLoversStargaze,
  previewPorchNightcap,
  previewSmokeCircle,
  getEffectiveCanvasDpr,
  previewTownSquareRomance,
  previewCampfire,
  previewBenchRelax: () => {
    forceSkating = false;
    forceFishing = false;
    forceIceFishing = false;
    forceBench = true;
    transitionLightingTo('day', { animate: true });
    weather = 'clear';
    drawIllustratedFrame();
    return Boolean(findRiversideBench(currentParcel));
  },
  previewPetCuddle: () => {
    forceSkating = false;
    forceFishing = false;
    forceIceFishing = false;
    forcePetCuddle = true;
    transitionLightingTo('day', { animate: true });
    drawIllustratedFrame();
    return (currentParcel?.fauna?.pets || []).length;
  },
  previewCoupleBenchDate: () => {
    forceSkating = false;
    forceFishing = false;
    forceIceFishing = false;
    forceBench = false;
    forceCoupleBench = true;
    transitionLightingTo('day', { animate: true });
    weather = 'clear';
    drawIllustratedFrame();
    return Boolean(findRiversideBench(currentParcel));
  },
  previewRelationshipDrama: triggerDramaPreview,
  shuffleCrewMoods,
  triggerFishCatchNow,
  getCrewProfile: getCurrentCrewProfile,
  previewFarmStand,
  previewOddCropEvent,
  previewNewYearsRollover,
  rerollCurrentYearEvents,
  setAlmanacYear,
  setAlmanacTab,
  triggerStandStockNow,
  triggerStandSaleNow,
  getEconomy: () => economyRuntime,
  exportClean4K: () => exportClean4K(currentParcel, { lighting, season, weather, pixelArt, lowPoly3D }),
  exportCollectorPrint4K: () => exportCollectorPrint4K(currentParcel, { lighting, season, weather, pixelArt, lowPoly3D }),
};

buildWorkbenchCatalog();
preloadAssetSprites(() => {
  loadSeed(currentSeed, { snapToFarmNow: wantsFarmLiveNow });
  requestAnimationFrame(tick);
});

// Live farm-world clock refresh: 6 real minutes = 1 farm hour (ticks every 30s in 5-min farm steps!)
let lastGalleryLiveRefreshMs = Date.now();
setInterval(() => {
  const nowMs = Date.now();
  if (viewMode === 'gallery') {
    if (nowMs - lastGalleryLiveRefreshMs >= 60000) {
      lastGalleryLiveRefreshMs = nowMs;
      renderGalleryView();
    }
  } else if (almanacState.liveNow && !almanacState.playing && currentAlmanac) {
    const syncedNowMs = nowMs + (activeWorldSync?.getClockOffsetMs?.() || 0);
    if (economyRuntime && currentParcel && economyRuntime.seed === currentParcel.seed) {
      economyRuntime.touchActive(syncedNowMs, true);
    }
    const farmNow = getFarmNowMoment(currentAlmanac, new Date(syncedNowMs), currentFarmBirth);
    if (farmNow.year !== almanacState.year) {
      setAlmanacYear(farmNow.year);
      almanacState.dayOfYear = farmNow.dayOfYear;
      almanacState.hour = farmNow.hour;
      applyAlmanacMomentToScene({ syncUrl: false, isLiveNow: true });
    } else if (
      farmNow.dayOfYear !== almanacState.dayOfYear ||
      Math.abs(farmNow.hour - almanacState.hour) >= 1 / 12 - 0.001
    ) {
      almanacState.dayOfYear = farmNow.dayOfYear;
      almanacState.hour = farmNow.hour;
      applyAlmanacMomentToScene({ syncUrl: false, isLiveNow: true });
    }
  }
}, 10000);

// Catch up elapsed time seamlessly when returning to a backgrounded browser tab!
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (currentParcel) saveFarmShortTermMemory(currentParcel);
      return;
    }
    if (document.visibilityState === 'visible' && viewMode !== 'gallery' && currentParcel && currentAlmanac && economyRuntime) {
      const nowMs = Date.now();
      economyRuntime.simulateElapsedAway({
        parcel: currentParcel,
        almanac: currentAlmanac,
        nowMs,
        birth: currentFarmBirth,
      });
      if (almanacState.liveNow && !almanacState.playing) {
        const farmNow = getFarmNowMoment(currentAlmanac, new Date(nowMs), currentFarmBirth);
        if (farmNow.year !== almanacState.year) {
          setAlmanacYear(farmNow.year, { openDrawer: almanacState.open });
        }
        almanacState.dayOfYear = farmNow.dayOfYear;
        almanacState.hour = farmNow.hour;
        applyAlmanacMomentToScene({ syncUrl: false, isLiveNow: true });
      }
    }
  });
}
