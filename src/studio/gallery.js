import { normalizeSeed } from '../core/prng.js';
import {
  evaluateLightingAtHour,
  evaluateTemperatureAtHour,
  evaluateWeatherAtHour,
  formatDayOfYear,
  formatHour12,
  generateFarmAlmanac,
  getFarmNowMoment,
  getOrCreateFarmBirth,
} from '../core/almanac.js?v=34';
import { createFarmEconomyRuntime, getSavedYearRollNonce } from '../core/economy.js?v=21';
import { FARM_RECIPES } from '../catalog/recipes.js';
import { generateParcel, SHOWCASE_SEEDS } from '../generator/parcel.js?v=52';
import { renderIllustratedView } from '../render/illustratedRenderer.js?v=163';

const PINNED_STORAGE_KEY = 'artazen_pinned_seeds_v1';

export const SHOWCASE_GALLERY_SEEDS = Object.keys(SHOWCASE_SEEDS);

const parcelCache = new Map();

function getCachedParcel(seed) {
  const norm = normalizeSeed(seed);
  if (!parcelCache.has(norm)) {
    parcelCache.set(norm, generateParcel(norm));
  }
  return parcelCache.get(norm);
}

export function loadPinnedSeeds() {
  try {
    const raw = localStorage.getItem(PINNED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out = [];
    for (const s of parsed) {
      if (typeof s === 'string' && s.trim()) {
        const norm = normalizeSeed(s);
        if (!out.includes(norm)) out.push(norm);
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function savePinnedSeeds(seeds) {
  try {
    localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(seeds));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function isSeedPinned(seed) {
  const norm = normalizeSeed(seed);
  return loadPinnedSeeds().includes(norm);
}

export function togglePinnedSeed(seed) {
  const norm = normalizeSeed(seed);
  const current = loadPinnedSeeds();
  const idx = current.indexOf(norm);
  let pinned;
  if (idx >= 0) {
    current.splice(idx, 1);
    pinned = false;
  } else {
    current.unshift(norm);
    pinned = true;
  }
  savePinnedSeeds(current);
  return { pinned, seeds: current };
}

function seasonMeta(season) {
  if (season === 'spring') return { label: 'Spring', glyph: '✿' };
  if (season === 'summer') return { label: 'Summer', glyph: '☀' };
  if (season === 'autumn') return { label: 'Autumn', glyph: '❧' };
  return { label: 'Winter', glyph: '❄' };
}

function weatherWordFor(weather, season) {
  if (weather === 'blizzard') return 'Blizzard';
  if (weather === 'snow') return 'Snow';
  if (weather === 'storm') return 'Storm';
  if (weather === 'rain') return 'Rain';
  if (weather === 'blossoms') return season === 'autumn' ? 'Leaves' : 'Petals';
  return 'Clear';
}

function lightingGlyph(lighting) {
  if (lighting === 'moonlit') return '☾';
  if (lighting === 'golden') return '◐';
  return '☀';
}

export function evaluateGalleryCardSnapshot(seed, now = new Date()) {
  const parcel = getCachedParcel(seed);
  const baseAlmanac = generateFarmAlmanac(parcel);
  const birth = getOrCreateFarmBirth(parcel, baseAlmanac, now.getTime());
  const moment = getFarmNowMoment(baseAlmanac, now, birth);
  const year = moment.year || new Date().getUTCFullYear();
  const almanac = generateFarmAlmanac(parcel, {
    year,
    rerollNonce: getSavedYearRollNonce(parcel.seed, year),
  });
  const econ = createFarmEconomyRuntime(parcel, year, {
    startingFunds: birth.startingFunds,
    bornAtRealMs: birth.bornAtRealMs,
    birthTimeLabel: formatHour12(birth.startHour),
  });
  econ.simulateElapsedAway({ parcel, almanac, nowMs: now.getTime(), birth });
  const dayInfo = almanac.days[Math.max(0, Math.min(364, moment.dayOfYear - 1))];
  const { lighting, timeLabel } = evaluateLightingAtHour(dayInfo, moment.hour);
  const weather = evaluateWeatherAtHour(dayInfo, moment.hour);
  const temp = evaluateTemperatureAtHour(dayInfo, moment.hour);
  const recipe = FARM_RECIPES[parcel.primaryFarmId] || FARM_RECIPES.orchard;

  return {
    seed: parcel.seed,
    isShowcase: Boolean(SHOWCASE_SEEDS[parcel.seed]),
    parcel,
    almanac,
    birth,
    moment,
    walletBalance: econ.liveEarned,
    startingFunds: econ.startingFunds,
    hour: moment.hour,
    dayInfo,
    season: dayInfo.season,
    lighting,
    timeLabel,
    weather,
    temp,
    activeEvent: dayInfo.event || null,
    recipeName: recipe.name,
    phenology: {
      blossomActive: dayInfo.blossomActive,
      snowOnRoofs: dayInfo.snowOnRoofs,
      snowCover: dayInfo.snowCover,
      seasonProgress: dayInfo.seasonProgress,
      dayOfYear: dayInfo.dayOfYear,
      tempC: temp.tempC,
      tempF: temp.tempF,
      feelLabel: temp.feelLabel,
    },
  };
}

/**
 * Progressive, zero-jank Home Page Living Farm Gallery controller.
 * Renders all showcase farms + user-pinned farms at their own live real-world
 * date, local time, season, weather, and temperature.
 */
export function createGalleryController(rootEl, callbacks = {}) {
  const { onOpenSeed, onNewFarm, onTogglePin } = callbacks;
  const elGrid = rootEl.querySelector('#gallery-grid');
  const elFilters = rootEl.querySelector('#gallery-filters');
  const elSub = rootEl.querySelector('#gallery-live-sub');
  const elBtnNew = rootEl.querySelector('#btn-gallery-new');

  let activeFilter = 'all';
  let styleState = { lowPoly3D: true, pixelArt: false };
  let activeSeed = '';
  let renderSeq = 0;
  let rafId = 0;
  let lazyObserver = null;
  let lastSnapshots = [];

  if (elBtnNew) {
    elBtnNew.addEventListener('click', () => {
      if (onNewFarm) onNewFarm();
    });
  }

  function cancelQueue() {
    renderSeq++;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (lazyObserver) {
      lazyObserver.disconnect();
      lazyObserver = null;
    }
  }

  function collectSeeds() {
    const pinned = loadPinnedSeeds();
    const customPinned = pinned.filter((s) => !SHOWCASE_SEEDS[s]);
    // Put custom pinned farms right up front so user discoveries shine beside the showcase collection
    return [...customPinned, ...SHOWCASE_GALLERY_SEEDS];
  }

  function renderFilterPills(snapshots, pinnedSet) {
    if (!elFilters) return;
    const counts = {
      all: snapshots.length,
      pinned: snapshots.filter((s) => pinnedSet.has(s.seed)).length,
      spring: snapshots.filter((s) => s.season === 'spring').length,
      summer: snapshots.filter((s) => s.season === 'summer').length,
      autumn: snapshots.filter((s) => s.season === 'autumn').length,
      winter: snapshots.filter((s) => s.season === 'winter').length,
    };

    const items = [
      { id: 'all', label: `All Farms (${counts.all})` },
      ...(counts.pinned > 0 ? [{ id: 'pinned', label: `★ Saved (${counts.pinned})` }] : []),
      { id: 'spring', label: `✿ Spring (${counts.spring})`, season: 'spring' },
      { id: 'summer', label: `☀ Summer (${counts.summer})`, season: 'summer' },
      { id: 'autumn', label: `❧ Autumn (${counts.autumn})`, season: 'autumn' },
      { id: 'winter', label: `❄ Winter (${counts.winter})`, season: 'winter' },
    ];

    if (activeFilter === 'pinned' && counts.pinned === 0) {
      activeFilter = 'all';
    }

    elFilters.innerHTML = '';
    for (const it of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `gal-filter-pill${it.id === activeFilter ? ' is-active' : ''}`;
      if (it.season) btn.dataset.season = it.season;
      btn.textContent = it.label;
      btn.addEventListener('click', () => {
        activeFilter = it.id;
        render({ ...styleState, activeSeed });
      });
      elFilters.appendChild(btn);
    }
  }

  function buildCardElement(snap, pinnedSet) {
    const isPinned = pinnedSet.has(snap.seed);
    const sMeta = seasonMeta(snap.season);
    const wWord = weatherWordFor(snap.weather, snap.season);
    const lGlyph = lightingGlyph(snap.lighting);
    const dateStr = formatDayOfYear(snap.moment.dayOfYear);
    const timeStr = formatHour12(snap.moment.hour);

    const card = document.createElement('article');
    card.className = `gal-card${snap.seed === activeSeed ? ' is-current' : ''}`;
    card.dataset.seed = snap.seed;
    card.dataset.season = snap.season;
    card.dataset.light = snap.lighting;
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute(
      'aria-label',
      `Open ${snap.parcel.title} (${snap.seed}) — ${sMeta.label}, ${snap.temp.tempF}°F, ${dateStr} ${timeStr}`
    );

    const media = document.createElement('div');
    media.className = 'gal-media is-loading';

    const canvas = document.createElement('canvas');
    canvas.className = 'gal-canvas';
    media.appendChild(canvas);

    // Top-left seasonal + temperature badge
    const badgeSeason = document.createElement('span');
    badgeSeason.className = `gal-badge gal-badge-season season-${snap.season}`;
    badgeSeason.textContent = snap.activeEvent
      ? `★ ${snap.activeEvent.shortName} · ${snap.temp.tempF}°F`
      : `${sMeta.glyph} ${sMeta.label} · ${snap.temp.tempF}°F`;
    media.appendChild(badgeSeason);

    // Top-right local time + lighting badge
    const badgeTime = document.createElement('span');
    badgeTime.className = `gal-badge gal-badge-time light-${snap.lighting}`;
    badgeTime.textContent = `${lGlyph} ${dateStr} · ${timeStr}`;
    media.appendChild(badgeTime);

    // Subtle Pin / Save star button
    const btnPin = document.createElement('button');
    btnPin.type = 'button';
    btnPin.className = `gal-pin-btn${isPinned ? ' is-pinned' : ''}`;
    btnPin.title = isPinned ? 'Remove from Saved Farms' : 'Pin to Saved Farms';
    btnPin.setAttribute('aria-label', btnPin.title);
    btnPin.textContent = isPinned ? '★' : '☆';
    btnPin.addEventListener('click', (e) => {
      e.stopPropagation();
      const res = togglePinnedSeed(snap.seed);
      if (onTogglePin) onTogglePin(snap.seed, res.pinned);
      render({ ...styleState, activeSeed });
    });
    media.appendChild(btnPin);

    const body = document.createElement('div');
    body.className = 'gal-body';
    body.innerHTML = `
      <div class="gal-head-row">
        <h3 class="gal-title">${snap.parcel.title}</h3>
        <span class="gal-seed">${snap.seed}</span>
      </div>
      <div class="gal-meta-row">
        <span>${snap.recipeName}</span>
        <span class="gal-dot">·</span>
        <span>${snap.almanac.isRare ? '★ ' : ''}${snap.almanac.climateShort}</span>
        <span class="gal-dot">·</span>
        <span>${snap.almanac.regionTag}</span>
      </div>
      <div class="gal-cond-row">
        <span class="gal-cond-chip">${snap.dayInfo.phaseLabel}</span>
        <span class="gal-cond-chip">${wWord} · ${snap.timeLabel}</span>
        <span class="gal-cond-chip">${snap.temp.tempF}°F · 🪙 $${Math.round(snap.walletBalance || 0).toLocaleString()}</span>
      </div>
    `;

    card.appendChild(media);
    card.appendChild(body);

    const open = () => {
      if (onOpenSeed) onOpenSeed(snap.seed, snap);
    };
    card.addEventListener('click', open);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });

    return { card, media, canvas, snap };
  }

  function render(opts = {}) {
    cancelQueue();
    if (opts.lowPoly3D !== undefined) styleState.lowPoly3D = !!opts.lowPoly3D;
    if (opts.pixelArt !== undefined) styleState.pixelArt = !!opts.pixelArt;
    if (opts.activeSeed !== undefined) activeSeed = opts.activeSeed;

    const now = opts.now || new Date();
    const seeds = collectSeeds();
    const pinnedSet = new Set(loadPinnedSeeds());
    const snapshots = seeds.map((s) => evaluateGalleryCardSnapshot(s, now));
    lastSnapshots = snapshots;

    if (elSub) {
      const distinctSeasons = new Set(snapshots.map((s) => s.season)).size;
      const distinctLights = new Set(snapshots.map((s) => s.lighting)).size;
      const styleLabel = styleState.pixelArt ? 'Low-Poly Pixel' : 'Low-Poly 3D';
      elSub.textContent = `${snapshots.length} living parcels · ${distinctSeasons} seasons & ${distinctLights} skies active right now · ${styleLabel}`;
    }

    renderFilterPills(snapshots, pinnedSet);

    const visible = snapshots.filter((s) => {
      if (activeFilter === 'all') return true;
      if (activeFilter === 'pinned') return pinnedSet.has(s.seed);
      return s.season === activeFilter;
    });

    if (!elGrid) return;
    elGrid.innerHTML = '';

    if (visible.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'gal-empty';
      empty.innerHTML = `
        <p>No parcels are currently experiencing <strong>${activeFilter}</strong> at this exact moment.</p>
        <button type="button" class="btn btn-primary" id="gal-empty-reset">Show All Living Farms</button>
      `;
      elGrid.appendChild(empty);
      const resetBtn = empty.querySelector('#gal-empty-reset');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          activeFilter = 'all';
          render({ ...styleState, activeSeed });
        });
      }
      return;
    }

    const itemsByCard = new WeakMap();
    const pendingQueue = [];
    const queuedSet = new WeakSet();
    const allBuilt = [];
    for (let i = 0; i < visible.length; i++) {
      const snap = visible[i];
      const built = buildCardElement(snap, pinnedSet);
      built.phaseIdx = i + 1;
      built.rendered = false;
      elGrid.appendChild(built.card);
      itemsByCard.set(built.card, built);
      allBuilt.push(built);
    }

    const mySeq = renderSeq;
    const isNarrow = typeof window !== 'undefined' && window.innerWidth <= 720;
    const dpr = Math.min(window.devicePixelRatio || 1, isNarrow ? 1.25 : 1.5);
    const thumbW = isNarrow ? 440 : 520;
    const thumbH = isNarrow ? 275 : 325;

    function schedulePump() {
      if (mySeq !== renderSeq || rafId || pendingQueue.length === 0) return;
      rafId = requestAnimationFrame(pump);
    }

    function enqueueItem(item) {
      if (!item || item.rendered || queuedSet.has(item)) return;
      queuedSet.add(item);
      pendingQueue.push(item);
      schedulePump();
    }

    function pump() {
      rafId = 0;
      if (mySeq !== renderSeq) return;
      const item = pendingQueue.shift();
      if (!item) return;
      if (!item.rendered) {
        const { canvas, media, snap, phaseIdx } = item;
        // Pick a pleasant deterministic snapshot animation phase per seed
        const timeSec = 4.2 + (phaseIdx % 7) * 2.1;
        try {
          renderIllustratedView(canvas, snap.parcel, {
            lighting: snap.lighting,
            season: snap.season,
            weather: snap.weather,
            phenology: snap.phenology,
            activeEvent: snap.activeEvent,
            hour: snap.hour,
            timeSec,
            zoom: 1,
            panU: 0,
            panV: 0,
            pixelArt: styleState.pixelArt,
            lowPoly3D: styleState.lowPoly3D,
            width: thumbW,
            height: thumbH,
            dpr,
          });
        } catch (err) {
          console.error(`Gallery render error for ${snap.seed}:`, err);
        }
        item.rendered = true;
        media.classList.remove('is-loading');
      }
      if (pendingQueue.length > 0) {
        schedulePump();
      }
    }

    // Lazy viewport-prioritized rendering via IntersectionObserver (keeps scrolling locked at 60fps!)
    if (typeof IntersectionObserver !== 'undefined') {
      lazyObserver = new IntersectionObserver(
        (entries) => {
          if (mySeq !== renderSeq) return;
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const item = itemsByCard.get(entry.target);
            if (item && !item.rendered) {
              enqueueItem(item);
            }
            if (lazyObserver) lazyObserver.unobserve(entry.target);
          }
        },
        { rootMargin: '240px 0px', threshold: 0.01 }
      );
      for (const built of allBuilt) {
        lazyObserver.observe(built.card);
      }
    } else {
      for (const built of allBuilt) enqueueItem(built);
    }
  }

  return {
    render,
    cancelQueue,
    getSnapshots: () => lastSnapshots,
  };
}
