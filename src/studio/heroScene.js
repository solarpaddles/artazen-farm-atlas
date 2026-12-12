import { farmHours } from '../core/farmHours.js';
import { getSeasonalPalette } from '../render/palette.js';
import { renderIllustratedView } from '../render/illustratedRenderer.js';
import { evaluateFarmFrame } from '../simulation/farmFrame.js';

const HERO_SEED_KEY = 'artazen_hero_seed_v1';

export function pickHeroSeed(snapshots) {
  const pool = (snapshots || []).filter((s) => s?.isShowcase && s.seed).map((s) => s.seed);
  const fallback = snapshots?.[0]?.seed || 'WILLOW-07';
  if (!pool.length) return fallback;
  try {
    const saved = sessionStorage.getItem(HERO_SEED_KEY);
    if (saved && pool.includes(saved)) return saved;
  } catch {
    // ignore
  }
  const seed = pool[Math.floor(Math.random() * pool.length)];
  try {
    sessionStorage.setItem(HERO_SEED_KEY, seed);
  } catch {
    // ignore
  }
  return seed;
}

/**
 * Live farm title card. One random parcel plays in the hero, full-bleed,
 * with farmers actually walking. Title sits on top; the world never pans off-canvas.
 */
export function createHeroDirector(elHero, callbacks = {}) {
  const { onOpen } = callbacks;
  const elCanvas = elHero?.querySelector('#gal-hero-canvas');
  const elTitle = elHero?.querySelector('#gal-hero-title');

  let running = false;
  let rafId = 0;
  let lastDraw = 0;
  let originMs = 0;
  let snap = null;
  let styleState = { lowPoly3D: true, pixelArt: false };

  function draw(now) {
    if (!running || !elHero || !elCanvas || !snap?.parcel) return;
    if (document.hidden) return;
    if (now - lastDraw < 32) return;
    lastDraw = now;
    const cssW = Math.max(320, Math.round(elHero.clientWidth || 960));
    const cssH = Math.max(240, Math.round(elHero.clientHeight || 600));
    if (cssW < 8 || cssH < 8) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.2);
    const timeSec = (now - originMs) / 1000;
    const worldHours = farmHours(snap.moment);
    const frame = evaluateFarmFrame(snap.parcel, timeSec, {
      worldHours,
      hour: snap.hour,
      lighting: snap.lighting,
      season: snap.season,
      weather: snap.weather,
      phenology: snap.phenology,
      activeEvent: snap.activeEvent,
      tempC: snap.temp?.tempC,
    });
    renderIllustratedView(elCanvas, snap.parcel, {
      quiet: true,
      frame,
      market: snap.market,
      worldHours,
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
      width: cssW,
      height: cssH,
      dpr,
    });
  }

  function loop(now) {
    if (!running) return;
    rafId = requestAnimationFrame(loop);
    draw(now);
  }

  function start(nextSnap, nextStyle = styleState) {
    if (!elHero || !elCanvas || !nextSnap?.parcel) return;
    styleState = nextStyle;
    const sameFarm = running && snap?.seed === nextSnap.seed;
    snap = nextSnap;
    const pal = getSeasonalPalette(snap.lighting, snap.season, snap.phenology);
    elHero.style.background = pal.meadowDeep || '#509656';
    elHero.setAttribute('role', 'button');
    elHero.setAttribute(
      'aria-label',
      `Watch ${snap.parcel.title} live, then browse farms`
    );
    if (sameFarm) return;
    stop();
    originMs = performance.now();
    lastDraw = 0;
    running = true;
    rafId = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  if (elHero) {
    elHero.addEventListener('click', () => {
      if (onOpen && snap) onOpen(snap.seed, snap);
    });
    elHero.addEventListener('keydown', (e) => {
      if (!onOpen || !snap) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onOpen(snap.seed, snap);
      }
    });
    elHero.tabIndex = 0;
  }

  if (elTitle) {
    elHero?.addEventListener('mousemove', (e) => {
      const r = elHero.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const mx = (e.clientX - r.left) / r.width - 0.5;
      const my = (e.clientY - r.top) / r.height - 0.5;
      elTitle.style.transform = `translate(calc(-50% + ${mx * -10}px), calc(-50% + ${my * -6}px))`;
    });
    elHero?.addEventListener('mouseleave', () => {
      elTitle.style.transform = 'translate(-50%, -50%)';
    });
  }

  return { start, stop };
}
