# Artazen Farm Atlas

A standalone generative illustrated farm parcel atlas built on a pure world-space layout generator, synchronized 2D overhead blueprint view, and clean storybook isometric renderer.

## Run locally

```bash
# Option 1 — Python (no install)
npm start        # http://localhost:4173

# Option 2 — serve
npm run dev      # http://localhost:4173

# Run automated parcel & placement verification (determinism, 3 archetypes, 64 seeds, 4 headings)
npm test
```

## Review fixtures

| Seed | Archetype | Composition |
| --- | --- | --- |
| `WILLOW-07` | Center Creek (`center-creek`) | Alder Meadow — creek winds down the center; walled apple orchard with blue gate on the west bank; timber cottage and wildflower apiary on the east bank; arched bridge crossing center-south. |
| `CEDAR-14` | Edge Creek (`edge-creek`) | Creek runs along the eastern border; orchard and cottage share the broad western clearing, with a footbridge crossing east to a secluded riverside apiary glade. |
| `ROWAN-22` | Upstream Crossing (`upstream-crossing`) | Creek curves diagonally with an arched bridge crossing near the upper-back third of the meadow; foreground orchard on the lower-west bank and elevated cottage + apiary on the upper-east bank. |

## Architecture

- `src/core/` — Deterministic scoped PRNG (`prng.js`), world-space geometry/OBB checks (`geometry.js`), locked `40°/30°` orthographic camera (`camera.js`).
- `src/catalog/` — Asset definitions with footprints, ground anchors, connection points, and optional sprite override hooks (`assets.js`), plus declarative farm recipes (`recipes.js`).
- `src/generator/` — Pure world-space parcel generator (`parcel.js`) and headless topology/collision validator (`validate.js`).
- `src/render/` — Bright `artazengames.com`-inspired palettes (`palette.js`), clean stylized 3D structure projector (`projection3d.js`), pluggable sprite cache (`sprites.js`), architectural overhead blueprint (`planRenderer.js`), and illustrated storybook renderer (`illustratedRenderer.js`).
- `docs/ART_BIBLE.md` — Color system, camera contract, and sprite upgrade spec.
- `test/verify.js` — Automated checks for seed replay, layout diversity, access/fit across 64+ seeds, 4-heading orientation math, and view/lighting invariance.
