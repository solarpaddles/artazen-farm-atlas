# Artazen Farm Atlas — Art Bible & Technical Visual Contract

This document locks the visual language, color system, camera geometry, and sprite-asset contract for the Farm Atlas so that every terrain layer, structure, and vegetation piece belongs to one cohesive world.

---

## 1. Visual Direction

- **Inspiration:** Fresh, joyful storybook isometric meadows (`artazengames.com`) paired with the spatial clarity and framing discipline of Grant Yun's *Sections*.
- **Guiding Principles:**
  1. **Calm, breathable ground:** Generous sunlit open meadow with soft painterly variation and *sparse* grass tufts / wildflower accents — avoid noisy stippling or hyper-dense line clutter.
  2. **Fresh luminous greens:** Bright sunlit spring-lime and emerald grass (`#90d85a` → `#64bc48` → `#3c8e3e`) anchored by deep cool forest shadows (`#1b4b32`), never muddy olive-ochre.
  3. **Crisp major silhouettes, simplified interiors:** Clean dark-forest ink outlines (`#1b3b28`) around major forms (canopy clusters, rooflines, stone wall courses, cottage eaves, bridge arches), with smooth 2–3 step cel-painterly shading inside.
  4. **Grounded contact:** Every structure, wall, hive, rock, and tree sits in a subtle dark ambient occlusion skirt + overlapping turf tufts so nothing looks pasted on.
  5. **Unified fidelity:** Ground, water, built structures, and foliage share the same camera, sun direction, outline weight, and texture frequency.

---

## 2. Locked Camera & World Coordinates

- **World units:** Meters on a flat ground plane `(x, y)` with height `z >= 0`.
- **Standard parcel clearing:** `64m × 42m` (`x ∈ [-32, 32]`, `y ∈ [-21, 21]`), surrounded by a seamless framing meadow & woodland skirt so 16:9 illustrated frames stay lush edge-to-edge.
- **Orthographic camera:**
  - Pitch: `40°` downward from horizontal (`sin 40° ≈ 0.6428`, `cos 40° ≈ 0.7660`)
  - Turn: `30°` yaw on the ground plane (`sin 30° = 0.5`, `cos 30° ≈ 0.8660`)
  - Projection:
    - `u = cos(30°)·x - sin(30°)·y`
    - `v = sin(40°)·(sin(30°)·x + cos(30°)·y) - cos(40°)·z`
- **Sun / Key Light:** Upper-left directional light `normalize([-0.62, -0.24, 0.75])`. Cast shadows fall consistently toward the lower-right in cool blue-green (`day`) or deep indigo (`moonlit`).

---

## 3. Master Palette Swatches

### Day (Fresh Sunlit Meadow)
| Role | Light | Mid | Shadow | Ink / Accent |
| --- | --- | --- | --- | --- |
| Meadow Grass | `#97dc5f` | `#74c44c` | `#4ea342` | `#2b6e39` |
| Canopy Foliage | `#85cf52` | `#4ca843` | `#28753a` | `#173f29` |
| Apple Orchard Leaves | `#9de05d` | `#63b846` | `#35843b` | `#1c4a2b` |
| Weeping Willow | `#9ed972` | `#69b55c` | `#3c894b` | `#1d4b33` |
| Packed Dirt Path | `#f2e2b1` | `#e0ca8e` | `#c5ab6e` | `#917849` |
| Clear Creek Water | `#86e0e0` | `#4bc0ca` | `#2b96a8` | `#1b5e73` |
| Creek Ripples / Foam | `#e8fcf9` | `#b8f2ee` | — | — |
| Dressed Stone / Wall | `#cfd4c7` | `#a4aca0` | `#778279` | `#384844` |
| Warm Timber | `#e8bc84` | `#c68d53` | `#966235` | `#4d311f` |
| Slate-Blue Roof / Gate | `#6e9fd1` | `#4173a8` | `#274c78` | `#162c47` |
| Cedar Beehives | `#f4d98d` | `#d8ad56` | `#a77832` | `#54391c` |
| Cast Shadow | — | `rgba(20, 62, 42, 0.28)` | `rgba(14, 46, 34, 0.42)` | — |

### Moonlit (Calm Twilight & Warm Hearth Glow)
- Ground, foliage, and stone shift into cool moonlight teals and slate blues (`#497d6c` → `#29534c` → `#173538`).
- Emissive light sources activate: warm golden cottage windows (`#ffd982`), glowing bridge lantern (`#ffcf73`), and softly pulsing meadow fireflies.

---

## 4. Pluggable Sprite & Texture Upgrade Contract

The renderer is built around `src/catalog/assets.js` and `src/render/sprites.js`. Every asset declares:
- `id`: Stable asset ID (e.g. `cottage_timber`, `tree_apple`, `tree_oak`, `tree_willow`, `hive_cedar`, `bridge_stone`, `wall_stone`, `gate_orchard`)
- `footprint`: `{ w, d }` in world meters
- `groundAnchor`: normalized `[ax, ay]` contact point on sprite images
- `connections`: named local-space connection points (e.g. `doorway`, `gateIn`, `gateOut`, `landingWest`, `landingEast`)
- `spriteUrl` *(optional)*: path to an illustrated PNG/WebP sprite rendered at the locked `40° / 30°` camera and `48 px/m` texel density

When `spriteUrl` is present and loads, the renderer swaps it in seamlessly using the exact same ground anchor, depth sort key, cast shadow, and lighting pass — zero changes to parcel generation or layout math.
