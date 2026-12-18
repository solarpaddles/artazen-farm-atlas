import { normalizeSeed, randomSeedString } from './core/prng.js';
import { cropAppearance } from './core/crops.js';
import { farmHours } from './core/farmHours.js';
import { farmWeekday, getWeekendPlan } from './core/farmWeek.js';
import { applyDailyRhythm, farmerIntent, placeName, recordFarmLife, remember, visitRecap, visitSnapshot } from './core/farmLife.js';
import { getStandReport } from './core/standStories.js';
import { escapeText, intentHtml, memoriesHtml, standHtml, updateStories, weekHtml } from './studio/farmStories.js';
import { evaluateFarmFrame, recordSharedLeisure } from './simulation/farmFrame.js';
import { settleFarmerWork, settleVisitors } from './simulation/farmTrade.js';
import { cameraGroundPoint, createIllustratedViewport, worldToCameraSpace } from './core/camera.js';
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
} from './core/almanac.js';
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
  getFarmGoodsCatalog,
} from './core/economy.js';
import { createFarmRelationshipGraph } from './core/relationships.js';
import {
  isFarmFeedPinnedByDefault,
  mergeFarmFeedEntries,
  pushFarmDiaryEntry,
  setFarmFeedPinnedPreference,
  clearFarmDiary,
} from './core/farmDiary.js';
import { startFarmSession, FARM_MEM_PREFIX, worldSeconds } from './simulation/farmSession.js';
import { getAsset } from './catalog/assets.js';
import { generateParcel } from './generator/parcel.js';
import { renderIllustratedView } from './render/illustratedRenderer.js';
import {
  getActiveCampfirePos,
  getFollowableEventGuests,
} from './render/events.js';
import {
  ARTAZEN_FARMERS,
  findBirthdayGatheringSpot,
  findFishingSpot,
  findLoversPicnicSpot,
  findRiversideBench,
  getActiveIceFishingHole,
  isFishingBreakActive,
  isIceSkatingActive,
  findCottagePorchSeats,
  findGreenhouseSmokeSpots,
} from './render/farmers.js';
import {
  getFarmAudioVolume,
  isFarmAudioMuted,
  setFarmAudioVolume,
  tickFarmAudio,
  toggleFarmAudioMuted,
  unlockFarmAudio,
} from './audio/farmAudio.js';
import { renderOverheadPlan } from './render/planRenderer.js';
import { preloadAssetSprites } from './render/sprites.js';
import { extractParcelTraits } from './studio/traits.js';
import {
  buildSolarBarGradient,
  createAlmanacGridController,
  describeAlmanacMoment,
  renderHourlyWeatherStrip,
} from './studio/almanacUi.js';
import {
  SHOWCASE_GALLERY_SEEDS,
  createGalleryController,
  deleteUserFarm,
  ensureCreatedSeed,
  isSeedPinned,
  isUserManagedFarm,
  togglePinnedSeed,
} from './studio/gallery.js';
import {
  WORKBENCH_GROUPS,
  WORKBENCH_EXPERIMENTS,
  getWorkbenchItem,
  getWorkbenchAssetDef,
  renderAssetWorkbench,
} from './studio/workbench.js';
import {
  exportClean4K,
  exportCollectorPrint4K,
  exportOverheadBlueprint,
  exportWorkbenchSpecimen,
} from './studio/exporter.js';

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
const elBtnWatch = document.getElementById('btn-vp-watch');
const elBtnVpMute = document.getElementById('btn-vp-mute');
const elVpVolume = document.getElementById('vp-volume');
const elBtnReturnLive = document.getElementById('btn-return-live');
let isFullscreenMode = false;
let farmAudioUnlocked = false;
let lastAudioTickMs = 0;

function syncMuteHud() {
  if (!elBtnVpMute) return;
  const muted = isFarmAudioMuted();
  elBtnVpMute.classList.toggle('is-muted', muted);
  elBtnVpMute.setAttribute('aria-pressed', String(muted));
  elBtnVpMute.title = muted ? 'Unmute farm ambience' : 'Mute farm ambience';
  elBtnVpMute.setAttribute('aria-label', muted ? 'Unmute farm ambience' : 'Mute farm ambience');
  elBtnVpMute.textContent = muted ? '🔇' : '🔊';
}

async function ensureFarmAudioUnlocked() {
  if (farmAudioUnlocked) return true;
  const ok = await unlockFarmAudio();
  farmAudioUnlocked = Boolean(ok);
  return farmAudioUnlocked;
}

const hashParams = new URLSearchParams(location.hash.slice(1));
const openInWatch = new URLSearchParams(location.search).get('watch') === '1';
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
  : hasExplicitHashSeed || openInWatch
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
let liveFrame = null;
let watchMode = false;
let journals = new Map();
const recap = document.getElementById('visit-recap');
const thoughtPuff = document.getElementById('thought-puff');
const visitKey = seed => `artazen_last_visit:${seed}`;
let visitReady = false;
recap?.querySelector('button')?.addEventListener('click', () => { recap.hidden = true; });

function currentWorldHours() {
  return isLiveScene() && Number.isFinite(liveClockHours) ? liveClockHours : farmHours(almanacState);
}

function showRecap() {
  if (!recap || !currentParcel || !economyRuntime || !isLiveScene() || visitReady) return;
  visitReady = true;
  let prev;
  try { prev = JSON.parse(localStorage.getItem(visitKey(currentParcel.seed))); } catch {}
  const now = visitSnapshot(economyRuntime, serverNow());
  try { localStorage.setItem(visitKey(currentParcel.seed), JSON.stringify(now)); } catch {}
  const items = visitRecap(prev, now, mergeFarmFeedEntries(currentParcel.seed, relationshipGraph?.log, 16));
  recap.hidden = !items.length;
  if (items.length) recap.querySelector('ul').innerHTML = items.map(t => `<li>${escapeText(t)}</li>`).join('');
}

function focusPlace(target) {
  if (!currentParcel) return;
  const point = target === 'stand' ? currentParcel.farmstand?.position
    : target === 'porch' ? currentParcel.objects.find(o => o.assetId === 'cottage_timber')?.position
    : target === 'bench' ? findRiversideBench(currentParcel)?.origin
    : target === 'square' ? currentParcel.farmSquare?.center
    : currentParcel.woodland?.sites.find(s => s.id === target)?.pos;
  if (!point) return;
  if (almanacState.open) toggleAlmanac(false);
  focusCameraOnWorldPoint(point, 2.35);
}

function liveMarket() {
  if (!economyRuntime || !liveFrame) return null;
  const { goods, stock, cuts, version } = economyRuntime;
  return { goods, stock, version, crops: cropAppearance(cuts, liveFrame.worldHours) };
}

function serverNow() {
  return activeWorldSync?.getServerNowMs?.() ?? Date.now();
}

function isLiveScene() {
  return (viewMode === 'illustrated' || viewMode === 'split') && almanacState.liveNow && !almanacState.playing;
}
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
let dancePartyActive = false;
let lastDancePartyAtSec = -9999;
const lastSwimDiaryDay = new Map();
const lastBirthdayDiaryDay = new Map();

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
let activeWorldSync = null;
let farmOpenedPerfMs = 0;
let lastCalendarSlot = null;
let liveClockHours = 0;
let lastRenderedRelationships = -1;
let liveSource = null;
const moodMemory = {
  farmerPetBoostUntil, farmerBenchBoostUntil, farmerLoveBoostUntil, farmerBirthdayBoostUntil,
  farmerBouquetBoostUntil, farmerPicnicBoostUntil, farmerStargazeBoostUntil, farmerPieBoostUntil,
  farmerCiderBoostUntil, farmerHeartbreakUntil, farmerUneasyUntil, farmerComfortBoostUntil,
  farmerPoopPenaltyUntil, lastPetCuddleSeen, lastBenchRelaxSeen, lastPoopStepSeen, lastPieGiftSeen,
  lastCiderGiftSeen, lastBirthdayDiaryDay, lastSwimDiaryDay,
};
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

function getWorldTimeSec() {
  return worldSeconds(serverNow());
}

function isWorldSyncFollower() {
  return activeWorldSync?.isFollower() ?? false;
}

function refreshLiveCalendar(now, immediate = false) {
  const slot = Math.floor(now / 1000);
  if (!immediate && slot === lastCalendarSlot) return;
  lastCalendarSlot = slot;
  const moment = getFarmNowMoment(currentAlmanac, new Date(now), currentFarmBirth);
  liveClockHours = farmHours(moment);
  if (!immediate && moment.year === almanacState.year && moment.dayOfYear === almanacState.dayOfYear &&
      moment.hour === almanacState.hour) return;
  almanacState.dayOfYear = moment.dayOfYear;
  almanacState.hour = moment.hour;
  almanacState.year = moment.year;
  if (currentAlmanac.year !== moment.year) rebuildCurrentAlmanac();
  economyRuntime.year = moment.year;
  applyAlmanacMomentToScene({ syncUrl: false, animateLighting: !immediate, redraw: false });
}

