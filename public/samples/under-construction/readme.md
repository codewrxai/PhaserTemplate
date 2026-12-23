# Under Construction art set

Painted art for the `UnderConstruction` placeholder scene: one opaque backplate plus five transparent prop sprites.
All six were generated with the KIE image server (`kie-image-mcp`, `generate_image`), model **`nano-banana-3`**,
on 2026-12-19. They contain no text, logos or watermarks. The Unity "Under Construction" scene was used only as a
reference for camera angle, lighting and palette, and none of its branding is reproduced.

| File | Pixels | Bytes | Alpha | Generated at |
|---|---|---|---|---|
| `backplate.webp` | 2720 × 1530 | 354,120 | opaque | 16:9, 2K (2720 × 1530) |
| `workbench.webp` | 1400 × 1417 | 186,000 | yes | 1:1, 2K (2048 × 2048) |
| `worklight.webp` | 720 × 1796 | 83,152 | yes | 9:16, 2K (1530 × 2720) |
| `lumber.webp` | 1000 × 560 | 71,504 | yes | 16:9, 1K (1344 × 756) |
| `paintcans.webp` | 720 × 740 | 59,338 | yes | 1:1, 1K (1024 × 1024) |
| `signboard.webp` | 580 × 803 | 39,946 | yes | 4:3, 1K (1152 × 864) |

The six images total 794,054 bytes (about 0.79 MB).

## codewrx logo

The scene prints the codewrx logo on the paint can and the bucket (where the Unity reference carries
the Unity logo). The prints are drawn in code from these two SVGs, wrapped to each surface; the logo is never redrawn.

| File | viewBox | Bytes | Source |
|---|---|---|---|
| `codewrx-logo.svg` | 266 × 77 | 11,080 | The user's official codewrx logo, unchanged: white letters and the blue-to-purple orb. Printed on the teal can band. |
| `codewrx-logo-dark.svg` | 266 × 77 | 11,080 | The same file with only the letters' fill (`<g fill="#ffffff">`) changed to `#15131c`; the orb is exactly as drawn. Printed on the white bucket. |

To remake the dark variant: `sed 's/<g fill="#ffffff">/<g fill="#15131c">/' codewrx-logo.svg > codewrx-logo-dark.svg`.

## How to regenerate

1. Call `generate_image` with the prompt, ratio, resolution and background listed below.
   - **Backplate:** `reference_paths` is the Unity reference frame (`.agents/specs/under-construction-scene/snapshots/reference-unity.png`).
   - **Props:** `reference_paths` is that frame **plus the accepted backplate**, so the props share its light and palette.
   - Leave `output_format` unset. `background: "opaque"` together with `output_format: "webp"` failed twice upstream with an internal error (code 500).
2. Post-process in a browser canvas. For each prop:
   - Trim to its opaque bounds with about a 3 % margin (24–40 source px).
   - Set every pixel with alpha < 24 to alpha 0. This clears faint dust specks, and every corner ends at alpha 0.
   - Downscale to the width in the table.
3. Encode every file with `canvas.toDataURL("image/webp", 0.92)`. The backplate keeps its full size.

## Prompts

### backplate.webp
16:9, 2K, background left unset (opaque). Reference: the Unity frame.

> An empty indoor construction site, the same scene, camera and palette as the reference image but with all the loose props removed. Composition: open pale timber stud-wall framing runs across the back of the room, with a clear blue hazy sky and soft horizon haze visible through the gaps between the studs, and hard warm sunlight streaking through those gaps. On the right side, a drywall wall half-painted deep teal-blue, the teal paint ending in a ragged, brushy, dry-brushed top edge with bare pale grey drywall above; a few loose timber studs lean against that wall. The floor is smooth grey polished concrete with faint white chalk layout lines and long, hard, diagonal shadows of the studs stretching across it. The left foreground and the centre of the floor are completely empty open concrete: no workbench, no tools, no hard hat, no lumber, no work light, no paint cans, no objects of any kind there. Style: stylized-realistic PBR game render, three-quarter elevated camera at standing eye height, late-afternoon sun from the upper right, cool blue sky fill, soft contact shadows, crisp detail, no text, no logos, no watermark. Use the reference image for composition and palette only.

### workbench.webp
1:1, 2K, `background: "transparent"`. References: the Unity frame and the backplate.

