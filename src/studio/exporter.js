import { renderIllustratedView } from '../render/illustratedRenderer.js';
import { renderOverheadPlan } from '../render/planRenderer.js';
import { renderAssetWorkbench } from './workbench.js';
import { extractParcelTraits } from './traits.js';

function triggerDownload(canvas, filename) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve(false);
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      resolve(true);
    }, 'image/png');
  });
}

function slug(str) {
  return String(str || 'farm')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Exports a crisp, borderless 4K UHD (3840 × 2160) PNG of the illustrated parcel.
 * Uses 1920 × 1080 logical viewport × 2x DPR so every vector stroke, crop, and
 * texture scales cleanly to native 4K with identical framing.
 */
export async function exportClean4K(
  parcel,
  { lighting = 'day', season = 'summer', weather = 'clear', phenology = null, activeEvent = null, timeSec = 0, pixelArt = false, lowPoly3D = true, frame, market } = {}
) {
  const off = document.createElement('canvas');
  renderIllustratedView(off, parcel, {
    frame, market, quiet: true,
    lighting,
    season,
    weather,
    phenology,
    activeEvent,
    timeSec,
    pixelArt,
    lowPoly3D,
    width: 1920,
    height: 1080,
    dpr: 2,
  });
  const suffix = `${lowPoly3D ? '-lowpoly' : ''}${pixelArt ? '-pixel' : ''}`;
  const eventTag = activeEvent ? `-${activeEvent.id}` : weather !== 'clear' ? `-${weather}` : '';
  const filename = `artazen-${slug(parcel.seed)}-${slug(parcel.title)}-${season}${eventTag}-${lighting}${suffix}-4k.png`;
  return triggerDownload(off, filename);
}

/**
 * Exports a framed 4K UHD (3840 × 2160) gallery Collector Print PNG with warm
 * museum mat border, archival hairline, and stamped Atlas Traits metadata bar.
 */
export async function exportCollectorPrint4K(
  parcel,
  { lighting = 'day', season = 'summer', weather = 'clear', phenology = null, activeEvent = null, timeSec = 0, pixelArt = false, lowPoly3D = true, frame, market } = {}
) {
  const W = 3840;
  const H = 2160;
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d');

  // Museum warm parchment mat
  ctx.fillStyle = '#f6f3e8';
  ctx.fillRect(0, 0, W, H);

  // Subtle outer hairline border
  ctx.strokeStyle = '#c8d6c0';
  ctx.lineWidth = 4;
  ctx.strokeRect(44, 44, W - 88, H - 88);

  // Render art plate at 2x crispness into the matted frame
  const padX = 112;
  const padTop = 96;
  const footerH = 264;
  const artW = W - padX * 2; // 3616
  const artH = H - padTop - footerH; // 1800

  const plate = document.createElement('canvas');
  renderIllustratedView(plate, parcel, {
    frame, market, quiet: true,
    lighting,
    season,
    weather,
    phenology,
    activeEvent,
    timeSec,
    pixelArt,
    lowPoly3D,
    width: Math.round(artW / 2),
    height: Math.round(artH / 2),
    dpr: 2,
  });

  // Soft gallery shadow under art plate
  ctx.save();
  ctx.shadowColor = 'rgba(24, 52, 34, 0.16)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 10;
  ctx.drawImage(plate, padX, padTop, artW, artH);
  ctx.restore();

  // Crisp botanical ink rule around the art plate
  ctx.strokeStyle = '#264a34';
  ctx.lineWidth = 3;
  ctx.strokeRect(padX, padTop, artW, artH);

  // Collector plaque typography strip below plate
  const traits = extractParcelTraits(parcel, lighting, season, weather, activeEvent);
  const baseY = padTop + artH + 86;

  // Left: Atlas badge + Parcel Title + Seed
  ctx.fillStyle = '#2d6e3f';
  ctx.beginPath();
  ctx.roundRect(padX, baseY - 46, 154, 48, 10);
  ctx.fill();

  ctx.fillStyle = '#f6fbf2';
  ctx.font = '700 22px ui-sans-serif, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ATLAS', padX + 77, baseY - 14);

  ctx.fillStyle = '#193624';
  ctx.font = '700 58px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'left';
  ctx.fillText(traits.title, padX + 182, baseY - 4);

  ctx.fillStyle = '#4c6b56';
  ctx.font = '600 26px ui-sans-serif, -apple-system, sans-serif';
  ctx.fillText(
    `SEED ${traits.seed}  ·  ${traits.dimensions}  ·  ${traits.atmosphere.toUpperCase()}  ·  ARTAZEN FARM ATLAS v${traits.version}`,
    padX,
    baseY + 58
  );

  // Right: 4 neat archival trait columns
  const cols = [
    { k: 'PRIMARY FARM', v: `${traits.primaryFarm} · ${traits.primaryYield}` },
    { k: 'WATERSHED', v: `${traits.archetype} · ${traits.bridge}` },
    {
      k: 'COMPANION',
      v: traits.apiary && traits.apiary !== 'no apiary' ? `Honey Apiary · ${traits.apiary}` : 'No apiary',
    },
    { k: 'WOODLAND', v: traits.woodland },
  ];
  const colW = 460;
  const startX = W - padX - colW * cols.length;
  cols.forEach((col, i) => {
    const cx = startX + i * colW;
    ctx.strokeStyle = '#d4dfcd';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 24, baseY - 46);
    ctx.lineTo(cx - 24, baseY + 62);
    ctx.stroke();

    ctx.fillStyle = '#5c7a66';
    ctx.font = '700 20px ui-sans-serif, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(col.k, cx, baseY - 18);

    ctx.fillStyle = '#1b3826';
    ctx.font = '600 25px ui-sans-serif, -apple-system, sans-serif';
    ctx.fillText(col.v, cx, baseY + 26);
  });

  const suffix = `${lowPoly3D ? '-lowpoly' : ''}${pixelArt ? '-pixel' : ''}`;
  const filename = `artazen-${slug(parcel.seed)}-${slug(parcel.title)}-${lighting}${suffix}-print-4k.png`;
  return triggerDownload(out, filename);
}

/**
 * Exports a crisp 2400 × 1600 Architectural Overhead Plan blueprint PNG.
 */
export async function exportOverheadBlueprint(parcel) {
  const off = document.createElement('canvas');
  renderOverheadPlan(off, parcel, {
    width: 1200,
    height: 800,
    dpr: 2,
  });
  const filename = `artazen-${slug(parcel.seed)}-overhead-plan.png`;
  return triggerDownload(off, filename);
}

/**
 * Exports a crisp 2048 × 1536 Workbench close-up specimen PNG.
 */
export async function exportWorkbenchSpecimen(workbenchOptions) {
  const off = document.createElement('canvas');
  renderAssetWorkbench(off, {
    ...workbenchOptions,
    width: 1024,
    height: 768,
    dpr: 2,
  });
  const suffix = `${workbenchOptions.lowPoly3D ? '-lowpoly' : ''}${workbenchOptions.pixelArt ? '-pixel' : ''}`;
  const filename = `artazen-asset-${slug(workbenchOptions.assetId)}-${workbenchOptions.lighting || 'day'}${suffix}.png`;
  return triggerDownload(off, filename);
}
