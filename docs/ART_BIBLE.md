# Artazen Farm Atlas — Art Bible & Technical Visual Contract

**Artazen Edged is the default illustrated view.** It draws low-poly forms directly on Canvas 2D. Keep the existing silhouettes, readable faces and generous open ground. Judge detail first at the normal whole-parcel zoom.

---

## 1. Visual Direction

- **Inspiration:** Fresh, joyful storybook isometric meadows (`artazengames.com`) paired with the spatial clarity and framing discipline of Grant Yun's *Sections*.
- **Guiding Principles:**
  1. **Calm, breathable ground:** Generous sunlit open meadow with soft painterly variation and *sparse* grass tufts / wildflower accents — avoid noisy stippling or hyper-dense line clutter.
  2. **Soft clover greens:** Keep broad grass planes muted and tree crowns one shade deeper. A fresh spring meadow should read green, not lime. Let the sun warm the scene through the light wash, and keep the brightest warm accents for paths, produce and flowers.
  3. **Crisp major silhouettes, simplified interiors:** Use translucent chestnut edges, tending to plum at night (`edgedInk`). Trace the meadow triangles in fine, faint lines, visible up close and quiet at whole-farm scale. Seal water facets in their own color; a few changing glints carry the motion.
  4. **Grounded contact:** Tuck a short, soft contact shadow under boots, trunks, rocks and planted roots. Keep it distinct from the longer directional cast shadow.
  5. **Readable movement:** Move grass tips and water highlights gently. Reserve stronger movement for a gesture, a visitor or a harvest. Reuse projected meadow geometry while the view is still.

---

## 2. Locked Camera & World Coordinates

- **World units:** Meters on a ground plane `(x, y)` with height `z` above it. Recessed water sits below `z = 0`.
- **Standard parcel clearing:** `64m × 42m` (`x ∈ [-32, 32]`, `y ∈ [-21, 21]`), surrounded by a seamless framing meadow & woodland skirt so 16:9 illustrated frames stay lush edge-to-edge.
- **Orthographic camera:**
  - Pitch: `40°` downward from horizontal (`sin 40° ≈ 0.6428`, `cos 40° ≈ 0.7660`)
  - Turn: `30°` yaw on the ground plane (`sin 30° = 0.5`, `cos 30° ≈ 0.8660`)
  - Projection:
    - `u = cos(30°)·x - sin(30°)·y`
    - `v = sin(40°)·(sin(30°)·x + cos(30°)·y) - cos(40°)·z`
- **Intentional local pitch:** Project the world anchor once at `40° / 30°`. The Edged character and foliage models use a shallower `28°` pitch **about that anchor** so eyes, hands, bibs and boots stay legible. Never use the local pitch for paths, buildings, contact points, parcel depth order or picking.
- **Sun / Key Light:** Upper-left directional light `normalize([-0.62, -0.24, 0.75])`. Cast shadows fall consistently toward the lower-right in cool blue-green (`day`) or deep indigo (`moonlit`).

---

## 3. Master Palette Swatches

Use `src/render/palette.js` for exact colors. The swatches below are direction references. Let leaves and reflections pick up the neighboring season in eight cached progress intervals. Blossom dates and snow cover remain explicit. Golden hour warms sun-facing planes, shallows and window light; moonlight favors cool fill with small, warm light sources.

### Day (Fresh Sunlit Meadow)
| Role | Light | Mid | Shadow | Ink / Accent |
| --- | --- | --- | --- | --- |
| Meadow Grass | `#8ac77b` | `#6eb568` | `#509656` | `#3e8050` |
| Canopy Foliage | `#5fa560` | `#387d4b` | `#215736` | `#163b26` |
| Apple Orchard Leaves | `#6cb065` | `#43894d` | `#27643b` | `#184228` |
| Weeping Willow | `#78ba79` | `#50955e` | `#306c49` | `#19422e` |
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

## 4. Live harvest and gestures

- `drawLowPolyTree` and `drawLowPolyBedCrops` take an optional final `{ growth, fullness }` in `[0, 1]`. Growth opens buds or raises sprouts; fullness removes ripe produce from stable positions. Keep the orchard crown and trunk intact. Omit the argument for mature decorative previews.
- Call `getStockedStandMesh(raw, stand, goods, stock)` **before** `finalizeMesh`. The two trays show up to twelve representative items from positive stock, behind the near posts and awning. Empty means bare trays. Match basket and counter colors with `harvestColors`; the current leg's `crateKind` wins.
- Friendship beats share one clock and one prop. The initiator offers a hand pie in `snack_share` or takes a sheaf in `chore_help`. Transfer at halfway. At the stand, follow `handoffReach` and release the basket on `handoffComplete`.

## 5. Optional Sprite & Texture Contract

The illustrated sprite path uses `src/catalog/assets.js` and `src/render/sprites.js`. It is separate from the default Edged geometry. Its asset contract is:
- `id`: Stable asset ID (e.g. `cottage_timber`, `tree_apple`, `tree_oak`, `tree_willow`, `hive_cedar`, `bridge_stone`, `wall_stone`, `gate_orchard`)
- `footprint`: `{ w, d }` in world meters
- `groundAnchor`: normalized `[ax, ay]` contact point on sprite images
- `connections`: named local-space connection points (e.g. `doorway`, `gateIn`, `gateOut`, `landingWest`, `landingEast`)
- `spriteUrl` *(optional)*: path to an illustrated PNG/WebP sprite rendered at the locked `40° / 30°` camera and `48 px/m` texel density

When `spriteUrl` is present and loads, the renderer swaps it in seamlessly using the exact same ground anchor, depth sort key, cast shadow, and lighting pass — zero changes to parcel generation or layout math.
