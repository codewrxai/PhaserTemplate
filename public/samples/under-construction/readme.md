# Under Construction

The starter scene Home's **PLAY** button opens (`src/phaser/classes/UnderConstruction.ts`).

| File | Pixels | What it is |
|---|---|---|
| `under-construction.webp` | 3840 × 2160 | The building site: a picture of the BabylonJS starter scene, without its dust |

The scene draws the picture at the screen's full resolution and adds the moving dust in code.

To make the picture again, open the BabylonJS starter's `underconstruction.gz.glb` in a 1920 × 1080 browser window at a
device pixel ratio of 2, with no overlay and no dust, take a screenshot, and convert it with `cwebp -q 95`. If the camera
or the sign moves, update `SIGN_LEFT` and `SIGN_RIGHT` in the scene's code: they keep the sign in view on narrow screens.