> A dark charcoal-grey plastic folding portable workbench (folding sawhorse-style work table with splayed metal legs and a lower shelf), worn and dusty. On its top: a yellow construction hard hat with a plain blank shell and no logo or lettering, an orange cordless jigsaw, a pale pine 2x4 board laid across the top, and an extended yellow tape-measure strip with no readable numbers. A claw hammer with a yellow-and-black grip rests on the lower shelf. A single isolated game sprite: the whole object centred and fully in frame with a small even margin on every side, seen from the same three-quarter elevated camera angle as the reference images, with the same warm low sun and cool blue fill light and the same colour palette as the second reference image. No floor, no ground plane, no cast shadow on the ground, no backdrop, nothing else in the frame. Style: stylized-realistic PBR game render, three-quarter elevated camera at standing eye height, late-afternoon sun from the upper right, cool blue sky fill, soft contact shadows, crisp detail, no text, no logos, no watermark. Use the reference images for camera angle, lighting and palette only.

### worklight.webp
9:16, 2K, `background: "transparent"`. References: the Unity frame and the backplate.

> A yellow tripod construction work light: a tall telescoping yellow pole on a splayed yellow tripod base, topped by a black crossbar holding twin rectangular halogen lamp heads facing the viewer, both lamp faces switched on and glowing bright warm white. Plain unbranded housings. A single isolated game sprite: the whole object centred and fully in frame with a small even margin on every side, seen from the same three-quarter elevated camera angle as the reference images, with the same warm low sun and cool blue fill light and the same colour palette as the second reference image. No floor, no ground plane, no cast shadow on the ground, no backdrop, nothing else in the frame. Style: stylized-realistic PBR game render, three-quarter elevated camera at standing eye height, late-afternoon sun from the upper right, cool blue sky fill, soft contact shadows, crisp detail, no text, no logos, no watermark. Use the reference images for camera angle, lighting and palette only.

### lumber.webp
16:9, 1K, `background: "transparent"`. References: the Unity frame and the backplate.

> A low neat stack of pale pine construction lumber: about six long 2x4 boards stacked in three or four layers, seen lengthwise across the frame, with visible end grain and light knots. A single isolated game sprite: the whole object centred and fully in frame with a small even margin on every side, seen from the same three-quarter elevated camera angle as the reference images, with the same warm low sun and cool blue fill light and the same colour palette as the second reference image. No floor, no ground plane, no cast shadow on the ground, no backdrop, nothing else in the frame. Style: stylized-realistic PBR game render, three-quarter elevated camera at standing eye height, late-afternoon sun from the upper right, cool blue sky fill, soft contact shadows, crisp detail, no text, no logos, no watermark. Use the reference images for camera angle, lighting and palette only.

### paintcans.webp
1:1, 1K, `background: "transparent"`. References: the Unity frame and the backplate.

> A small group of painting supplies: a round metal paint can with a wire handle, a larger white plastic five-gallon paint bucket with a handle and lid, and a wide paintbrush with teal-blue paint on its bristles lying in front of them. The can and bucket carry only blank plain colour bands (teal and grey), no labels, no writing, no logos. A single isolated game sprite: the whole object centred and fully in frame with a small even margin on every side, seen from the same three-quarter elevated camera angle as the reference images, with the same warm low sun and cool blue fill light and the same colour palette as the second reference image. No floor, no ground plane, no cast shadow on the ground, no backdrop, nothing else in the frame. Style: stylized-realistic PBR game render, three-quarter elevated camera at standing eye height, late-afternoon sun from the upper right, cool blue sky fill, soft contact shadows, crisp detail, no text, no logos, no watermark. Use the reference images for camera angle, lighting and palette only.

### signboard.webp
4:3, 1K, `background: "transparent"`. References: the Unity frame and the backplate.

> A free-standing A-frame construction site sign board, seen three-quarter from the front: bright safety-yellow face with a black border and black-and-yellow diagonal hazard stripes along the top band, on a black folding A-frame stand. The large main face panel is clean, flat, empty yellow with room for two lines of text and has nothing written on it at all. A single isolated game sprite: the whole object centred and fully in frame with a small even margin on every side, seen from the same three-quarter elevated camera angle as the reference images, with the same warm low sun and cool blue fill light and the same colour palette as the second reference image. No floor, no ground plane, no cast shadow on the ground, no backdrop, nothing else in the frame. Style: stylized-realistic PBR game render, three-quarter elevated camera at standing eye height, late-afternoon sun from the upper right, cool blue sky fill, soft contact shadows, crisp detail, no text, no logos, no watermark. Use the reference images for camera angle, lighting and palette only.

## Generation log

There were 8 `generate_image` calls, against a budget of 12:
- Two backplate attempts with `background: "opaque"` and `output_format: "webp"` failed upstream with code 500 after 4–9 s. They appear not to have been billed.
- One backplate succeeded.
- The five props each succeeded on their first try.

Nothing needed regenerating.
