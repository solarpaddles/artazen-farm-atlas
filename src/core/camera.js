/**
 * Locked orthographic isometric camera (40° down, 30° turn on ground)
 * plus responsive viewport framing so resizing never breaks footprint alignment.
 */

export const CAMERA_PITCH_DEG = 40;
export const CAMERA_TURN_DEG = 30;

export const CAMERA_PITCH = (CAMERA_PITCH_DEG * Math.PI) / 180;
export const CAMERA_TURN = (CAMERA_TURN_DEG * Math.PI) / 180;

const SIN_TURN = Math.sin(CAMERA_TURN);
const COS_TURN = Math.cos(CAMERA_TURN);
const SIN_PITCH = Math.sin(CAMERA_PITCH);
const COS_PITCH = Math.cos(CAMERA_PITCH);

// Vector pointing from world origin toward the orthographic camera
export const TOWARD_CAMERA = [
  SIN_TURN * COS_PITCH,
  COS_TURN * COS_PITCH,
  SIN_PITCH,
];

// Normalized upper-left afternoon sun vector
const RAW_SUN = [-0.62, -0.24, 0.75];
const SUN_LEN = Math.hypot(...RAW_SUN);
export const SUN_DIR = RAW_SUN.map((v) => v / SUN_LEN);

/**
 * Unscaled camera-space coordinates (in world meters) for a 3D world point.
 * +u = screen right, +v = screen down.
 */
export function worldToCameraSpace([x, y, z = 0]) {
  const u = COS_TURN * x - SIN_TURN * y;
  const v = SIN_PITCH * (SIN_TURN * x + COS_TURN * y) - COS_PITCH * z;
  return [u, v];
}

/** Ground point under the camera focus (parcel center plus pan), for proximity audio. */
export function cameraGroundPoint(bounds, panU = 0, panV = 0) {
  if (!bounds) return [0, 0];
  const corners = [
    [bounds.minX, bounds.minY, 0],
    [bounds.maxX, bounds.minY, 0],
    [bounds.maxX, bounds.maxY, 0],
    [bounds.minX, bounds.maxY, 0],
  ].map(worldToCameraSpace);
  const minU = Math.min(...corners.map((c) => c[0]));
  const maxU = Math.max(...corners.map((c) => c[0]));
  const minV = Math.min(...corners.map((c) => c[1]));
  const maxV = Math.max(...corners.map((c) => c[1]));
  const focusU = (minU + maxU) * 0.5 + panU;
  const focusV = (minV + maxV) * 0.5 + panV;
  const ground = focusV / SIN_PITCH;
  return [focusU * COS_TURN + ground * SIN_TURN, ground * COS_TURN - focusU * SIN_TURN];
}

/**
 * Depth along the camera view axis (smaller = further away, drawn first).
 */
export function cameraDepth([x, y, z = 0]) {
  return x * TOWARD_CAMERA[0] + y * TOWARD_CAMERA[1] + z * TOWARD_CAMERA[2];
}

/**
 * How much a local +Y facade (cottage porch, doorway) faces the locked camera.
 * ~0.66 at 0° S, ~0.38 at 270° E, negative when the porch is camera-far.
 */
export function headingTowardCamera(heading = 0) {
  const fx = -Math.sin(heading);
  const fy = Math.cos(heading);
  return fx * TOWARD_CAMERA[0] + fy * TOWARD_CAMERA[1];
}

/** Porch is clearly the camera-facing facade — split the awning in front of walkers. */
export const PORCH_CAMERA_NEAR = 0.5;
/** Porch is on the camera-right/left — keep the roof above the cloth. */
export const PORCH_CAMERA_SIDE = 0.16;

/**
 * Creates a viewport-fitted projection helper for either the Illustrated camera
 * or the 2D Overhead Plan camera.
 */
export function createIllustratedViewport(bounds, canvasW, canvasH, zoom = 1.0, panU = 0, panV = 0) {
  // Compute projected extent of the parcel clearing
  const corners = [
    [bounds.minX, bounds.minY, 0],
    [bounds.maxX, bounds.minY, 0],
    [bounds.maxX, bounds.maxY, 0],
    [bounds.minX, bounds.maxY, 0],
  ].map(worldToCameraSpace);

  const minU = Math.min(...corners.map((c) => c[0]));
  const maxU = Math.max(...corners.map((c) => c[0]));
  const minV = Math.min(...corners.map((c) => c[1]));
  const maxV = Math.max(...corners.map((c) => c[1]));

  const spanU = maxU - minU;
  const spanV = maxV - minV;

  // Frame snugly so the hero clearing fills the canvas with framing woods around the perimeter
  const scaleX = (canvasW * 1.12) / spanU;
  const scaleY = (canvasH * 1.10) / spanV;
  const baseScale = Math.min(scaleX, scaleY);
  const scale = baseScale * zoom;

  const centerU = (minU + maxU) * 0.5;
  const centerV = (minV + maxV) * 0.5;
  const originX = canvasW * 0.5 - (centerU + panU) * scale;
  const originY = canvasH * 0.52 - (centerV + panV) * scale;

  return {
    scale,
    baseScale,
    zoom,
    panU,
    panV,
    centerU,
    centerV,
    spanU,
    spanV,
    originX,
    originY,
    canvasW,
    canvasH,
    project([x, y, z = 0]) {
      const [u, v] = worldToCameraSpace([x, y, z]);
      return [originX + u * scale, originY + v * scale];
    },
    projectGround([x, y]) {
      const [u, v] = worldToCameraSpace([x, y, 0]);
      return [originX + u * scale, originY + v * scale];
    },
    /** Shadow offset on ground (z=0) for height `z` along SUN_DIR */
    shadowGroundPoint([x, y, z]) {
      const k = z / Math.max(0.25, SUN_DIR[2]);
      return [x - SUN_DIR[0] * k * 0.72, y - SUN_DIR[1] * k * 0.72, 0];
    },
  };
}

export function createPlanViewport(bounds, canvasW, canvasH, padding = 34) {
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;
  const scale = Math.min(
    (canvasW - padding * 2) / spanX,
    (canvasH - padding * 2) / spanY
  );
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const originX = canvasW * 0.5 - cx * scale;
  const originY = canvasH * 0.5 - cy * scale;

  return {
    scale,
    originX,
    originY,
    canvasW,
    canvasH,
    project([x, y]) {
      return [originX + x * scale, originY + y * scale];
    },
  };
}