function leaveFarm() {
  if (currentParcel && economyRuntime && isLiveScene() && visitReady) {
    try { localStorage.setItem(visitKey(currentParcel.seed), JSON.stringify(visitSnapshot(economyRuntime, serverNow()))); } catch {}
  }
  activeWorldSync?.disconnect();
  activeWorldSync = null;
  updateWorldSyncPill(null);
}

// Manual dates and Test scenes use a disposable cast and ledger. Simulation
// caches are keyed by parcel identity; the immutable geometry can be shared.
function beginPreview() {
  if (liveSource || !currentParcel || !economyRuntime) return;
  leaveFarm();
  almanacState.liveNow = false;
  liveSource = {
    currentParcel, economyRuntime, relationshipGraph, moodNonce,
    journals: new Map(journals),
    moods: Object.values(moodMemory).map((map) => new Map(map)),
    lastSocialSeqSeen, lastVisitorGreetSeqSeen, lastBenchDateSeqSeen,
    dancePartyActive, lastDancePartyAtSec,
  };
  currentParcel = { ...currentParcel };
  economyRuntime = createFarmEconomyRuntime(currentParcel, almanacState.year, { ignoreStorage: true });
  economyRuntime.applyRemoteState(liveSource.economyRuntime.exportState());
  relationshipGraph = createFarmRelationshipGraph(currentParcel, { ignoreStorage: true });
  relationshipGraph.applyRemoteState(liveSource.relationshipGraph.exportState());
  liveFrame = null;
}

function endPreview() {
  if (!liveSource) return;
  ({
    currentParcel, economyRuntime, relationshipGraph, moodNonce,
    journals,
    lastSocialSeqSeen, lastVisitorGreetSeqSeen, lastBenchDateSeqSeen,
    dancePartyActive, lastDancePartyAtSec,
  } = liveSource);
  Object.values(moodMemory).forEach((map, i) => {
    map.clear();
    for (const [id, value] of liveSource.moods[i]) map.set(id, value);
  });
  clearLeisureForceFlagsExcept();
  forceDrama = null;
  forcePetCuddle = false;
  liveSource = null;
  liveFrame = null;
  lastRenderedWalletVersion = -1;
}

function syncWorldSyncActiveFlag() {
  const previewing = !almanacState.liveNow && (viewMode === 'illustrated' || viewMode === 'split');
  if (almanacState.liveNow) endPreview();
  else if (previewing) beginPreview();
  if (elBtnReturnLive.hidden === previewing) elBtnReturnLive.hidden = !previewing;
  if (!currentParcel || !currentAlmanac || !economyRuntime || document.hidden || !isLiveScene()) {
    if (activeWorldSync) leaveFarm();
    return;
  }
  if (activeWorldSync) return;
  farmOpenedPerfMs = performance.now();
  lastCalendarSlot = null;
  activeWorldSync = startFarmSession({
    parcel: currentParcel, birth: currentFarmBirth, economy: economyRuntime, relationships: relationshipGraph,
    moods: moodMemory, journals, onStatus: updateWorldSyncPill,
    onBirth(birth, now) {
      currentFarmBirth = birth;
      saveFarmBirth(birth);
      refreshLiveCalendar(now, true);
    },
    onChange() {
      showRecap();
      lastRenderedWalletVersion = -1;
      renderAlmanacRolloverAndWallet();
      renderFarmGossipFeeds();
    },
  });
}

window.addEventListener('pagehide', leaveFarm);
window.addEventListener('pageshow', syncWorldSyncActiveFlag);
document.addEventListener('visibilitychange', syncWorldSyncActiveFlag);
document.addEventListener('freeze', leaveFarm);
document.addEventListener('resume', syncWorldSyncActiveFlag);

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
    localStorage.removeItem(visitKey(norm));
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
  syncWorldSyncActiveFlag();
  if (typeof document !== 'undefined') {
    document.body.classList.toggle('is-home', viewMode === 'gallery');
  }
  if (viewMode === 'gallery') {
    elTitle.textContent = 'Artazen Farms';
    elMeta.textContent = '';
  } else {
    elTitle.textContent = currentParcel.title;
    const tempPart =
      activePhenology && Number.isFinite(activePhenology.tempF)
        ? ` · ${activePhenology.tempF}°F`
        : '';
    const regionPart = currentAlmanac?.regionTag ? ` · ${currentAlmanac.regionTag}` : '';
    const goodsTags = getFarmGoodsCatalog(currentParcel)
      .filter((g) => g.role !== 'fish')
      .slice(0, 3)
      .map((g, i) => (i === 0 ? currentParcel.primaryFarmId : String(g.shortName || '').toLowerCase()));
    const goodsLabel = goodsTags.length ? goodsTags.join(' + ') : currentParcel.primaryFarmId;
    elMeta.textContent = `${currentParcel.seed}${regionPart}${tempPart} · ${goodsLabel}`;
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
    elGalleryStyleGroup.hidden = true;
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

  if (elBtnViewGallery) {
    elBtnViewGallery.hidden = viewMode === 'gallery';
    elBtnViewGallery.classList.toggle('is-active', viewMode === 'gallery');
  }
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

function setWatchMode(enabled) {
  if (enabled && viewMode !== 'illustrated' && viewMode !== 'split') return;
  if (watchMode === enabled) return;
  watchMode = enabled;
  hoveredCharacter = null;
  canvasIllustrated.classList.remove('is-farmer-hover');
  document.body.classList.toggle('is-watching', enabled);
  elBtnWatch.setAttribute('aria-pressed', String(enabled));
  canvasIllustrated.setAttribute('aria-label', enabled
    ? 'Living farm. Tap the farm, press W or Escape to show controls.' : 'Living farm');
  (enabled ? canvasIllustrated : elBtnWatch).focus({ preventScroll: true });
  if (!enabled) {
    renderAlmanacRolloverAndWallet();
    renderFarmGossipFeeds();
    renderSelectedFarmerCard();
  }
  requestAnimationFrame(handleViewportResize);
}

elBtnWatch.addEventListener('click', () => setWatchMode(!watchMode));
if (elBtnVpMute) {
  syncMuteHud();
  elBtnVpMute.addEventListener('click', async () => {
    await ensureFarmAudioUnlocked();
    toggleFarmAudioMuted();
    syncMuteHud();
  });
}
if (elVpVolume) {
  const startVol = Math.round(getFarmAudioVolume() * 100);
  elVpVolume.value = String(startVol);
  elVpVolume.setAttribute('aria-valuenow', String(startVol));
  elVpVolume.addEventListener('input', async () => {
    await ensureFarmAudioUnlocked();
    const v = Number(elVpVolume.value) / 100;
    setFarmAudioVolume(v);
    elVpVolume.setAttribute('aria-valuenow', elVpVolume.value);
    if (v <= 0.001 && !isFarmAudioMuted()) {
      toggleFarmAudioMuted();
      syncMuteHud();
    } else if (v > 0.001 && isFarmAudioMuted()) {
      toggleFarmAudioMuted();
      syncMuteHud();
    }
  });
}
const unlockAudioOnce = () => {
  ensureFarmAudioUnlocked();
};
window.addEventListener('pointerdown', unlockAudioOnce, { once: true, passive: true });
window.addEventListener('keydown', unlockAudioOnce, { once: true });
elBtnReturnLive.addEventListener('click', () => jumpToLiveToday({ toast: false }));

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
  return applyDailyRhythm(evaluateParcelCrewProfile(currentParcel, {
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
  }), currentWorldHours(), journals);
}

