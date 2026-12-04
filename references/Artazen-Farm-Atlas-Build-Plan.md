# Artazen Farm Atlas build plan

## Cursor handoff

Build the first working Farm Atlas inside the existing Artazen repository. The first deliverable is Alder Meadow, a reproducible Orchard and Honey parcel with an overhead plan and an illustrated view. Then demonstrate that the same generator and art can make two visibly different layouts.

Begin with the repository open. Read its project instructions, identify how to run and test the game, and locate its farm and product definitions, art folders, scene code, and module conventions. Use the actual Artazen IDs and shared data wherever they exist. Reuse the current renderer and assets where they fit. If the game has no map renderer, add one small Atlas entry point using the repository’s stack and use the standalone preview as the starting reference. Capture a short list of the files and assets you found, then implement the milestones below.

For a visual and code reference, add these two files to the Cursor context. The HTML contains the working seed controls, existing projection and geometry code, and embedded artwork. The PNG shows the target opening composition. [Artazen-Farm-Atlas.html](https://chatgpt.com/library?file_id=libfile_a47e180af8a081918179706170d80c23&account_id=personal) · [Artazen-Farm-Atlas.png](https://chatgpt.com/library?file_id=libfile_c8d53d4291fc8191b72663be8b1d8258&account_id=personal)

## Reference and starting point

Grant Yun’s *Sections* begins with a standard land unit and rules for where roads, fields, and buildings belong. A seed generates each composition. Yun began with an overhead view and later added 3D viewpoints. For Artazen, a farm-sized parcel and the relationships between water, paths, crops, and buildings give the generator a comparable starting point. [Grant Yun’s notes](https://medium.com/@grantyun2/sections-b26fb8cd7f97) · [NODE exhibition](https://nodefoundation.com/program/sections)

Alder Meadow (`WILLOW-07`) is the visual reference. The current preview already draws grass, a creek, banks, and paths from code, places illustrated vegetation, and projects the cottage, hives, walls, and bridge through a shared camera. A check of 64 seeds found varied dimensions and placements within the same composition, with an orchard on one bank and a cottage on the other. The first milestone makes that layout reusable.

## First release

- Open the Atlas on Alder Meadow, seed `WILLOW-07`. Frame a creek through the middle, a walled apple orchard with a gate on one bank, and a blue-roofed timber cottage and flower-ringed hives on the other. Join the gate, cottage steps, apiary, and bridge landings with paths. Use grouped trees to frame the clearing.
- Provide an overhead plan view for checking boundaries, water, paths, farm areas, footprints, and connection points. A development view is enough for this milestone. Draw the plan and the illustrated view from the same parcel data.
- Keep **Farm seed**, **Load**, **New farm**, **Day**, and **Moonlit** available in the preview. A typed seed should load the same parcel again. New farm should select a different seed. Day and Moonlit should change the lighting of the current parcel.
- Use the current orthographic camera as the art reference, about 40° down and 30° turned on the ground. Use the same scale and light direction for all structures. Aim for Artazen’s illustrated storybook finish with layered foliage, mossy banks, warm timber, and calm blue-green water.

## Build order

| Step | Work | Ready when |
| --- | --- | --- |
| 1. Define a parcel | Move the plan into map coordinates at one shared scale. Draw a plain overhead view of the boundary, creek, paths, building footprints, and growing areas. Use the current Alder Meadow arrangement as the first example. | The overhead plan and the illustrated view can draw from the same layout. |
| 2. Fit the starter kit | Reuse the cottage, bridge, wall, gate, and hive geometry. Fit the existing orchard trees, woodland trees, shrubs, rocks, and flowers to the plan. Set each structure’s footprint, ground anchor, and entrance or connection points. | Turning the cottage brings its doorway to the path. The bridge spans its landing points and the orchard path passes through its gate. |
| 3. Generate distinct layouts | Build the creek and banks, reserve space for the orchard and apiary, route the paths, and place a crossing where a path needs one. Use the same kit for a creek through the center, a creek along one edge, and a crossing near the back of the parcel. Make the layouts available as reproducible seeds or test fixtures. | All three layouts read clearly at farm scale. They replay from seed and their paths, landings, and footprints pass placement checks. |
| 4. Refine the illustrated finish | Tune grass color and texture, the transition from grass to dirt or gravel, shallow water, bank vegetation, and shadows. Review Day and Moonlit on each layout. | Materials look related across layouts and both lighting modes show the same farm plan. |
| 5. Expand the farm catalog | After steps 1–4 pass review, add another Artazen farm recipe and its signature pieces. Vegetable beds are a candidate for testing a different plot shape with the existing paths, fences, and crates. | An additional farm type generates from the same terrain and placement rules. |

## How each kind of asset is built

| Kind | Starter pieces | Representation |
| --- | --- | --- |
| Ground | Meadow grass, packed earth, gravel, growing soil | Reusable palettes and textures. Code draws and blends their shapes across the ground. |
| Water and banks | Creek, shallows, bank edges, ripples | Code draws from a curve and widths. Bank shapes determine where reeds and rocks sit and give the bridge its landings. |
| Built objects | Cottage, hive, bridge, wall, gate, crate | Simple 3D geometry with painted materials. Ground position and heading drive the same camera projection. |
| Vegetation and bank details | Orchard trees, woodland trees, shrubs, grass tufts, reeds, rocks, flowers | Illustrated pieces with ground anchors, a few shape variants, and shadows that follow the scene’s light. |

Use the existing fixed overhead-angled camera for the first milestone. A building can turn on the ground and show the appropriate faces from that camera. A future orbit or walk-through would need terrain and directional coverage for the foliage and other scenery visible from those views.

## Parcel data and checks

Use shared map units for every land feature and asset. Start with flat ground, with two axes on the ground and height above it. Project to screen pixels at render time so the same plan works at different preview sizes. Follow any equivalent coordinate conventions already defined in the repository.

| Record | Information it needs |
| --- | --- |
| Parcel | Seed, generator version, bounds, terrain regions, water, paths, farm areas, and placed objects. Use data that can be compared or saved independently of the renderer. |
| Water and paths | Creek centerline and widths, derived bank shapes, path centerlines and widths, and the ground positions of crossing landings. |
| Farm area | Existing Artazen farm ID where available, area outline, access point, and the placement pattern for features such as rows or hive groups. |
| Placed object | Asset ID, ground position, heading, scale, and any relevant appearance variant. |
| Asset | Geometry or illustration reference, dimensions, ground anchor, occupied footprint, and named connection points such as doorway, gate opening, or bridge landing. |

Keep camera and lighting settings outside the generated parcel. The same seed and generator version, with the same asset definitions, should reproduce the same plan. Derive the random choices for terrain, farm placement, and decoration from the seed independently to keep terrain replay consistent as the decorative catalog grows. Record the asset version alongside a saved edition if needed later.

### Placement sequence

1. Generate terrain and water within the parcel boundary. Compute both banks from the same creek shape used by the renderer.
2. Mark dry areas, reserve the building and farm footprints, and choose their access points. Orient the cottage entrance toward its approach.
3. Connect the lane to the cottage, orchard gate, and apiary. Fit the bridge between two dry landings where the route crosses water. The path should meet the deck on both sides.
4. Lay out fruit tree rows and hive groups. Place trees, rocks, and brush where there is space left, keeping access corridors clear. Check rotated footprints in map coordinates. If a layout needs another placement attempt, make the retry deterministic.
5. Render the parcel in the overhead view and the illustrated camera. Pick lighting and materials at render time from the selected view settings.

## Use the game as the farm catalog

Start with Orchard and Honey. An orchard recipe defines tree rows, a gate, and where a harvest crate fits. A honey recipe defines grouped hives and nearby flowers. Apply the same approach to Flower, Herb, and Vegetable beds, Dairy and Goat pastures, a Chicken run, and Craft and Market buildings.

For each recipe, record its farm ID, preferred land, minimum usable area, entrance, required objects, and placement pattern. Reuse the shared terrain, paths, fences, crates, and foliage across recipes. The farm-specific pieces give each place its identity. For example, Orchard calls for reachable rows and a gate, while Honey calls for grouped hives near flowers and an approach for tending them.

## Verify before handing back the first release

| Check | Expected result |
| --- | --- |
| Seed replay | Two independent generations of `WILLOW-07` produce equal parcel data. Loading the seed again restores Alder Meadow after using New farm. |
| Layout variety | Show Alder Meadow, an edge-creek parcel, and a parcel with an upstream crossing. Compare the overhead plans and check that each is a different composition using the same asset IDs. Run placement checks over a batch of additional seeds to catch edge cases. |
| Access and fit | Paths reach the cottage steps, orchard gate, and apiary. Bridge landings touch dry ground on both sides and meet the path. Required footprints fit inside the parcel, stay on land, and avoid collisions. |
| Orientation | Check the cottage and hive at four headings and the bridge at the headings of the three sample crossings. Ground anchors, visible faces, entrances, and shadows agree with the shared projection. |
| Lighting and resize | Compare Day and Moonlit on the same loaded seed. Confirm the parcel data matches and that resizing the preview preserves the composition and footprint alignment. |
| Game integration | Run the relevant repository checks, open the Atlas locally, and verify the normal game entry point. Hand back the run steps, the three review seeds or fixtures, screenshots of the overhead and illustrated views, and any missing art identified in the repo. |

Neighboring parcels are a follow-on milestone if the Atlas needs a continuous world. In that case, derive creek exits and path connections from the shared edge so both parcels agree on where they meet.
