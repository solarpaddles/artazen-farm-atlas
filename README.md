# Artazen Farm Atlas

Living, low-poly farm scenes. Watch the crew work, take breaks, meet returning visitors and stock the stand. The farm runs without any input. A seed identifies both the layout and its shared history.

## Run locally

Run `npm start` (Python 3) or `npm run dev` (Node). Open [Alder Meadow in local Watch mode](http://localhost:4173/?sync=off&watch=1#seed=WILLOW-07&view=illustrated). **Watch** or **W** hides the interface. Tap the farm, press **W** again or press **Escape** to bring it back. Manual dates and test scenes are previews; **Back to live** returns to the actual farm.

Use Node 22+ for development. Run `npm run assets` after changing browser JS or CSS, then `npm test`. Commit the generated import map in `index.html` with the source. Use plain relative imports without version suffixes: the map gives each module one content-based URL.

### Local shared viewing

The default sync URL points to the hosted Worker. For isolated development, use `?sync=off` or the local override below, **before** the `#` in the address.

```bash
npm --prefix worker ci
npm --prefix worker exec -- wrangler dev --config worker/wrangler.toml --local --ip 127.0.0.1 --port 8787
```

With that running, run `npm run test:live` in a second terminal. It uses fresh seeds on loopback only. To watch the same [local shared farm](http://localhost:4173/?sync=http://127.0.0.1:8787#seed=WILLOW-07&view=illustrated) on two screens, keep both windows visible, then hide one and return.

### Shared time and storage

- One visible viewer advances the shared farm. Others receive the same clock, cast, receipts, moods and recent feed. Hiding the tab, leaving the illustrated view or entering a preview releases the connection.
- A solo viewer sends an update every five seconds; with company, about every 650 ms. These are socket messages, not database writes. Each farm saves one combined profile and state at most once a minute while active, plus a final save if dirty when the last viewer leaves.
- Empty rooms schedule no work. On return, the calendar advances the full elapsed time at 10× speed. The ledger models the most recent 30 farm days at most, using seeded 15-farm-minute intervals for goods, sales, paydays and shared breaks. It does not reconstruct every footstep. Offline viewing uses the same calculation locally; shared state takes precedence on reconnection.
- Release the static site and Worker together (protocol 4), then reload existing tabs. A new client encountering an older welcome runs locally until the session restarts.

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
- `src/simulation/` — `farmFrame.js` supplies one set of actor positions and actions to the scene and UI, `farmTrade.js` settles deliveries and purchases, and `farmSession.js` handles local and shared visits.
- `src/core/farmHours.js` — Common elapsed-time ledger for the browser and Worker. `worker/src/farmRoom.js` handles viewer handoff, catch-up and persistence.
- `test/` — `npm test` checks generated assets, layouts, movement, art, relationships, trade and time continuity. `npm run test:live` checks WebSocket handoff against local Wrangler.