function getHeroFarmerTarget(timeSec) {
  if (!currentParcel || !currentParcel.farmers?.length) return null;
  const states = getLiveFarmerStatesNow();
  // Support smooth Follow-Cam on Farmers, Farm Pets (dogs & cats), AND Visiting Villagers!
  if (camState.followKind === 'pet') {
    const petStates = liveFrame?.petStates || [];
    const pst = petStates[camState.followIdx];
    if (!pst || !pst.pos) return null;
    const [u, v] = worldToCameraSpace([pst.pos[0], pst.pos[1], (pst.pos[2] || 0) + 0.45]);
    return { u, v };
  }
  if (camState.followKind === 'villager') {
    const villagers = liveFrame?.villagers || [];
    const vst = villagers.find((v) => (v.visitKey || v.villager?.id) === camState.followKey);
    if (!vst || !vst.pos) {
      // Visitor finished their stroll & left the farm — gently release Follow-Cam!
      const endedVisit = camState.followKey;
      camState.followFarmer = false;
      camState.followKind = 'farmer';
      camState.followKey = null;
      updateCamUI();
      if (selectedCharacter?.kind === 'villager' && selectedCharacter.key === endedVisit) {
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
    let idx = liveFrame?.skatingActive
      ? states.findIndex((s) => s.state === 'skating')
      : forceIceFishing
      ? states.findIndex((s) => s.state === 'ice_fishing' || s.state === 'ice_drilling' || s.onFrozenIce)
      : liveFrame?.fishingActive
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
  const inspecting = Boolean(almanacState.hoverDay || almanacState.inspectDay);
  if (elAlmDaySummary) elAlmDaySummary.hidden = almanacState.liveNow && !inspecting;
  elAlmDateTitle.textContent = desc.title;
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
  const drive = temperDriveLabel(t.work);
  const social = { 'Very shy': 'very shy', Shy: 'a little shy', Balanced: 'easy in company', Outgoing: 'outgoing', 'Very outgoing': 'the life of the party' }[temperShyLabel(t.shy)];
  const humor = { Hilarious: 'and always joking', Funny: 'with a quick wit', Balanced: 'with a dry sense of humor', Serious: 'with a serious streak', 'Very serious': 'and very serious' }[temperFunnyLabel(t.funny)];
  return `${drive}, ${social}, ${humor}.`;
}

const farmerCardTabs = new Map();

function renderMoodBlockHtml(member, { includeDrivers = true } = {}) {
  const hap = Number.isFinite(member?.happiness) ? member.happiness : 50;
  const hapClass = hap >= 72 ? 'is-high' : hap <= 35 ? 'is-low' : '';
  const drivers = includeDrivers ? (member?.happinessDrivers || []).slice(0, 2) : [];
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

function renderMoodDriversHtml(member) {
  const drivers = (member?.happinessDrivers || []).slice(0, 2);
  if (!drivers.length) return '';
  return `<div class="fc-mood-drivers">${drivers
    .map(
      (d) =>
        `<span class="fc-chip ${d.delta >= 0 ? 'is-pos' : 'is-neg'}">${d.icon} ${d.label.split(' ')[0]} ${d.delta >= 0 ? '+' : ''}${d.delta}</span>`
    )
    .join('')}</div>`;
}

function renderTemperamentBarsHtml(member) {
  const t = member?.temperament || { work: 50, shy: 50, funny: 50 };
  const rows = [
    { label: 'Drive', val: t.work, cls: 'is-work', low: 'Laid-back', high: 'Hard-working' },
    { label: 'Social', val: 100 - t.shy, cls: 'is-shy', low: 'Shy', high: 'Outgoing' },
    { label: 'Humor', val: t.funny, cls: 'is-funny', low: 'Serious', high: 'Funny' },
  ];
  return `
    <div class="fc-personality">
      <p class="fc-pers-blurb">${temperSummaryLine(t)}</p>
      <div class="fc-temp">
        ${rows
          .map((r) => {
            const pct = Math.max(4, Math.min(96, r.val));
            return `
              <div class="fc-temp-row" title="${r.label}: ${Math.round(r.val)}/100">
                <span class="fc-temp-pole">${r.low}</span>
                <div class="fc-temp-track ${r.cls}" aria-label="${r.label} ${Math.round(r.val)} of 100">
                  <i style="left:${pct}%"></i>
                </div>
                <span class="fc-temp-pole is-high">${r.high}</span>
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
  if (watchMode) return;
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

  if (!economyRuntime || economyRuntime.seed !== currentParcel.seed) return;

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
  const hours = currentWorldHours();
  const report = getStandReport(economyRuntime, hours);
  const standBox = document.getElementById('stand-report');
  if (standBox) standBox.innerHTML = standHtml(report);
  const weekBox = document.getElementById('farm-week');
  if (weekBox) {
    const plan = liveFrame?.weekendPlan ?? getWeekendPlan(currentParcel, {
      worldHours: hours, season, weather, crew: crewProfile.crew, relationships: relationshipGraph,
    });
    const out = getLiveFarmerStatesNow().some(st => st?.outing);
    weekBox.innerHTML = weekHtml(currentParcel, hours, plan, out);
  }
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
  if (elWalletToday) elWalletToday.textContent = `${report.deliveries}`;
  if (elWalletAvgSub) {
    elWalletAvgSub.textContent = `${report.customers} sales · $${report.sales} today`;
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
      ? getFarmNowMoment(currentAlmanac, new Date(serverNow()), currentFarmBirth)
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
    elWalletGoodsList.innerHTML = report.goods
      .map((g) => {
        const pct = Math.min(100, Math.round((g.stock / Math.max(1, g.target)) * 100));
        const spec = economyRuntime.goods.find(x => x.id === g.id);
        return `
          <div class="wg-row">
            <span class="wg-icon">${g.icon}</span>
            <div class="wg-info">
              <div class="wg-name-row">
                <span>${escapeText(g.name)}</span>
                <span class="wg-price">$${g.price}/${g.unit}</span>
              </div>
              <div class="wg-bar-track"><div class="wg-bar-fill" style="width:${pct}%;background:${spec?.color || '#4a8e58'}"></div></div>
              <div class="wg-reason">${escapeText(g.reason)}</div>
            </div>
            <span class="wg-qty">${g.stock}/${g.target}</span>
          </div>
        `;
      })
      .join('');
  }

  if (elWalletLogList) {
    if (!economyRuntime.log.length) {
      elWalletLogList.innerHTML = `<div class="wlog-empty">Farmers stock the stand. Visitors pay for what they take home.</div>`;
    } else {
      elWalletLogList.innerHTML = economyRuntime.log
        .map((entry) => {
          const amtHtml =
            entry.amount > 0
              ? `<span class="wlog-amt">+$${Number(entry.amount)}</span>`
              : entry.amount < 0
              ? `<span class="wlog-amt is-payroll">−$${Math.abs(entry.amount)}</span>`
              : entry.kind === 'payroll'
              ? `<span class="wlog-amt is-payroll">IOU</span>`
              : `<span class="wlog-amt is-stock">to stand</span>`;
          return `
            <div class="wlog-row">
              <span class="wlog-left">
                <span>${escapeText(entry.icon)}</span>
                <span class="wlog-text" title="${escapeText(entry.text)}">${escapeText(entry.text)}</span>
                <span class="wlog-time">${escapeText(entry.time)}</span>
              </span>
              ${amtHtml}
            </div>
          `;
        })
        .join('');
    }
  }

  if (elWalletCrewList) {
    const liveStates = getLiveFarmerStatesNow();
    if (elFarmersCrewTitle) {
      const n = crewProfile.crew.length;
      elFarmersCrewTitle.textContent = `${n} ${n === 1 ? 'Farmer' : 'Farmers'} on ${currentParcel.title}`;
    }
    if (elFarmersCrewSub) {
      elFarmersCrewSub.textContent = `Avg ${crewProfile.avgHarvestMult.toFixed(2)}× harvest · mood, personality & bonds`;
    }
    updateStories(elWalletCrewList, crewProfile.crew
      .map((member, idx) =>
        buildFarmerSummaryCardHtml(idx, {
          member,
          liveState: liveStates[idx],
          focused: focusedFarmerIdx === idx,
        })
      )
      .join(''));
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
  const activeTab = farmerCardTabs.get(m.farmerId) || 'now';
  const bonds = relationshipGraph?.getSummariesForFarmer(m.farmerId) || [];
  const memories = memoriesHtml(currentParcel, m.farmerId, journals.get(m.farmerId), bonds, { showHeading: false });
  const hasBonds = Boolean(memories);
  const tab = activeTab === 'bonds' && !hasBonds ? 'now' : activeTab;
  return `
    <div class="wcrew-card fc-card ${focused ? 'is-focused' : ''}" data-farmer-card-idx="${idx}" data-fc-farmer-id="${escapeText(m.farmerId)}" title="${titleTip}">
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
      ${renderMoodBlockHtml(m, { includeDrivers: false })}
      <div class="fc-tabs" role="tablist" aria-label="${escapeText(m.name)} details">
        <button type="button" class="fc-tab ${tab === 'now' ? 'is-active' : ''}" role="tab" aria-selected="${tab === 'now'}" data-fc-tab="now">Now</button>
        <button type="button" class="fc-tab ${tab === 'traits' ? 'is-active' : ''}" role="tab" aria-selected="${tab === 'traits'}" data-fc-tab="traits">Traits</button>
        ${hasBonds ? `<button type="button" class="fc-tab ${tab === 'bonds' ? 'is-active' : ''}" role="tab" aria-selected="${tab === 'bonds'}" data-fc-tab="bonds">Bonds</button>` : ''}
      </div>
      <div class="fc-pane" data-fc-pane="now" ${tab === 'now' ? '' : 'hidden'}>
        ${renderMoodDriversHtml(m)}
        <div class="fc-intent">${intentHtml(currentParcel, fObj, m, st, economyRuntime, liveFrame?.weekendPlan, currentWorldHours())}</div>
      </div>
      <div class="fc-pane" data-fc-pane="traits" ${tab === 'traits' ? '' : 'hidden'}>
        ${renderTemperamentBarsHtml(m)}
      </div>
      ${hasBonds ? `<div class="fc-pane" data-fc-pane="bonds" ${tab === 'bonds' ? '' : 'hidden'}>${memories}</div>` : ''}
    </div>
  `;
}

function noteFarmDiary(partial) {
  if (!currentParcel?.seed || !partial?.text || liveSource) return null;
  const entry = pushFarmDiaryEntry(currentParcel.seed, {
    atMs: serverNow(),
    ...partial,
    time: partial.time || formatHour12(almanacState.hour),
  });
  if (entry?.farmerId && ['stock', 'fish', 'pet', 'reading', 'birthday', 'bandit'].includes(entry.kind)) {
    remember(journals, entry.farmerId, {
      key: entry.dedupeKey, dayIndex: Math.floor(currentWorldHours() / 24), kind: entry.kind, text: entry.text,
    });
  }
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
      ? '<div class="farm-gossip-empty">Farm Feed logs outings, market sales, bench sits, dances, greets &amp; shared moments as they happen.</div>'
      : '<div class="farm-gossip-empty">Waiting for today’s farm stories…</div>';
  }
  const farmers = currentParcel?.farmers || [];
  // Older saved or synced entries predate farmer links; recover them from the text.
  const namedFarmer = (text = '') => {
    let best = null;
    let at = Infinity;
    for (const f of farmers) {
      const m = new RegExp(`\\b${f.shortName}\\b`).exec(text);
      if (m && m.index < at) {
        at = m.index;
        best = f.id;
      }
    }
    return best;
  };
  return entries
    .map((ev) => {
      const farmerId = farmers.some((f) => f.id === ev.farmerId) ? ev.farmerId : namedFarmer(ev.text);
      const attrs = [
        farmerId ? `data-farmer-id="${escapeText(farmerId)}"` : '',
        ev.siteId ? `data-site="${escapeText(ev.siteId)}"` : '',
        ev.target === 'stand' ? 'data-counter' : '',
      ].filter(Boolean).join(' ');
      const tag = attrs ? 'button type="button"' : 'div';
      const close = attrs ? 'button' : 'div';
      return `
      <${tag} class="farm-gossip-row is-${escapeText(ev.kind || 'life')}" ${attrs}>
        <span>${escapeText(ev.icon || '🌾')} ${escapeText(ev.text)}</span>
        ${ev.time ? `<span class="farm-gossip-time">${escapeText(ev.time)}</span>` : ''}
      </${close}>`;
    })
    .join('');
}

const renderedGossip = new WeakMap();
function renderFarmGossipFeeds() {
  if (watchMode) return;
  const setHtml = (el, html) => {
    if (el && renderedGossip.get(el) !== html) {
      el.innerHTML = html;
      renderedGossip.set(el, html);
    }
  };
  setHtml(elFarmGossipList, buildGossipListHtml({ maxRows: 16, emptyHub: true }));
  setHtml(elLiveGossipList, buildGossipListHtml({ maxRows: 8, emptyHub: false }));
  requestAnimationFrame(() => updateLiveCornerStack());
}

function updateLiveCornerStack() {
  if (watchMode || typeof document === 'undefined') return;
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
  if (st?.outing) {
    const place = placeName(currentParcel, st.outing.siteId);
    return st.outing.phase === 'visiting' ? `🌲 ${st.outing.activity} at ${place}`
      : st.outing.phase === 'returning' ? `🌲 Heading back from ${place}` : `🌲 Walking to ${place}`;
  }
  if (st?.benchActivity === 'friends') return '🪑 Taking a break with a friend';
  if (st?.socialKind === 'chore_help') return '🤝 Helping with chores';
  if (st?.socialKind === 'snack_share') return '🍎 Sharing a snack';
  if (st?.greetingVisitor) return st.visitorFamiliarity > 0 ? '👋 Greeting a familiar face' : '👋 Saying hello';
  if (st?.workPhase === 'carrying' && st.carryingGood) {
    const good = economyRuntime?.goods.find((g) => g.id === st.standGoodId);
    if (good) return `${good.icon} Taking ${good.shortName} to the stand`;
  }
  if (st?.state === 'night_barn_check') return '🏚 Night Barn Check';
  if (st?.state === 'day_barn_check') return '🏚 Day Barn Check';
  if (st?.state === 'moonlit_cards') return '🃏 Moonlit Card Game';
  if (st?.state === 'day_cards') return '🃏 Porch Card Game';
  if (st?.state === 'square_cocoa') return '☕ Hot Cocoa on the Square';
  if (st?.state === 'day_square_cocoa') return '☕ Cocoa on the Square';
  if (st?.state === 'porch_nightcap') return '🍵 Porch Nightcap';
  if (st?.state === 'dancing') return '🎶 Dancing';
  if (st?.state === 'square_romance') return '💕 Slow Dance';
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
    : st?.state === 'bench_reading'
    ? '📖 Reading on the Bench'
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
    ? st?.walkChat
      ? '😂 Joking while walking'
      : '😂 Joking'
    : st?.state === 'chatting'
    ? st?.walkChat
      ? '💬 Chatting while walking'
      : '💬 Chatting'
    : st?.state === 'stocking' || st?.handingOff
    ? '🧺 Stocking the Stand'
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
  return liveFrame?.farmerStates || [];
}

const DOG_BREED_NAMES = ['Golden Farm Retriever', 'Border Collie', 'Spotted Barn Hound'];
const CAT_BREED_NAMES = ['Ginger Barn Tabby', 'Tuxedo Farm Cat', 'Calico Meadow Cat'];

function getLivePetsAndVillagersNow() {
  return liveFrame || { petStates: [], villagers: [] };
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
  if (vst.gotCider && vst.dancing) return '🎶 Cider-Happy Dancing';
  if (vst.dancing) return vst.meadowDance ? '🎶 Dancing in the Meadow' : '🎶 Dancing in Farm Square';
  if (vst.fishing) return '🎣 Fishing by the Water';
  if (vst.picnicking) return '🧺 Enjoying a Meadow Picnic';
  if (vst.pettingDog) return '💛 Petting a Farm Pet';
  if (vst.drinkingCider || vst.holdingMug) return '🍎 Sipping Fair Cider';
  if (vst.holdingPie || vst.gotPie) return '🥧 Enjoying Fair Pie';
  if (vst.activity === 'bench' && vst.phase === 'sitting_bench') {
    return vst.reading ? '📖 Reading on the Bench' : '🪑 Relaxing on the Bench';
  }
  if (vst.phase === 'browsing' && !vst.carryingBag) return '🛍️ Browsing Farm Stand';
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
  updateStories(elFarmerSummaryFloat, html);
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
  const { petStates, villagers } = getLivePetsAndVillagersNow();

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
    elDatePillMain.textContent = `${farmWeekday(pillWorldHours).slice(0, 3)}, ${formatDayOfYear(shownDay)} · ${formatHour12(shownHour)}`;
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

function applyAlmanacMomentToScene({ syncUrl = true, animateLighting = true, redraw = true } = {}) {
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
  if (!redraw) return;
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
  // A personal event preview must never change weather or yields for other viewers.
  almanacState.rerollNonce = almanacState.liveNow ? 0 : getSavedYearRollNonce(currentParcel.seed, almanacState.year);
  currentAlmanac = generateFarmAlmanac(currentParcel, {
    year: almanacState.year,
    rerollNonce: almanacState.rerollNonce,
  });
  economyRuntime ??= createFarmEconomyRuntime(currentParcel, almanacState.year, {
    startingFunds: currentFarmBirth?.startingFunds,
    bornAtRealMs: currentFarmBirth?.bornAtRealMs,
    birthTimeLabel: currentFarmBirth ? formatHour12(currentFarmBirth.startHour) : undefined,
  });
  lastRenderedWalletVersion = -1;
  renderAlmanacHeader();
}

function setAlmanacYear(nextYear, { openDrawer = true } = {}) {
  almanacState.liveNow = false;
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
  beginPreview();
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
  leaveFarm();
  liveSource = null;
  moodNonce = 0;
  economyRuntime = null;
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
  for (const map of Object.values(moodMemory)) map.clear();
  journals = new Map();
  visitReady = false;
  if (recap) recap.hidden = true;
  liveFrame = null;
  dancePartyActive = false;
  lastDancePartyAtSec = -9999;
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
    almanacState.playing = false;
    almanacState.dayOfYear = farmNow.dayOfYear;
    almanacState.hour = farmNow.hour;
    almanacState.driven = true;
    almanacState.liveNow = true;
  }
  rebuildCurrentAlmanac();
  resetCamera(true);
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
  if (watchMode && mode !== 'illustrated' && mode !== 'split') setWatchMode(false);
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
  const crewProfile = getCurrentCrewProfile();
  const isFollower = isWorldSyncFollower();
  const { hour, dayOfYear, year } = almanacState;
  const worldHours = isLiveScene() ? liveClockHours : farmHours(almanacState);
  liveFrame = evaluateFarmFrame(currentParcel, timeSec, {
    worldHours, hour, lighting, season, weather, activeEvent, phenology: activePhenology,
    tempC: activePhenology?.tempC, crewProfiles: crewProfile.crew, relationshipGraph,
    purchasedVisits: economyRuntime.villagerVisitsSeen, resolvedNights: economyRuntime.burglarEventsSeen,
    finishedTrips: economyRuntime.lastFarmerCycleSeen, pickedTrips: economyRuntime.lastCarryingCycleSeen,
    isFollower, ignoreStorage: Boolean(liveSource) || isFollower,
    forceSkating, forceFishing, forceIceFishing, forceSquareDance, forceSquareRomance,
    forceCampfire, forceBirthday, forceLoversBouquet, forceLoversPicnic, forceStargaze, forceNightcap,
    forceSmokeCircle, forceBench, forceCoupleBench, forceDrama, forcePetCuddle,
    birthdayFarmerIds: getTodayBirthdayFarmerIds(),
    forceVisitorActivity: forceSquareDance ? 'square_dance' : null,
  });
  liveFrame.voiceCrew = crewProfile.crew;
  const { farmerStates: states, villagers, burglarState, pieBakerPos, ciderStandPos } = liveFrame;
  rememberFarmerStatesForContagion(states);
  economyRuntime.prunePopups(timeSec);
  if (isFollower || almanacState.playing) return;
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
  });
  economyRuntime.touchActive(serverNow());
  settleFarmerWork(currentParcel, economyRuntime, liveFrame, crewProfile.crew, hour, mods, noteFarmDiary);
  recordFarmLife(currentParcel, liveFrame, journals, relationshipGraph, noteFarmDiary);
  recordSharedLeisure(currentParcel, liveFrame, relationshipGraph, `${year}:${dayOfYear}`, formatHour12(hour));
  (currentParcel.farmers || []).forEach((f, idx) => {
    const st = states[idx];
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
        const pets = currentParcel.fauna?.pets || [];
        const cuddlePet = pets.find((p) => p.id === st.pettingPetId);
        const petLabel =
          cuddlePet?.name ||
          (st.pettingKind === 'cat' ? 'the farm cat' : st.pettingKind === 'dog' ? 'the farm dog' : 'a farm pet');
        const petIcon = st.pettingKind === 'cat' ? '🐱' : st.pettingKind === 'dog' ? '🐶' : '🐾';
        noteFarmDiary({
          icon: petIcon,
          farmerId: f.id,
          text: `${f.shortName || f.name} sat down to pet ${petLabel}`,
          kind: 'pet',
          dedupeKey: `pet:${f.id}:${st.petCuddleCycle}`,
        });
      }
    }

    // 1e. Relaxing / reading on the riverside cedar bench restores farmer spirits!
    if (
      st &&
      (st.state === 'bench_relaxing' || st.state === 'bench_reading') &&
      st.benchRelaxCycle > 0
    ) {
      const prevBench = lastBenchRelaxSeen.get(f.id) || 0;
      if (prevBench !== st.benchRelaxCycle) {
        lastBenchRelaxSeen.set(f.id, st.benchRelaxCycle);
        farmerBenchBoostUntil.set(f.id, timeSec + 75);
        const reading = st.state === 'bench_reading' || st.benchActivity === 'reading';
        economyRuntime.popups.push({
          text: reading ? '📖 +12' : '+12',
          bornAt: timeSec,
          worldPos: [st.pos[0], st.pos[1], 3.2],
          bg: 'rgba(232, 252, 238, 0.52)',
          color: '#1b7f3c',
          kind: 'happiness',
        });
        economyRuntime.version += 1;
        noteFarmDiary({
          icon: reading ? '📖' : '🪑',
          farmerId: f.id,
          siteId: 'bench',
          text: reading
            ? `${f.shortName || f.name} settled in with a book on the riverside bench`
            : `${f.shortName || f.name} settled onto the riverside bench`,
          kind: reading ? 'reading' : 'bench',
          dedupeKey: `bench:${f.id}:${st.benchRelaxCycle}`,
        });
      }
    }

    // 1e-milestone. Live Birthday Celebration & Lovers Bouquet / Meadow Picnic happiness boosts!
    if (st && st.state === 'birthday_star') {
      farmerBirthdayBoostUntil.set(f.id, timeSec + 180);
      const bdayKey = `${almanacState.year}:${almanacState.dayOfYear}`;
      if (lastBirthdayDiaryDay.get(f.id) !== bdayKey) {
        lastBirthdayDiaryDay.set(f.id, bdayKey);
        noteFarmDiary({
          icon: '🎂',
          farmerId: f.id,
          text: `${f.shortName || f.name} is the birthday star today`,
          kind: 'birthday',
          dedupeKey: `bday:${f.id}:${bdayKey}`,
        });
      }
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
          noteFarmDiary({
            icon: '🥧',
            text: `${f.shortName || f.name} accepted a warm slice of fair pie`,
            kind: 'pie',
            dedupeKey: `pie:${f.id}:${pieKey}`,
          });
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
          noteFarmDiary({
            icon: '🍎',
            text: `${f.shortName || f.name} sipped cider by the fair booth`,
            kind: 'cider',
            dedupeKey: `cider:${f.id}:${ciderKey}`,
          });
        } else if (farmerCiderBoostUntil.has(f.id) && farmerCiderBoostUntil.get(f.id) > timeSec) {
          st.happyGlow = Math.max(st.happyGlow || 0, 0.7);
          st.gotCider = true;
        }
      } else if (farmerCiderBoostUntil.has(f.id) && farmerCiderBoostUntil.get(f.id) > timeSec) {
        st.happyGlow = Math.max(st.happyGlow || 0, 0.5);
        st.gotCider = true;
      }
    }

    // 1e-swim. A dip in the pond (once per farmer per farm day)
    if (st && st.state === 'swimming' && f?.id) {
      const swimDay = `${almanacState.year}:${almanacState.dayOfYear}`;
      if (lastSwimDiaryDay.get(f.id) !== swimDay) {
        lastSwimDiaryDay.set(f.id, swimDay);
        noteFarmDiary({
          icon: '🏊',
          text: `${f.shortName || f.name} took a swim in the pond`,
          kind: 'swim',
          dedupeKey: `swim:${f.id}:${swimDay}`,
        });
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
  if (!liveSource && isPaydayDay(dayOfYear) && hour >= 12) {
    const farmerPositions = states.map((s) => (s?.pos ? [s.pos[0], s.pos[1]] : standPos));
    const justOpened = performance.now() - farmOpenedPerfMs < 3000;
    const isLivePaydayMoment = almanacState.hour <= 12.75 && !justOpened;
    const paydayRes = economyRuntime.processBiweeklyPayday({
      parcel: currentParcel,
      dayOfYear: almanacState.dayOfYear,
      hour: almanacState.hour,
      timeSec,
      farmerPositions,
      standPos,
      silentPopups: !isLivePaydayMoment,
    });
    if (paydayRes?.status) {
      const cycleKey =
        economyRuntime.paydayState?.cycleKey ||
        `${almanacState.year}:p${Math.max(1, Math.floor(almanacState.dayOfYear / 14))}`;
      noteFarmDiary({
        icon: '🪙',
        text:
          paydayRes.status === 'paid'
            ? `Payday! The crew collected $${Math.round(paydayRes.paid || 0)}`
            : paydayRes.status === 'short'
              ? `Partial payday — $${Math.round(paydayRes.paid || 0)} of $${Math.round(paydayRes.owed || 0)} made it to the crew`
              : `Payday IOU — the stand owed $${Math.round(paydayRes.owed || 0)}`,
        kind: 'payroll',
        dedupeKey: `payday:${cycleKey}`,
      });
    }
  }

  settleVisitors(currentParcel, economyRuntime, liveFrame, hour, mods, noteFarmDiary);

  // Nighttime Masked Burglar Event -> real robbery loss if uncontested or farmer flees, or Hero log if called out!
  if (burglarState) {
    if (burglarState.robberyReady) {
      const loss = economyRuntime.recordBurglarRobbery({
        eventKey: burglarState.eventKey,
        amount: burglarState.robberyAmount,
        timeSec,
        hour: almanacState.hour,
        standPos: burglarState.standPos || currentParcel.farmstand?.position,
      });
      if (loss) noteFarmDiary({
        icon: '🥷',
        text: `A masked bandit took $${loss.stolenCash} and ${loss.stolenItems} items from the stand`,
        kind: 'bandit',
        dedupeKey: `bandit-rob:${burglarState.eventKey}`,
      });
    } else if (burglarState.foiledReady) {
      const heroFarmer =
        burglarState.responderFarmerIdx >= 0 ? currentParcel.farmers?.[burglarState.responderFarmerIdx] : null;
      const foiled = economyRuntime.recordBurglarFoiled({
        eventKey: burglarState.eventKey,
        farmerName: heroFarmer?.shortName || heroFarmer?.name || 'Farmer',
        timeSec,
        hour: almanacState.hour,
        standPos: burglarState.standPos || currentParcel.farmstand?.position,
      });
      if (foiled) noteFarmDiary({
        icon: '🛡️',
        farmerId: heroFarmer?.id,
        target: 'stand',
        text: `${heroFarmer?.shortName || heroFarmer?.name || 'A farmer'} foiled a nighttime bandit`,
        kind: 'bandit',
        dedupeKey: `bandit-foil:${burglarState.eventKey}`,
      });
    }
  }

  // Dance party diary — log when a lively crew gathers (can fire again after a cool-down)
  {
    const farmerDancers = states.filter(
      (s) => s && s.visible && (s.state === 'dancing' || s.state === 'square_romance')
    ).length;
    const villagerDancers = villagers.filter((v) => v && v.dancing).length;
    const totalDancers = farmerDancers + villagerDancers;
    if (totalDancers >= 2) {
      if (!dancePartyActive && timeSec - lastDancePartyAtSec > 160) {
        dancePartyActive = true;
        lastDancePartyAtSec = timeSec;
        const stamp = Math.floor(timeSec / 30);
        const danceText =
          farmerDancers > 0 && villagerDancers > 0
            ? `Dance party! ${farmerDancers} farmers & ${villagerDancers} townsfolk joined in`
            : farmerDancers >= 2
              ? `Dance party! ${farmerDancers} farmers lit up the square`
              : villagerDancers >= 2
                ? `Dance party! ${villagerDancers} townsfolk spun around the square`
                : `A little dance broke out on the farm`;
        noteFarmDiary({
          icon: '🎶',
          text: danceText,
          kind: 'dance',
          dedupeKey: `dance:${almanacState.year}:${almanacState.dayOfYear}:${stamp}`,
        });
      }
    } else {
      dancePartyActive = false;
    }
  }

  if (economyRuntime.version !== lastRenderedWalletVersion) renderAlmanacRolloverAndWallet();
  if (relationshipGraph.version !== lastRenderedRelationships) {
    lastRenderedRelationships = relationshipGraph.version;
    renderFarmGossipFeeds();
  }
  activeWorldSync?.afterFrame();
}

function drawIllustratedFrame() {
  if (!currentParcel || document.hidden || (viewMode !== 'illustrated' && viewMode !== 'split')) return;
  syncWorldSyncActiveFlag();
  activeWorldSync?.beforeFrame();
  if (activeWorldSync) refreshLiveCalendar(serverNow());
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
  const dayInfoNow = currentAlmanac?.days?.[Math.max(0, Math.min(364, (almanacState.dayOfYear || 1) - 1))];
  const tempNow = dayInfoNow ? evaluateTemperatureAtHour(dayInfoNow, almanacState.hour) : null;
  const { lightingFrom, lightingBlend } = getLightingFadeState();
  // Mark hangout chatters before paint so speech bubbles + audio share the same rules.
  annotateFarmerHangoutChat(liveFrame?.farmerStates || []);
  let openingGate = null;
  renderIllustratedView(canvasIllustrated, currentParcel, {
    onGateOpen: pos => { openingGate = pos; },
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
    frame: liveFrame,
    market: liveMarket(),
    quiet: watchMode,
    newYearsRollover: rolloverNow,
    economyPopups: economyRuntime?.popups || null,
    weatherMicro: ensureWeatherMicroForSeed(currentParcel.seed),
    selectedCharacter,
    hoveredCharacter,
    isFollower: isWorldSyncFollower(),
  });

  if (thoughtPuff) {
    const show = !watchMode && !almanacState.open && selectedCharacter?.kind === 'farmer' && currentParcel && economyRuntime && liveFrame;
    const f = show ? currentParcel.farmers[selectedCharacter.idx] : null;
    const st = f ? liveFrame.farmerStates[selectedCharacter.idx] : null;
    const m = f ? liveFrame.voiceCrew?.[selectedCharacter.idx] : null;
    if (st?.visible && m) {
      const vp = createIllustratedViewport(currentParcel.bounds, canvasIllustrated.clientWidth || 1200, canvasIllustrated.clientHeight || 675, camState.zoom, camState.panU, camState.panV);
      const [sx, sy] = vp.project(st.pos);
      const { icon } = farmerIntent(currentParcel, f, m, st, economyRuntime, liveFrame.weekendPlan, currentWorldHours());
      thoughtPuff.textContent = icon;
      thoughtPuff.style.left = `${Math.round(sx)}px`;
      thoughtPuff.style.top = `${Math.round(sy - Math.max(46, vp.scale * 2.5))}px`;
      thoughtPuff.hidden = false;
    } else thoughtPuff.hidden = true;
  }

  // Soft weather bed + zoom-aware event peeps (dance gets a little louder when you lean in).
  const nowAudio = performance.now();
  const audioDt = lastAudioTickMs ? Math.min(0.12, (nowAudio - lastAudioTickMs) / 1000) : 1 / 60;
  lastAudioTickMs = nowAudio;
  const farmerStates = liveFrame?.farmerStates || [];
  const villagerStates = liveFrame?.villagers || [];
  let danceN = 0;
  let barnN = 0;
  let cardsN = 0;
  let cocoaN = 0;
  let campfireN = 0;
  for (const st of farmerStates) {
    if (!st || st.visible === false) continue;
    if (st.dancing || st.state === 'dancing' || st.state === 'square_romance') danceN += 1;
    if (st.state === 'day_barn_check' || st.state === 'night_barn_check') barnN += 1;
    if (st.state === 'day_cards' || st.state === 'moonlit_cards' || st.holdingCards) cardsN += 1;
    if (st.state === 'day_square_cocoa' || st.state === 'square_cocoa' || st.state === 'porch_nightcap') cocoaN += 1;
    if (st.state === 'campfire_smores' || st.state === 'campfire_warm' || st.state === 'campfire_chat' || st.state === 'campfire_romance') {
      campfireN += 1;
    }
  }
  for (const v of villagerStates) {
    if (!v || v.visible === false) continue;
    if (v.dancing) danceN += 1;
    if (v.holdingMug || v.drinkingCider) cocoaN += 0.35;
  }
  const livestock = currentParcel?.fauna?.livestock || [];
  let chickenN = 0;
  let cowN = 0;
  let goatN = 0;
  let sheepN = 0;
  for (const a of livestock) {
    if (a?.assetId === 'hen_barnyard') chickenN += 1;
    else if (a?.assetId === 'cow_dairy') cowN += 1;
    else if (a?.assetId === 'goat_meadow') goatN += 1;
    else if (a?.assetId === 'sheep_meadow') sheepN += 1;
  }
  const duckN = (currentParcel?.fauna?.ducks || currentParcel?.fauna?.waterfowl || []).length;
  tickFarmAudio({
    weather,
    lighting,
    season,
    zoom: camState.zoom,
    dt: audioDt,
    active: viewMode === 'illustrated' || viewMode === 'split',
    dance: danceN,
    barnCheck: barnN,
    cards: cardsN,
    cocoa: cocoaN,
    campfire: campfireN,
    animals: { chicken: chickenN, cow: cowN, goat: goatN, sheep: sheepN, duck: duckN },
    voices: collectFarmerVoices(farmerStates, liveFrame?.voiceCrew),
    near: collectProximityCues(farmerStates, openingGate),
  });
}

function proximityAmount(ear, pos, near = 4, far = 16) {
  if (!ear || !pos) return 0;
  const d = Math.hypot(pos[0] - ear[0], pos[1] - ear[1]);
  if (d <= near) return 1;
  if (d >= far) return 0;
  return 1 - (d - near) / (far - near);
}

function listeningEar(farmerStates) {
  const watchingFarmer =
    camState.followFarmer && camState.followKind === 'farmer' && camState.followIdx >= 0
      ? camState.followIdx
      : selectedCharacter?.kind === 'farmer'
        ? selectedCharacter.idx
        : -1;
  const watched = watchingFarmer >= 0 ? farmerStates[watchingFarmer] : null;
  if (watched?.pos && (camState.followFarmer || camState.zoom > 1.45)) {
    return { ear: [watched.pos[0], watched.pos[1]], watchingFarmer };
  }
  return {
    ear: cameraGroundPoint(currentParcel?.bounds, camState.panU, camState.panV),
    watchingFarmer,
  };
}

function footstepBridge(st, parcel) {
  const bridge = parcel.bridge;
  const material = bridge?.assetId || parcel.style?.bridgeType || 'bridge_stone';
  if (st.isBridge) return material;
  // Smoothed feet can still be on the deck after the route changes segments.
  if (!bridge?.landingWest || !bridge.landingEast) return null;
  const [x, y] = bridge.landingWest;
  const dx = bridge.landingEast[0] - x;
  const dy = bridge.landingEast[1] - y;
  const length = Math.hypot(dx, dy);
  if (!length) return null;
  const px = st.pos[0] - x;
  const py = st.pos[1] - y;
  const along = (px * dx + py * dy) / length;
  const across = Math.abs(px * dy - py * dx) / length;
  return along >= 0 && along <= length && across <= bridge.width / 2 ? material : null;
}

function collectProximityCues(states, openingGate) {
  const { ear, watchingFarmer } = listeningEar(states);
  // A selected farmer still hears the party from their own position at wide zoom.
  const listener = states[watchingFarmer]?.pos;
  const danceDistance = pos => listener
    ? proximityAmount(listener, pos, 3, 18) ** 1.6
    : proximityAmount(ear, pos, 5, 18);
  let skate = 0;
  let dance = 0;
  let pet = null;
  const walkers = [];
  const stepEar = listener || ear;
  const farmers = currentParcel?.farmers || [];
  for (let i = 0; i < states.length; i++) {
    const st = states[i];
    if (!st?.pos || st.visible === false) continue;
    const watched = i === watchingFarmer;
    const here = watched ? 1 : proximityAmount(ear, st.pos, 3.5, 14);
    if (Number.isFinite(st.walkCycle) && (st.strideAmp ?? 0) >= 0.18 &&
        st.state !== 'skating' && st.state !== 'dancing' && st.state !== 'square_romance' &&
        !st.dancing && !st.partyDance) {
      const distance = proximityAmount(stepEar, st.pos, 1, 8);
      const amount = distance ** 2 * (st.opacity ?? 1) * (watched ? 1 : listener ? 0.48 : 0.72);
      if (amount > 0.02) {
        const [dx] = worldToCameraSpace([st.pos[0] - stepEar[0], st.pos[1] - stepEar[1]]);
        walkers.push({
          key: farmers[i]?.id ?? i, phase: st.walkCycle, amount,
          bridge: footstepBridge(st, currentParcel),
          watched,
          x: st.pos[0], y: st.pos[1], pan: dx / 8,
        });
      }
    }
    if (st.state === 'skating') skate = Math.max(skate, watched ? 1 : proximityAmount(ear, st.pos, 4, 16));
    if (st.dancing || st.state === 'dancing' || st.state === 'square_romance' || st.partyDance) {
      const party = st.partyDance || st.squarePartyMode ? 1 : 0.72;
      dance = Math.max(dance, danceDistance(st.pos) * party);
    }
    if (st.state === 'petting_pet' && (st.pettingKind === 'dog_farm' || st.pettingKind === 'dog')) {
      const amount = watched ? 1 : here;
      if (amount > (pet?.amount || 0)) {
        pet = {
          key: `${farmers[i]?.id || i}:${st.petCuddleCycle ?? 'pet'}`,
          speaker: farmers[i]?.id || String(i),
          dog: true,
          amount,
        };
      }
    }
  }
  const villagers = liveFrame?.villagers || [];
  for (const v of villagers) {
    if (!v?.pos || v.visible === false || !v.dancing) continue;
    dance = Math.max(dance, danceDistance(v.pos) * (v.partyDance ? 1 : 0.7));
  }
  const gate = proximityAmount(stepEar, openingGate, 3, 13) ** 2;
  return { skate, dance, farmerListener: Boolean(listener), pet, walkers, gate };
}

function isPorchPairState(st) {
  return st?.state === 'porch_nightcap' || st?.state === 'day_cards' || st?.state === 'moonlit_cards';
}

function isCocoaHangoutState(st) {
  return st?.state === 'day_square_cocoa' || st?.state === 'square_cocoa';
}

function isBenchHangoutState(st) {
  return (
    st?.state === 'bench_relaxing' ||
    st?.state === 'bench_reading' ||
    st?.state === 'bench_date' ||
    st?.state === 'lovers_picnic' ||
    st?.state === 'campfire_chat'
  );
}

/** Mark hangout chat only when 2+ farmers are actually together. */
function annotateFarmerHangoutChat(states) {
  const hangoutKeys = new Set();

  const markGroup = (pred, nearOnly = false) => {
    const idxs = [];
    for (let i = 0; i < states.length; i++) {
      const st = states[i];
      if (!st?.pos || st.visible === false || !pred(st)) continue;
      idxs.push(i);
    }
    if (idxs.length < 2) return;
    if (!nearOnly) {
      for (const i of idxs) hangoutKeys.add(i);
      return;
    }
    for (let a = 0; a < idxs.length; a++) {
      for (let b = a + 1; b < idxs.length; b++) {
        const i = idxs[a];
        const j = idxs[b];
        const A = states[i];
        const B = states[j];
        if (Math.hypot(A.pos[0] - B.pos[0], A.pos[1] - B.pos[1]) < 3.2) {
          hangoutKeys.add(i);
          hangoutKeys.add(j);
        }
      }
    }
  };

  markGroup(isPorchPairState);
  markGroup(isCocoaHangoutState, true);
  markGroup(isBenchHangoutState, true);
  // Partner flags only count when the partner is actually nearby (no solo bench chat).
  for (let i = 0; i < states.length; i++) {
    const st = states[i];
    if (!st?.pos || st.visible === false) continue;
    const partner = st.socialPartnerPos || st.benchPartnerPos;
    if (!partner) continue;
    let hasCompany = false;
    for (let j = 0; j < states.length; j++) {
      if (i === j) continue;
      const other = states[j];
      if (!other?.pos || other.visible === false) continue;
      if (!isBenchHangoutState(other) && !isPorchPairState(other) && !isCocoaHangoutState(other)) continue;
      if (Math.hypot(st.pos[0] - other.pos[0], st.pos[1] - other.pos[1]) < 3.2) {
        hasCompany = true;
        hangoutKeys.add(j);
        break;
      }
    }
    if (hasCompany) hangoutKeys.add(i);
  }

  for (let i = 0; i < states.length; i++) {
    const st = states[i];
    if (!st) continue;
    st.hangoutChat = hangoutKeys.has(i);
  }
  return hangoutKeys;
}

function farmerVoiceProfile(farmer, idx) {
  const s = String(farmer?.id || idx);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  const u = (n) => ((h >>> n) & 255) / 255;
  // Cast by the immutable character asset, not the crew slot or display name.
  const cast = farmer?.assetId?.split('_')[1];
  const lower = ['milo', 'corro', 'rowan'].includes(cast);
  return {
    cast,
    pitch: (lower ? 135 : 195) + u(8) * 38,
    formant: 0.78 + u(16) * 0.5,
    rate: 0.72 + u(24) * 0.6,
    breath: 0.28 + u(4) * 0.45,
    vibrato: 3.5 + u(12) * 4.0,
    nasal: 0.25 + u(20) * 0.5,
  };
}

function collectFarmerVoices(states, crew) {
  const voices = [];
  if (!states.length) return voices;
  const farmers = currentParcel?.farmers || [];
  const width = canvasIllustrated.clientWidth || 1200;
  const height = canvasIllustrated.clientHeight || 675;
  const { zoom, panU, panV } = camState;
  const vp = createIllustratedViewport(currentParcel.bounds, width, height, zoom, panU, panV);
  const { ear } = listeningEar(states);
  const hangoutKeys = annotateFarmerHangoutChat(states);
  const talking = (st, idx) =>
    st?.walkChat ||
    hangoutKeys.has(idx) ||
    st?.hangoutChat ||
    st?.state === 'chatting' ||
    st?.state === 'joking' ||
    st?.state === 'flirting' ||
    st?.state === 'comforting' ||
    st?.state === 'apologizing';
  for (let i = 0; i < states.length; i++) {
    const st = states[i];
    if (!st?.pos || st.visible === false || (st.opacity ?? 1) <= 0.1) continue;
    const farmer = farmers[i];
    const [x, y] = vp.project(st.pos);
    const pan = 2 * x / width - 1;
    const edge = Math.max(Math.abs(pan), Math.abs(2 * y / height - 1));
    const inFrame = Math.max(0, Math.min(1, (1.25 - edge) * 3));
    const close = proximityAmount(ear, st.pos, 2, 22) * Math.min(1, zoom / 2.4);
    const happiness = crew?.[i]?.happiness ?? 55;
    const soft = happiness <= 42 || ['comforting', 'apologizing'].includes(st.state);
    const bright = happiness >= 72 || st.visitorFamiliarity > 0 || ['joking', 'flirting'].includes(st.state);
    voices.push({
      key: farmer?.id || String(i),
      ...farmerVoiceProfile(farmer, i),
      pos: st.pos,
      pan: Math.max(-0.8, Math.min(0.8, pan * 0.75)),
      presence: inFrame * (0.24 + 0.76 * close) * (st.opacity ?? 1),
      greeting: Boolean(st.greetingVisitor || st.waving || st.passingHello),
      passingHello: Boolean(st.passingHello),
      talking: Boolean(talking(st, i)),
      mood: soft ? 'soft' : bright ? 'bright' : 'warm',
      misstep: st.state === 'stepped_in_poop' ? `${currentParcel.seed}:${st.steppedPoopId}` : null,
      hangout: hangoutKeys.has(i),
    });
  }
  return voices;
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
  if (document.hidden) return;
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
      if (!watchMode && (selectedCharacter || hubOpen) && nowMs - lastFocusCardRefreshMs > 700) {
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
    } else {
      // Ambience only while watching a farm — hush gallery / plan / workbench.
      const nowAudio = performance.now();
      const audioDt = lastAudioTickMs ? Math.min(0.12, (nowAudio - lastAudioTickMs) / 1000) : 1 / 60;
      lastAudioTickMs = nowAudio;
      tickFarmAudio({ active: false, dt: audioDt });
      if (viewMode === 'workbench') drawWorkbenchFrame();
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
    ? getFarmNowMoment(currentAlmanac, new Date(serverNow()), currentFarmBirth)
    : getTodayDayAndHour();
  almanacState.liveNow = true;
  endPreview();
  if (farmNow.year !== currentAlmanac?.year || almanacState.rerollNonce) {
    almanacState.year = farmNow.year ?? almanacState.year;
    rebuildCurrentAlmanac();
  }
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
  beginPreview();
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
  beginPreview();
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
  beginPreview();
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
    `🎣 ${angler?.name || 'Farmer'} is heading to the pond. The catch will go on sale at the stand.`
  );
}

function shuffleCrewMoods() {
  beginPreview();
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
  beginPreview();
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
  beginPreview();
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
  showToast(`🧺 ${currentParcel.title} · Watch farmers stock the stand and visitors choose what to buy.`);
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
    beginPreview();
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
  beginPreview();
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
    beginPreview();
    const timeSec = getWorldTimeSec();
    const liveStates = getLiveFarmerStatesNow();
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
  await exportClean4K(currentParcel, { lighting, season, weather, phenology: activePhenology, activeEvent, timeSec, pixelArt, lowPoly3D, frame: liveFrame, market: liveMarket() });
  showToast('Saved 4K Clean Art PNG!');
});

elBtnExportPrint.addEventListener('click', async () => {
  closeExportMenu();
  showToast('Rendering 4K Collector Print (3840 × 2160)…');
  const timeSec = getWorldTimeSec();
  await exportCollectorPrint4K(currentParcel, { lighting, season, weather, phenology: activePhenology, activeEvent, timeSec, pixelArt, lowPoly3D, frame: liveFrame, market: liveMarket() });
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
      almanacState.liveNow = false;
      syncWorldSyncActiveFlag();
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
  elLiveGossipDock.addEventListener('click', (e) => {
    e.stopPropagation();
    openStoryLink(e);
  });
}

document.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable;
  if (watchMode && e.key === 'Escape') {
    setWatchMode(false);
    return;
  }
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
  if (e.key.toLowerCase() === 'w' && !e.repeat) {
    e.preventDefault();
    setWatchMode(!watchMode);
  } else if (e.key === 'f' || e.key === 'F') {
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
    if (!watchMode && e.pointerType !== 'touch') {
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
    if (watchMode) {
      setWatchMode(false);
      return;
    }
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
      return;
    }
    const stand = currentParcel.farmstand?.position;
    if (stand) {
      const rect = canvasIllustrated.getBoundingClientRect();
      const vp = createIllustratedViewport(currentParcel.bounds, rect.width || 1200, rect.height || 675, camState.zoom, camState.panU, camState.panV);
      const [sx, sy] = vp.project([stand[0], stand[1], 1]);
      if (Math.hypot(e.clientX - rect.left - sx, e.clientY - rect.top - sy) <= Math.max(36, vp.scale * 1.4)) {
        setAlmanacTab('wallet');
        if (!almanacState.open) toggleAlmanac(true);
        return;
      }
    }
    if (selectedCharacter) {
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

function openStoryLink(e) {
  const cardTab = e.target.closest('[data-fc-tab]');
  if (cardTab) {
    const card = cardTab.closest('.fc-card');
    const fid = card?.dataset.fcFarmerId;
    const next = cardTab.dataset.fcTab;
    if (card && fid && next) {
      farmerCardTabs.set(fid, next);
      for (const b of card.querySelectorAll('[data-fc-tab]')) {
        const on = b.dataset.fcTab === next;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', String(on));
      }
      for (const p of card.querySelectorAll('[data-fc-pane]')) {
        p.hidden = p.dataset.fcPane !== next;
      }
    }
    return;
  }
  const trigger = e.target.closest('[data-farmer-id], [data-site], [data-counter], [data-show-crew]');
  if (!trigger || !currentParcel) return;
  if (trigger.hasAttribute('data-show-crew')) {
    setAlmanacTab('farmers');
    if (!almanacState.open) toggleAlmanac(true);
    return;
  }
  if (trigger.hasAttribute('data-counter')) {
    focusPlace('stand');
    setAlmanacTab('wallet');
    if (!almanacState.open) toggleAlmanac(true);
    return;
  }
  if (trigger.dataset.farmerId) {
    const idx = currentParcel.farmers.findIndex(f => f.id === trigger.dataset.farmerId);
    if (idx >= 0) {
      if (almanacState.open) toggleAlmanac(false);
      const target = { kind: 'farmer', idx, key: trigger.dataset.farmerId };
      setSelectedCharacter(target);
      startFollowForCharacter(target);
      renderSelectedFarmerCard();
      return;
    }
  }
  if (trigger.dataset.site) focusPlace(trigger.dataset.site);
}
document.addEventListener('click', openStoryLink);

// Expose helper for debugging / inspection
window.__ATLAS__ = {
  getParcel: () => currentParcel,
  getFrame: () => liveFrame,
  setWatchMode,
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
    beginPreview();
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
    beginPreview();
    forceSkating = false;
    forceFishing = false;
    forceIceFishing = false;
    forcePetCuddle = true;
    transitionLightingTo('day', { animate: true });
    drawIllustratedFrame();
    return (currentParcel?.fauna?.pets || []).length;
  },
  previewCoupleBenchDate: () => {
    beginPreview();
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
  exportClean4K: () => exportClean4K(currentParcel, { lighting, season, weather, pixelArt, lowPoly3D, frame: liveFrame, market: liveMarket() }),
  exportCollectorPrint4K: () => exportCollectorPrint4K(currentParcel, { lighting, season, weather, pixelArt, lowPoly3D, frame: liveFrame, market: liveMarket() }),
};

buildWorkbenchCatalog();
preloadAssetSprites(() => {
  loadSeed(currentSeed, { snapToFarmNow: wantsFarmLiveNow });
  if (openInWatch) setWatchMode(true);
  requestAnimationFrame(tick);
});

// Gallery cards are read-only projections. An idle gallery never owns a farm.
setInterval(() => {
  if (viewMode === 'gallery' && !document.hidden) renderGalleryView();
}, 60000);
