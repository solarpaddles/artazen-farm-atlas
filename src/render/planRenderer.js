import { createPlanViewport } from '../core/camera.js';
import { objectFootprint, resolveConnection2D } from '../catalog/assets.js?v=33';

/**
 * Architectural 2D Overhead Plan renderer.
 * Draws purely from the world-space parcel record so layout, boundaries,
 * creek banks, paths, rotated footprints, and connection points can be inspected directly.
 */
export function renderOverheadPlan(canvas, parcel, options = {}) {
  const ctx = canvas.getContext('2d');
  const dpr = options.dpr ?? (window.devicePixelRatio || 1);
  const cssW = options.width ?? (canvas.clientWidth || 720);
  const cssH = options.height ?? (canvas.clientHeight || 480);
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const vp = createPlanViewport(parcel.bounds, cssW, cssH, 32);
  const { bounds, creek, paths, bridge, farmAreas, objects } = parcel;

  // Warm parchment-blueprint backdrop
  ctx.fillStyle = '#f6f3e8';
  ctx.fillRect(0, 0, cssW, cssH);

  // Subtle 4m world grid
  ctx.strokeStyle = 'rgba(56, 84, 68, 0.11)';
  ctx.lineWidth = 1;
  for (let x = bounds.minX; x <= bounds.maxX; x += 4) {
    const [sx, sy0] = vp.project([x, bounds.minY]);
    const [, sy1] = vp.project([x, bounds.maxY]);
    ctx.beginPath();
    ctx.moveTo(sx, sy0);
    ctx.lineTo(sx, sy1);
    ctx.stroke();
  }
  for (let y = bounds.minY; y <= bounds.maxY; y += 4) {
    const [sx0, sy] = vp.project([bounds.minX, y]);
    const [sx1] = vp.project([bounds.maxX, y]);
    ctx.beginPath();
    ctx.moveTo(sx0, sy);
    ctx.lineTo(sx1, sy);
    ctx.stroke();
  }

  // Clip interior features to parcel boundary
  const [bx0, by0] = vp.project([bounds.minX, bounds.minY]);
  const [bx1, by1] = vp.project([bounds.maxX, bounds.maxY]);

  ctx.save();
  ctx.beginPath();
  ctx.rect(bx0, by0, bx1 - bx0, by1 - by0);
  ctx.clip();

  // Base land fill
  ctx.fillStyle = '#e7f2dc';
  ctx.fillRect(bx0, by0, bx1 - bx0, by1 - by0);

  // Creek polygon from exact world bank curves
  const riverPoly = [...creek.leftBank, ...creek.rightBank.slice().reverse()];
  ctx.beginPath();
  riverPoly.forEach((pt, i) => {
    const [sx, sy] = vp.project(pt);
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  });
  ctx.closePath();
  ctx.fillStyle = '#8ad2dc';
  ctx.fill();
  ctx.strokeStyle = '#2d7a8a';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Creek centerline dashed
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(28, 92, 110, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  creek.centerline.forEach((row, i) => {
    const [sx, sy] = vp.project([row.x, row.y]);
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  });
  ctx.stroke();
  ctx.restore();

  // Standalone meadow pond polygon on blueprint
  if (parcel.pond && parcel.pond.kind === 'meadow-pond' && parcel.pond.outline?.length >= 3) {
    ctx.beginPath();
    parcel.pond.outline.forEach((pt, i) => {
      const [sx, sy] = vp.project(pt);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
    ctx.fillStyle = '#92d8e4';
    ctx.fill();
    ctx.strokeStyle = '#2d7a8a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Farm areas (orchard + honey)
  for (const area of farmAreas) {
    ctx.beginPath();
    area.outline.forEach((pt, i) => {
      const [sx, sy] = vp.project(pt);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
    ctx.fillStyle =
      area.farmId === 'orchard'
        ? 'rgba(130, 198, 94, 0.34)'
        : area.farmId === 'vegetable'
        ? 'rgba(181, 134, 88, 0.25)'
        : area.farmId === 'flower'
        ? 'rgba(216, 134, 178, 0.24)'
        : area.farmId === 'vineyard'
        ? 'rgba(146, 98, 198, 0.22)'
        : area.farmId === 'mushroom'
        ? 'rgba(84, 172, 146, 0.25)'
        : area.farmId === 'dairy'
        ? 'rgba(128, 206, 136, 0.30)'
        : area.farmId === 'pumpkin'
        ? 'rgba(228, 134, 62, 0.24)'
        : 'rgba(235, 193, 84, 0.28)';
    ctx.fill();
    ctx.strokeStyle =
      area.farmId === 'orchard'
        ? '#3a7a38'
        : area.farmId === 'vegetable'
        ? '#8c5a2b'
        : area.farmId === 'flower'
        ? '#9e4778'
        : area.farmId === 'vineyard'
        ? '#6a3d9a'
        : area.farmId === 'mushroom'
        ? '#2d7a64'
        : area.farmId === 'dairy'
        ? '#2e7d47'
        : area.farmId === 'pumpkin'
        ? '#b85a1c'
        : '#a87c24';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Label cleanly above the top-most edge of the (possibly rotated) zone, clamped inside parcel
    const topY = Math.min(...area.outline.map((pt) => pt[1]));
    const [rawLx, ly] = vp.project([area.center[0], topY - 0.55]);
    ctx.font = '700 9.5px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    const text = area.label.toUpperCase();
    const tw = ctx.measureText(text).width + 8;
    const lx = Math.max(bx0 + tw * 0.5 + 4, Math.min(bx1 - tw * 0.5 - 4, rawLx));
    ctx.fillStyle = 'rgba(246, 243, 232, 0.9)';
    ctx.fillRect(lx - tw * 0.5, ly - 10, tw, 13);
    ctx.fillStyle = '#254432';
    ctx.fillText(text, lx, ly);
  }

  // Paths
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const path of paths) {
    ctx.beginPath();
    path.samples.forEach((pt, i) => {
      const [sx, sy] = vp.project(pt);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.strokeStyle = '#d9c088';
    ctx.lineWidth = Math.max(4, path.width * vp.scale);
    ctx.stroke();
    ctx.strokeStyle = '#9a7e49';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Placed objects (trees, rocks, walls, hives, cottage, gate, bridge)
  for (const obj of objects) {
    if (obj.assetId === 'wildflowers' || obj.assetId === 'reeds_cluster') continue;
    if (
      obj.assetId === 'tree_oak' ||
      obj.assetId === 'tree_apple' ||
      obj.assetId === 'tree_willow' ||
      obj.assetId === 'tree_pine'
    ) {
      const [sx, sy] = vp.project(obj.position);
      const rad =
        (obj.assetId === 'tree_apple' ? 1.15 : obj.assetId === 'tree_pine' ? 1.38 : 1.75) *
        (obj.scale ?? 1) *
        vp.scale;
      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.fillStyle =
        obj.assetId === 'tree_apple'
          ? 'rgba(79, 168, 67, 0.55)'
          : obj.assetId === 'tree_willow'
          ? 'rgba(92, 178, 114, 0.55)'
          : obj.assetId === 'tree_pine'
          ? 'rgba(26, 98, 72, 0.44)'
          : 'rgba(42, 110, 62, 0.34)';
      ctx.fill();
      ctx.strokeStyle = '#1f4f2f';
      ctx.lineWidth = 1;
      ctx.stroke();
      continue;
    }

    if (obj.assetId === 'bridge_stone' || obj.assetId === 'bridge_timber') {
      const [wX, wY] = vp.project(bridge.landingWest);
      const [eX, eY] = vp.project(bridge.landingEast);
      ctx.strokeStyle = obj.assetId === 'bridge_timber' ? '#6e4526' : '#5c665f';
      ctx.lineWidth = Math.max(8, bridge.width * vp.scale);
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(wX, wY);
      ctx.lineTo(eX, eY);
      ctx.stroke();
      ctx.strokeStyle = obj.assetId === 'bridge_timber' ? '#d4a36a' : '#d7dcd2';
      ctx.lineWidth = Math.max(5, (bridge.width - 0.6) * vp.scale);
      ctx.stroke();
      continue;
    }

    const poly = objectFootprint(obj);
    ctx.beginPath();
    poly.forEach((pt, i) => {
      const [sx, sy] = vp.project(pt);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.closePath();

    if (obj.assetId === 'cottage_timber') {
      ctx.fillStyle =
        obj.roofStyle === 'terracotta'
          ? '#c45b39'
          : obj.roofStyle === 'moss'
          ? '#438559'
          : '#3d6ea3';
      ctx.strokeStyle = '#172e47';
      ctx.lineWidth = 1.8;
    } else if (obj.assetId === 'watermill_stone') {
      ctx.fillStyle = '#6c7c7d';
      ctx.strokeStyle = '#1f3338';
      ctx.lineWidth = 1.8;
    } else if (obj.assetId === 'greenhouse_glass' || obj.assetId === 'greenhouse_large') {
      ctx.fillStyle = '#bfe9ef';
      ctx.strokeStyle = '#2d7a8a';
      ctx.lineWidth = 1.6;
    } else if (obj.assetId === 'barn_timber') {
      ctx.fillStyle = obj.barnStyle === 'sage' ? '#4c8e68' : obj.barnStyle === 'cedar' ? '#b07440' : '#c44536';
      ctx.strokeStyle = '#421916';
      ctx.lineWidth = 1.8;
    } else if (obj.assetId === 'trellis_vine') {
      ctx.fillStyle = '#7345a6';
      ctx.strokeStyle = '#2f1a4a';
      ctx.lineWidth = 1.1;
    } else if (obj.assetId === 'bed_mushroom') {
      ctx.fillStyle = '#489e84';
      ctx.strokeStyle = '#1f4f42';
      ctx.lineWidth = 1.1;
    } else if (obj.assetId === 'patch_pumpkin') {
      ctx.fillStyle = '#d9782e';
      ctx.strokeStyle = '#6b3510';
      ctx.lineWidth = 1.1;
    } else if (obj.assetId === 'trough_water') {
      ctx.fillStyle = '#5bb8d4';
      ctx.strokeStyle = '#23596e';
      ctx.lineWidth = 1.2;
    } else if (obj.assetId === 'hay_bale') {
      ctx.fillStyle = '#e0be58';
      ctx.strokeStyle = '#73571a';
      ctx.lineWidth = 1.2;
    } else if (
      obj.assetId === 'well_stone' ||
      obj.assetId === 'cart_wooden' ||
      obj.assetId === 'dock_creek' ||
      obj.assetId === 'farmstand_timber'
    ) {
      ctx.fillStyle = obj.assetId === 'farmstand_timber' ? '#d96352' : '#c99359';
      ctx.strokeStyle = '#472d18';
      ctx.lineWidth = 1.3;
    } else if (obj.assetId === 'gate_orchard' || obj.assetId === 'gate_timber') {
      ctx.fillStyle = '#4075b0';
      ctx.strokeStyle = '#162c47';
      ctx.lineWidth = 1.6;
    } else if (obj.assetId === 'wall_stone') {
      ctx.fillStyle = '#8b958b';
      ctx.strokeStyle = '#3c4943';
      ctx.lineWidth = 1;
    } else if (obj.assetId === 'fence_timber') {
      ctx.fillStyle = '#b57e4a';
      ctx.strokeStyle = '#52341c';
      ctx.lineWidth = 1;
    } else if (obj.assetId === 'bed_vegetable') {
      ctx.fillStyle = '#855a3b';
      ctx.strokeStyle = '#422a19';
      ctx.lineWidth = 1.1;
    } else if (obj.assetId === 'bed_flowers') {
      ctx.fillStyle = ['#e8ba42', '#9c73cf', '#e8687a', '#d7e3ee'][obj.variant % 4];
      ctx.strokeStyle = '#4a324d';
      ctx.lineWidth = 1.1;
    } else if (obj.assetId === 'hive_cedar') {
      ctx.fillStyle = '#e5be60';
      ctx.strokeStyle = '#5e4017';
      ctx.lineWidth = 1.2;
    } else if (obj.assetId === 'crate_apples') {
      ctx.fillStyle = '#d45a3d';
      ctx.strokeStyle = '#4f2419';
      ctx.lineWidth = 1;
    } else if (obj.assetId === 'barrel_wine') {
      ctx.fillStyle = '#8b4e34';
      ctx.strokeStyle = '#3b1c26';
      ctx.lineWidth = 1.2;
    } else {
      ctx.fillStyle = 'rgba(116, 130, 121, 0.5)';
      ctx.strokeStyle = '#3a4a44';
      ctx.lineWidth = 0.8;
    }
    ctx.fill();
    ctx.stroke();
  }

  // Named connection pins (doorway, orchard gate, bridge landings, apiary access)
  const drawPin = (worldPt, color, label, align = 'right', dy = 3) => {
    const [sx, sy] = vp.project(worldPt);
    ctx.fillStyle = color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (label) {
      ctx.font = '600 9.5px ui-sans-serif, system-ui, sans-serif';
      const tw = ctx.measureText(label).width + 6;
      const effectiveAlign =
        align === 'right' && sx + 7 + tw > bx1 - 3
          ? 'left'
          : align === 'left' && sx - 7 - tw < bx0 + 3
          ? 'right'
          : align;
      const lx = effectiveAlign === 'left' ? sx - 7 : sx + 7;
      ctx.fillStyle = 'rgba(246, 243, 232, 0.9)';
      ctx.fillRect(effectiveAlign === 'left' ? lx - tw + 3 : lx - 3, sy + dy - 9, tw, 12);
      ctx.fillStyle = '#1c3326';
      ctx.textAlign = effectiveAlign === 'left' ? 'right' : 'left';
      ctx.fillText(label, lx, sy + dy);
    }
  };

  const cottage = objects.find((o) => o.assetId === 'cottage_timber');
  if (cottage) {
    const door = resolveConnection2D(cottage, 'doorway');
    const [cx, cy] = vp.project(cottage.position);
    const [dx, dy] = vp.project(door);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(dx, dy);
    ctx.stroke();
    drawPin(door, '#e04f3d', 'Doorway', 'right', 3);
  }

  const gate = objects.find((o) => o.assetId === 'gate_orchard' || o.assetId === 'gate_timber');
  if (gate) drawPin(gate.position, '#2f6db8', 'Gate', 'right', 3);

  if (bridge) {
    const isEW = creek.orientation === 'ew';
    drawPin(bridge.landingWest, '#208a7e', isEW ? 'North landing' : 'West landing', 'left', 3);
    drawPin(bridge.landingEast, '#208a7e', isEW ? 'South landing' : 'East landing', 'right', -8);
  }

  const apiary = farmAreas.find((f) => f.farmId === 'honey');
  if (apiary) drawPin(apiary.accessPoint, '#c98d1a', 'Apiary', 'right', 11);

  ctx.restore();

  // Crisp parcel boundary frame + scale bar
  ctx.strokeStyle = '#254432';
  ctx.lineWidth = 2;
  ctx.strokeRect(bx0, by0, bx1 - bx0, by1 - by0);

  ctx.fillStyle = '#254432';
  ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    `OVERHEAD PLAN · ${bounds.width}m × ${bounds.depth}m · ${parcel.archetype.toUpperCase()}`,
    bx0,
    by0 - 10
  );

  // 10m scale bar bottom-right
  const barPx = 10 * vp.scale;
  const barX = bx1 - barPx;
  const barY = by1 + 14;
  ctx.strokeStyle = '#254432';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(barX, barY - 3);
  ctx.lineTo(barX, barY);
  ctx.lineTo(barX + barPx, barY);
  ctx.lineTo(barX + barPx, barY - 3);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('10 m', barX + barPx * 0.5, barY + 12);
}
