import Phaser from "phaser";
import { SceneController, SceneManager } from "@phaserjs-toolkit/next/scenemanager";
import type { ScriptComponentProperties, ToolkitNode } from "@phaserjs-toolkit/next/scenemanager";
import type { MessageData, MessageEnvelope } from "@phaserjs-toolkit/next/messaging";
import { DEMO_PING_MESSAGE, GAME_PAUSE_MESSAGE } from "./DefaultGameMode";
import {
    DESIGN_HEIGHT, DESIGN_WIDTH, computeCoverView, computeHomography, computeLocalAffine, deriveNormalMap, interpolateLatitude,
    locateSurfacePoint, projectSurfacePoint,
} from "./UnderConstructionLayout";
import type { CoverView, LatitudeEllipse, PlaneAffine, PlanePoint, SurfaceLoft, SurfacePosition } from "./UnderConstructionLayout";

/** The splash lifts as soon as the scene is built: Phaser has no shaders to pre-warm per scene. */
const SCENE_PREWARM_MILLISECONDS = 0;
/** The folder, relative to `public/`, that holds the scene's art. */
const ART_FOLDER = "assets/underconstruction";

/** Texture keys of the six painted images (each file is `<key>.webp` in ART_FOLDER). */
const BACKPLATE_TEXTURE_KEY = "underconstruction-backplate";
const WORKBENCH_TEXTURE_KEY = "underconstruction-workbench";
const WORKLIGHT_TEXTURE_KEY = "underconstruction-worklight";
const LUMBER_TEXTURE_KEY = "underconstruction-lumber";
const PAINTCANS_TEXTURE_KEY = "underconstruction-paintcans";
const SIGNBOARD_TEXTURE_KEY = "underconstruction-signboard";
/** The files behind each texture key, queued in `loadAssets`. */
const ART_FILES: ReadonlyArray<{ key: string; file: string }> = [
    { key: BACKPLATE_TEXTURE_KEY, file: "backplate.webp" },
    { key: WORKBENCH_TEXTURE_KEY, file: "workbench.webp" },
    { key: WORKLIGHT_TEXTURE_KEY, file: "worklight.webp" },
    { key: LUMBER_TEXTURE_KEY, file: "lumber.webp" },
    { key: PAINTCANS_TEXTURE_KEY, file: "paintcans.webp" },
    { key: SIGNBOARD_TEXTURE_KEY, file: "signboard.webp" },
];
/** Appended to a texture key to name the normal map derived from it. */
const NORMAL_MAP_KEY_SUFFIX = "-normal";
/** Texture keys of the soft shadow shapes drawn in code. */
const CONTACT_SHADOW_TEXTURE_KEY = "underconstruction-contact-shadow";
const CAST_SHADOW_TEXTURE_KEY = "underconstruction-cast-shadow";
/** Texture keys of the atmosphere drawn in code: the light shafts, a dust mote and a lamp-face hot spot. */
const LIGHT_SHAFT_TEXTURE_KEY = "underconstruction-light-shafts";
const DUST_TEXTURE_KEY = "underconstruction-dust";
const LAMP_FACE_TEXTURE_KEY = "underconstruction-lamp-face";

/** How strongly the painted brightness tilts the derived normals: gentle on the backplate, stronger on the props. */
const BACKPLATE_NORMAL_STRENGTH = 2;
const PROP_NORMAL_STRENGTH = 3;
/** The largest value of an 8-bit colour channel: the opaque alpha written into every normal-map pixel. */
const OPAQUE_ALPHA = 255;
/** RGBA: bytes per pixel, and the alpha channel's offset within a pixel. */
const BYTES_PER_PIXEL = 4;
const ALPHA_OFFSET = 3;

/** Depth of the backplate, the bottom of the draw order. */
const BACKPLATE_DEPTH = 0;
/** Shadows draw just beneath their prop, and the sign's lettering just above the sign. */
const SHADOW_DEPTH_OFFSET = -0.5;
const SIGN_TEXT_DEPTH_OFFSET = 0.5;
/** Lamp glows draw just above the work light. */
const LAMP_GLOW_DEPTH_OFFSET = 0.5;

/** A soft contact shade where a prop touches the floor. */
interface ContactShadow {
    /** The shade's centre, in the prop texture's own pixels (usually a foot). */
    footX: number;
    footY: number;
    /** The shade's size on the floor, in design pixels. */
    width: number;
    height: number;
}

/** The long shade a prop casts along the floor, away from the sun. */
interface CastShadow {
    /** Where the shade starts, in the prop texture's own pixels. */
    footX: number;
    footY: number;
    /** The shade's length along the sunlight and its width, in design pixels. */
    length: number;
    width: number;
}

/** How a prop stands in the scene: its painted texture, where it sits and how its shadows fall. */
interface PropPlacement {
    /** The texture key of the prop's art. */
    textureKey: string;
    /** The design-space position of the image's top-left corner, in pixels. */
    x: number;
    y: number;
    /** The width the prop is drawn at, in design pixels; the height keeps the art's aspect ratio. */
    displayWidth: number;
    /** Draw order: larger values draw in front. */
    depth: number;
    /** The contact shades under the prop's feet. */
    contactShadows: ReadonlyArray<ContactShadow>;
    /** The shade the prop casts along the floor. */
    castShadow: CastShadow;
}

/** The props, back to front, tuned by eye against the backplate's floor, walls and painted shadows. */
const LUMBER_PLACEMENT: PropPlacement = {
    textureKey: LUMBER_TEXTURE_KEY, x: 1010, y: 452, displayWidth: 196, depth: 10,
    contactShadows: [{ footX: 520, footY: 515, width: 215, height: 34 }],
    castShadow: { footX: 520, footY: 515, length: 150, width: 60 },
};
const WORKLIGHT_PLACEMENT: PropPlacement = {
    textureKey: WORKLIGHT_TEXTURE_KEY, x: 702, y: 202, displayWidth: 132, depth: 20,
    contactShadows: [{ footX: 405, footY: 1740, width: 120, height: 20 }],
    castShadow: { footX: 405, footY: 1740, length: 260, width: 34 },
};
const PAINTCANS_PLACEMENT: PropPlacement = {
    textureKey: PAINTCANS_TEXTURE_KEY, x: 1212, y: 528, displayWidth: 168, depth: 30,
    contactShadows: [{ footX: 360, footY: 640, width: 180, height: 34 }],
    castShadow: { footX: 360, footY: 640, length: 170, width: 70 },
};
const SIGNBOARD_PLACEMENT: PropPlacement = {
    textureKey: SIGNBOARD_TEXTURE_KEY, x: 895, y: 518, displayWidth: 250, depth: 40,
    contactShadows: [{ footX: 350, footY: 772, width: 230, height: 34 }],
    castShadow: { footX: 350, footY: 772, length: 300, width: 90 },
};
const WORKBENCH_PLACEMENT: PropPlacement = {
    textureKey: WORKBENCH_TEXTURE_KEY, x: -72, y: 360, displayWidth: 816, depth: 50,
    contactShadows: [
        { footX: 700, footY: 1180, width: 760, height: 190 },
        { footX: 132, footY: 996, width: 70, height: 16 },
        { footX: 1164, footY: 1043, width: 70, height: 16 },
        { footX: 779, footY: 1366, width: 80, height: 18 },
    ],
    castShadow: { footX: 1000, footY: 1150, length: 520, width: 240 },
};
/** Every prop, in draw order from back to front. */
const PROP_PLACEMENTS: ReadonlyArray<PropPlacement> = [
    LUMBER_PLACEMENT, WORKLIGHT_PLACEMENT, PAINTCANS_PLACEMENT, SIGNBOARD_PLACEMENT, WORKBENCH_PLACEMENT,
];

/** Contact shadows: the darkest, tightest shade right under a prop. */
const CONTACT_SHADOW_ALPHA = 0.5;
/**
 * Cast shadows run along the floor the way the painted framing shadows do: from the sunlit back framing toward the
 * front right, about 27° below the horizontal on screen.
 */
const CAST_SHADOW_ALPHA = 0.32;
const CAST_SHADOW_ANGLE_DEGREES = 27;
/** Where along its length the cast-shadow texture starts, so its dark end sits under the prop's foot. */
const CAST_SHADOW_ORIGIN_X = 0.06;
/** The size of the drawn shadow textures, in pixels, and how much the cast shadow is blurred. */
const CONTACT_SHADOW_TEXTURE_SIZE = 128;
const CAST_SHADOW_TEXTURE_WIDTH = 256;
const CAST_SHADOW_TEXTURE_HEIGHT = 64;
const CAST_SHADOW_BLUR_PIXELS = 6;

/**
 * The ambient light: a cool daylight fill that keeps the painted lighting close to its own values (lit pixels are
 * the art multiplied by ambient plus lights, so the ambient carries most of the image and the lights add on top).
 */
const AMBIENT_COLOR = 0xa8b0be;
/**
 * The sun key light: warm, high and far, behind the back framing's widest sunlit gap, so it brightens the sunlit
 * floor and the right wall the painted light already favours. Position and height are in design pixels.
 */
const SUN_LIGHT_X = 780;
const SUN_LIGHT_Y = 40;
const SUN_LIGHT_HEIGHT = 1300;
const SUN_LIGHT_RADIUS = 3600;
const SUN_LIGHT_COLOR = 0xffe0b0;
const SUN_LIGHT_INTENSITY = 0.5;

/** A lamp face of the work light: its lens centre and size, in the work-light texture's own pixels. */
interface LampFace {
    /** The lens centre. */
    x: number;
    y: number;
    /** The lens size. */
    width: number;
    height: number;
}
/** The work light's two lamp faces (the left one is turned a little more toward the viewer, so it looks larger). */
const LAMP_FACES: ReadonlyArray<LampFace> = [
    { x: 178, y: 148, width: 120, height: 96 },
    { x: 466, y: 132, width: 92, height: 82 },
];
/** The work-light cones: warm halogen thrown down and left across the floor toward the workbench. */
const WORK_LIGHT_COLOR = 0xffcf8a;
const WORK_LIGHT_RADIUS = 950;
const WORK_LIGHT_INTENSITY = 0.3;
const WORK_LIGHT_HEIGHT = 220;
const WORK_LIGHT_AIM_DEGREES = 118;
const WORK_LIGHT_INNER_ANGLE_DEGREES = 24;
const WORK_LIGHT_OUTER_ANGLE_DEGREES = 56;
/** The soft glows on the lamp faces (a PointLight draws a glow, it lights nothing). */
const LAMP_GLOW_COLOR = 0xfff1cf;
const LAMP_GLOW_RADIUS = 40;
const LAMP_GLOW_INTENSITY = 0.12;
const LAMP_GLOW_ATTENUATION = 0.08;

/**
 * The sign's yellow face below the hazard stripes, inside the black frame: its four corners in the signboard texture's
 * own pixels, clockwise from the top left, where lines fitted to the face's four edges meet. The face is in
 * perspective: its top edge falls about 5.6° and its bottom edge about 13° to the left, and its right edge is shorter.
 */
const SIGN_FACE_CORNERS: ReadonlyArray<PlanePoint> = [
    { x: 148, y: 211 },
    { x: 474, y: 179 },
    { x: 528, y: 636 },
    { x: 211, y: 711 },
];
/** The lettering is laid out flat on a rectangle with the face's own proportions (about 330 × 484), in layout pixels. */
const SIGN_LAYOUT_WIDTH = 680;
const SIGN_LAYOUT_HEIGHT = 1000;
/** The flat layout's corners, clockwise from the top left, matching SIGN_FACE_CORNERS. */
const SIGN_LAYOUT_CORNERS: ReadonlyArray<PlanePoint> = [
    { x: 0, y: 0 }, { x: SIGN_LAYOUT_WIDTH, y: 0 }, { x: SIGN_LAYOUT_WIDTH, y: SIGN_LAYOUT_HEIGHT }, { x: 0, y: SIGN_LAYOUT_HEIGHT },
];
/** A pixel's centre lies half a pixel from its top-left corner. */
const PIXEL_CENTER_OFFSET = 0.5;
/** The key of the canvas texture the fitted lettering is drawn into. */
const SIGN_LETTERING_TEXTURE_KEY = "underconstruction-sign-lettering";
/** The sign lettering: a heavy condensed stack for the headline, a plain condensed one for the sub-line. */
const SIGN_HEADLINE_FONT_FAMILY = "\"Impact\", \"Haettenschweiler\", \"Arial Narrow Bold\", sans-serif";
const SIGN_SUBLINE_FONT_FAMILY = "\"Arial Narrow\", \"Helvetica Neue\", Arial, sans-serif";
const SIGN_TEXT_COLOR = "#111111";
/** Each line is measured at this font size, then drawn at the size that makes it fill its share of the width. */
const SIGN_MEASURE_FONT_SIZE_PIXELS = 100;
/** The sign's words, top to bottom: the two-line headline, then the sub-line split to fit the narrow face. */
const SIGN_HEADLINE_FIRST_LINE = "UNDER";
const SIGN_HEADLINE_SECOND_LINE = "CONSTRUCTION";
const SIGN_SUBLINE_FIRST_LINE = "Your game is";
const SIGN_SUBLINE_SECOND_LINE = "being built here";
/** One line of the sign: its words, font, the share of the flat layout's width it fills and where its centre sits. */
interface SignLine {
    /** The words on this line. */
    text: string;
    /** The CSS font family stack. */
    fontFamily: string;
    /** The CSS font weight. */
    fontWeight: string;
    /** How much of the layout's width the line fills, from 0 to 1. */
    widthShare: number;
    /** The line's centre down the layout, from 0 (top edge) to 1 (bottom edge). */
    centerShare: number;
}
/** The sign's lettering, centred on the face with even margins. */
const SIGN_LINES: ReadonlyArray<SignLine> = [
    { text: SIGN_HEADLINE_FIRST_LINE, fontFamily: SIGN_HEADLINE_FONT_FAMILY, fontWeight: "normal", widthShare: 0.56, centerShare: 0.33 },
    { text: SIGN_HEADLINE_SECOND_LINE, fontFamily: SIGN_HEADLINE_FONT_FAMILY, fontWeight: "normal", widthShare: 0.82, centerShare: 0.48 },
    { text: SIGN_SUBLINE_FIRST_LINE, fontFamily: SIGN_SUBLINE_FONT_FAMILY, fontWeight: "bold", widthShare: 0.48, centerShare: 0.63 },
    { text: SIGN_SUBLINE_SECOND_LINE, fontFamily: SIGN_SUBLINE_FONT_FAMILY, fontWeight: "bold", widthShare: 0.62, centerShare: 0.71 },
];

/**
 * Texture keys of the official codewrx logo, rasterised from its SVG: the white-letter original for dark surfaces and
 * a dark-letter variant (only the letters' fill differs; the orb is as drawn) for light ones.
 */
const LOGO_LIGHT_TEXTURE_KEY = "underconstruction-codewrx-logo";
const LOGO_DARK_TEXTURE_KEY = "underconstruction-codewrx-logo-dark";
/** The logo files behind each key, queued in `loadAssets`. */
const LOGO_FILES: ReadonlyArray<{ key: string; file: string }> = [
    { key: LOGO_LIGHT_TEXTURE_KEY, file: "codewrx-logo.svg" },
    { key: LOGO_DARK_TEXTURE_KEY, file: "codewrx-logo-dark.svg" },
];
/** The logo's SVG viewBox size, and how many raster pixels each viewBox unit gets (4× stays crisp at 3840 × 1080). */
const LOGO_VIEWBOX_WIDTH = 266;
const LOGO_VIEWBOX_HEIGHT = 77;
const LOGO_RASTER_SCALE = 4;
/** The logo artwork's drawn bounds inside the viewBox (letters, orb and its glow), measured without the empty margin. */
const LOGO_ARTWORK_LEFT = 7.75;
const LOGO_ARTWORK_TOP = 17.5;
const LOGO_ARTWORK_RIGHT = 257;
const LOGO_ARTWORK_BOTTOM = 57;
const LOGO_ARTWORK_WIDTH = LOGO_ARTWORK_RIGHT - LOGO_ARTWORK_LEFT;
const LOGO_ARTWORK_HEIGHT = LOGO_ARTWORK_BOTTOM - LOGO_ARTWORK_TOP;
/** A loaded image or a drawn canvas: anything a print is drawn from. */
type RasterSource = HTMLImageElement | HTMLCanvasElement;

/** A print canvas has this many pixels per pixel of the prop's own texture, so the print stays crisp when zoomed. */
const PRINT_RESOLUTION = 2;
/** Prints draw just above their prop. */
const PRINT_DEPTH_OFFSET = 0.25;
/** Empty pixels around a print's mapped logo, in the prop's own pixels, so its soft edges are never clipped. */
const PRINT_MARGIN = 4;
/** The logo artwork is resampled to this many times the print's pixel size before mapping, so sampling it stays smooth. */
const PRINT_ARTWORK_OVERSAMPLE = 1.5;
/** How many points along each edge of the logo are projected to find the print's bounds. */
const PRINT_OUTLINE_SAMPLES = 24;
/** The logo's centre, as a share of its width or height. */
const LOGO_CENTER_SHARE = 0.5;
/** A small step in level, used to measure how tall one level is on screen at the print's centre. */
const PRINT_LEVEL_STEP = 0.01;
/** Rec. 709 luma weights: how much red, green and blue add to perceived brightness. */
const LUMA_RED_WEIGHT = 0.2126;
const LUMA_GREEN_WEIGHT = 0.7152;
const LUMA_BLUE_WEIGHT = 0.0722;
/** The largest value of an 8-bit colour channel. */
const MAX_CHANNEL_VALUE = 255;

/**
 * The codewrx logo printed on a curved prop surface (as the Unity reference carries the Unity logo on its cans): wrapped
 * around the surface, cut to the surface's own pixels and shaded by the painted light under it.
 */
interface SurfacePrint {
    /** The key of the canvas texture the print is drawn into. */
    textureKey: string;
    /** The prop the print sits on. */
    placement: PropPlacement;
    /** Which logo raster is printed: the white- or dark-letter variant. */
    logoTextureKey: string;
    /** The fitted surface the logo wraps round. */
    surface: SurfaceLoft;
    /** Where round the surface the logo's centre sits, in degrees: 0 faces the camera, negative is toward the left. */
    centerAngleDegrees: number;
    /** Where down the surface the logo's centre sits, from 0 (the upper fitted line) to 1 (the lower one). */
    centerLevel: number;
    /** How far round the surface the logo reaches on each side of its centre, in degrees (90 would reach the sides). */
    wrapHalfAngleDegrees: number;
    /** How much a pixel of the prop's art belongs to the printed surface (0 to 1), from its colour channels (0 to 255). */
    matchSurface: (red: number, green: number, blue: number) => number;
    /** The luma (0 to 1) of the surface where it is fully lit: darker art shades the print, brighter art glosses it. */
    litLuminance: number;
    /** How strongly the surface's painted highlights shine over the print, from 0 (matte) to 1 (glossy). */
    glossStrength: number;
    /** The print's opacity, so the surface's grain shows through a little. */
    printAlpha: number;
}

/** The pixel-aligned rectangle around the sign's face, in the signboard texture's own pixels. */
interface FaceBounds {
    /** The rectangle's top-left corner. */
    left: number;
    top: number;
    /** The rectangle's size. */
    width: number;
    height: number;
}

/** The rectangle a print's canvas covers, in the prop texture's own pixels. */
interface PrintBounds {
    /** The rectangle's top-left corner. */
    left: number;
    top: number;
    /** The rectangle's size. */
    width: number;
    height: number;
}

/** How a logo lies on its surface: its centre and its extent round and down the surface. */
interface LogoPlacement {
    /** The logo's centre: angle in radians, and level. */
    centerAngle: number;
    centerLevel: number;
    /** The logo's full width round the surface, in radians, and its full height down it, in levels. */
    angleSpan: number;
    levelSpan: number;
}

/** The can's teal band: how much bluer than red a pixel is (the band's wire handle is grey, so it stays in front). */
const BAND_TEAL_MARGIN_START = 15;
const BAND_TEAL_MARGIN_FULL = 35;
/** The bucket's white plastic: a pixel's saturation (0 to 1); the shaded side is still nearly grey. */
const PLASTIC_SATURATION_FULL = 0.18;
const PLASTIC_SATURATION_NONE = 0.3;

// The fitted surfaces, in the prop textures' own pixels: ellipses fitted (least squares on sampled edge pixels, checked
// by drawing them over the art) to the painted latitude lines each print sits between.

/** The paint can's teal band: its top edge (front at y 374) and its rounder bottom edge (front at y 538). */
const PAINT_CAN_SURFACE: SurfaceLoft = {
    upper: { centerX: 180, centerY: 327, radiusX: 134, radiusY: 47, rotationDegrees: -3.5 },
    lower: { centerX: 180, centerY: 471, radiusX: 134, radiusY: 67, rotationDegrees: -1.5 },
};
/** The bucket's white body: the grey band's bottom edge (front at y 352) and the tapered base (front at y 528). */
const BUCKET_SURFACE: SurfaceLoft = {
    upper: { centerX: 494, centerY: 322, radiusX: 156, radiusY: 30, rotationDegrees: -3 },
    lower: { centerX: 492, centerY: 488, radiusX: 130, radiusY: 40, rotationDegrees: 0 },
};

/** Where the codewrx logo is printed. */
const SURFACE_PRINTS: ReadonlyArray<SurfacePrint> = [
    {
        // In the band's upper half, above where the wire handle crosses (level ≈ 0.58 at the front).
        textureKey: "underconstruction-print-paint-can", placement: PAINTCANS_PLACEMENT, logoTextureKey: LOGO_LIGHT_TEXTURE_KEY,
        surface: PAINT_CAN_SURFACE, centerAngleDegrees: 0, centerLevel: 0.27, wrapHalfAngleDegrees: 55,
        matchSurface: matchTealBand, litLuminance: 0.45, glossStrength: 0.4, printAlpha: 0.9,
    },
    {
        // Centred on the white body below the grey band.
        textureKey: "underconstruction-print-bucket", placement: PAINTCANS_PLACEMENT, logoTextureKey: LOGO_DARK_TEXTURE_KEY,
        surface: BUCKET_SURFACE, centerAngleDegrees: 0, centerLevel: 0.5, wrapHalfAngleDegrees: 50,
        matchSurface: matchWhitePlastic, litLuminance: 0.8, glossStrength: 0.3, printAlpha: 0.9,
    },
];

/** The media query of the visitor's "reduce motion" setting. */
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** The light shafts are drawn at this fraction of the design size (they are blurred, so detail is not needed). */
const LIGHT_SHAFT_TEXTURE_SCALE = 0.5;
/** The blur of the shafts' edges, in design pixels. */
const LIGHT_SHAFT_BLUR_PIXELS = 12;
/** The shafts' warm sunlight colour, as CSS "red, green, blue", and the shafts' overall opacity. */
const LIGHT_SHAFT_RGB = "255, 232, 190";
const LIGHT_SHAFT_ALPHA = 0.9;
/** The shafts hang in the air in front of the back props and behind the sign and workbench. */
const LIGHT_SHAFT_DEPTH = 35;
/**
 * Where, down a shaft (0 at its top, 1 at its foot), the light starts and is strongest. The shafts stay clear over
 * the bright sky and back wall (which they would only wash out) and show in the air over the darker floor.
 */
const LIGHT_SHAFT_FADE_IN_POSITION = 0.4;
const LIGHT_SHAFT_PEAK_POSITION = 0.68;
/** A shaft of sunlight through a gap in the back framing: four design-space corners and its brightness. */
interface LightShaft {
    /** The corners, clockwise from the top left, in design pixels. */
    corners: ReadonlyArray<{ x: number; y: number }>;
    /** The shaft's peak opacity, from 0 to 1. */
    strength: number;
}
/** The shafts follow the backplate's sunlit framing gaps and lean toward the front right, as the painted light does. */
const LIGHT_SHAFTS: ReadonlyArray<LightShaft> = [
    { corners: [{ x: 500, y: 200 }, { x: 600, y: 200 }, { x: 900, y: 1080 }, { x: 740, y: 1080 }], strength: 0.35 },
    { corners: [{ x: 660, y: 140 }, { x: 810, y: 140 }, { x: 1330, y: 1080 }, { x: 1060, y: 1080 }], strength: 0.6 },
    { corners: [{ x: 835, y: 140 }, { x: 935, y: 140 }, { x: 1560, y: 1080 }, { x: 1390, y: 1080 }], strength: 0.45 },
];

/** Dust motes drifting up through the shafts. */
const DUST_TEXTURE_SIZE = 16;
const DUST_MAX_ALIVE = 60;
const DUST_FREQUENCY_MILLISECONDS = 200;
const DUST_LIFESPAN_MIN_MILLISECONDS = 9000;
const DUST_LIFESPAN_MAX_MILLISECONDS = 15000;
/** Mote speeds, in design pixels per second: a slow upward drift with a little sideways wander. */
const DUST_SPEED_X_MIN = -6;
const DUST_SPEED_X_MAX = 8;
const DUST_SPEED_Y_MIN = -14;
const DUST_SPEED_Y_MAX = -3;
/** With reduced motion the motes stay, but move at this share of their speed. */
const DUST_REDUCED_MOTION_SPEED_FACTOR = 0.35;
/** Mote sizes, as a scale of the 16-pixel dot, and their brightest opacity mid-life. */
const DUST_SCALE_MIN = 0.2;
const DUST_SCALE_MAX = 0.55;
const DUST_PEAK_ALPHA = 0.75;
/** The motes float just in front of the shafts. */
const DUST_DEPTH = 36;
/** How much dust history is simulated before the first frame, so the shafts are already full when the splash lifts. */
const DUST_PREWARM_MILLISECONDS = 12000;

/** The lamp-face lens shape (drawn once, stretched to each lens), its corner radius and the opacity of its halo. */
const LAMP_FACE_TEXTURE_WIDTH = 64;
const LAMP_FACE_TEXTURE_HEIGHT = 52;
const LAMP_FACE_CORNER_RADIUS = 8;
const LAMP_FACE_ALPHA = 0.7;
const LAMP_FACE_GLOW_COLOR = 0xffe2a8;
const LAMP_FACE_GLOW_OUTER_STRENGTH = 0.9;
const LAMP_FACE_GLOW_INNER_STRENGTH = 0;
const LAMP_FACE_GLOW_SCALE = 1;
const LAMP_FACE_GLOW_QUALITY = 10;
const LAMP_FACE_GLOW_DISTANCE = 16;

/** Camera bloom: only the brightest highlights (the lamps, sunlit edges) bleed light. */
const BLOOM_THRESHOLD = 0.92;
const BLOOM_BLUR_RADIUS = 2;
const BLOOM_BLUR_STEPS = 4;
const BLOOM_BLUR_QUALITY = 1;
const BLOOM_BLEND_AMOUNT = 0.45;
/** The colour grade: a touch more contrast and saturation. */
const GRADE_CONTRAST = 0.08;
const GRADE_SATURATION = 0.12;
/** A subtle tilt-shift: the top sky and the near floor soften while the middle band (the workbench top) stays sharp. */
const TILT_SHIFT_RADIUS = 0.05;
const TILT_SHIFT_AMOUNT = 0;
const TILT_SHIFT_CONTRAST = 0;
const TILT_SHIFT_BLUR_X = 0;
const TILT_SHIFT_BLUR_Y = 1;
const TILT_SHIFT_STRENGTH = 1.5;
/**
 * The vignette darkens the corners. Phaser's vignette ramps from the centre as sin(distance / radius × π × strength),
 * so a radius past the corners (0.71) with a small strength gives a gentle ramp: about 25% darker in the corners.
 */
const VIGNETTE_CENTER = 0.5;
const VIGNETTE_RADIUS = 1;
const VIGNETTE_STRENGTH = 0.115;

/** The data of the overlay's `game:pause` message. */
type PauseRequest = { paused?: boolean };

/**
 * The template's static "Under Construction" stand-in: a painted building site (sky through the stud framing, a
 * half-painted teal wall, a workbench, a work light, lumber, paint cans and a sign) lit by Phaser's per-pixel lights
 * through normal maps derived from the art. It is a placeholder to replace with the real game: no player, no input
 * and no physics. It fills any viewport by cover-fitting the 1920 × 1080 design space, answers the overlay's
 * `demo:ping`, and pauses on `game:pause`. On Canvas it draws the same art unlit.
 */
export class UnderConstruction extends SceneController {
    /** True when the renderer is WebGL, so lights, normal maps and glows can run. */
    private isWebGL: boolean = false;
    /** True when the visitor asked for reduced motion: slower dust. */
    private isReducedMotion: boolean = false;
    /** The sign's lettering, redrawn at the sign's on-screen size whenever the canvas resizes; null until built. */
    private signLettering: Phaser.GameObjects.Image | null = null;
    /** The lettering texture's current pixels per signboard pixel; 0 before it is first drawn. */
    private signLetteringResolution: number = 0;
    /** Answers the overlay's `demo:ping`. */
    protected readonly pingHandler = (_data: MessageData, envelope: MessageEnvelope): void => {
        SceneManager.EventBus.Reply(envelope, { pong: true });
    };
    /** Pauses or resumes the scene (tweens, timers and particles) when the overlay asks. */
    private readonly pauseHandler = (data: MessageData): void => {
        const isPaused: boolean = (data as PauseRequest)?.paused === true;
        if (isPaused) this.scene.scene.pause();
        else this.scene.scene.resume();
    };
    /** Re-frames the camera, and redraws the sign's lettering at its new on-screen size, when the canvas changes size. */
    private readonly resizeHandler = (): void => {
        this.applyCoverView();
        this.refreshSignLettering();
    };

    /**
     * Creates the game mode on the host's `GameMode` container.
     * @param transform The container the game mode lives on.
     * @param scene The host scene (`ToolkitScene`).
     * @param properties Host-given properties.
     * @param alias The registered name.
     */
    constructor(transform: ToolkitNode, scene: Phaser.Scene, properties: ScriptComponentProperties = {}, alias: string = "UnderConstruction") {
        super(transform, scene, properties, alias);
        this.scenePrewarmDurationMs = SCENE_PREWARM_MILLISECONDS;
    }

    /**
     * Queues the scene's six painted images and the two codewrx logo variants (rasterised from SVG at
     * LOGO_RASTER_SCALE); the viewer shows the loader's progress on the splash.
     * @param load The scene's loader.
     * @param _data The navigation state's `auxiliaryData` (unused).
     */
    protected loadAssets(load: Phaser.Loader.LoaderPlugin, _data?: unknown): void {
        for (const art of ART_FILES) load.image(art.key, `${ART_FOLDER}/${art.file}`);
        const logoSize: { width: number; height: number } = { width: LOGO_VIEWBOX_WIDTH * LOGO_RASTER_SCALE, height: LOGO_VIEWBOX_HEIGHT * LOGO_RASTER_SCALE };
        for (const logo of LOGO_FILES) load.svg(logo.key, `${ART_FOLDER}/${logo.file}`, logoSize);
    }

    /**
     * Builds the scene: the backplate, the props with their shadows and codewrx prints, the sign's lettering and, on WebGL, the normal
     * maps and lights. Frames the camera and starts listening to the overlay and to resizes. Runs before the splash
     * lifts, so the one-time normal-map work causes no visible hitch.
     * @param _data The navigation state's `auxiliaryData` (unused).
     */
    protected async createScene(_data?: unknown): Promise<void> {
        this.isWebGL = this.scene.renderer.type === Phaser.WEBGL;
        this.isReducedMotion = window.matchMedia(REDUCED_MOTION_QUERY).matches;
        this.createShadowTextures();
        this.createAtmosphereTextures();
        this.createPrintTextures();
        if (this.isWebGL) this.createNormalMaps();
        const backplate: Phaser.GameObjects.Image = this.createBackplate();
        const props: Phaser.GameObjects.Image[] = PROP_PLACEMENTS.map((placement: PropPlacement) => this.createProp(placement));
        const prints: Phaser.GameObjects.Image[] = SURFACE_PRINTS.map((print: SurfacePrint) => this.createSurfacePrint(print));
        const signLettering: Phaser.GameObjects.Image = this.createSignLettering();
        this.createLightShafts();
        const dust: Phaser.GameObjects.Particles.ParticleEmitter = this.createDust();
        if (this.isWebGL) {
            this.createLighting([backplate, ...props, ...prints, signLettering], props, dust);
            this.createPostProcessing();
        }
        this.applyCoverView();
        this.scene.scale.on(Phaser.Scale.Events.RESIZE, this.resizeHandler);
        SceneManager.EventBus.OnMessage(DEMO_PING_MESSAGE, this.pingHandler);
        SceneManager.EventBus.OnMessage(GAME_PAUSE_MESSAGE, this.pauseHandler);
    }

    /** Stops answering the overlay and following resizes when the game mode goes. */
    protected destroy(): void {
        SceneManager.EventBus.RemoveHandler(DEMO_PING_MESSAGE, this.pingHandler);
        SceneManager.EventBus.RemoveHandler(GAME_PAUSE_MESSAGE, this.pauseHandler);
        this.scene.scale.off(Phaser.Scale.Events.RESIZE, this.resizeHandler);
        this.signLettering = null;
        this.signLetteringResolution = 0;
    }

    /** Zooms and centres the camera so the design space exactly covers the whole canvas. */
    private applyCoverView(): void {
        const view: CoverView = computeCoverView({ width: this.scene.scale.width, height: this.scene.scale.height });
        const camera: Phaser.Cameras.Scene2D.Camera = this.scene.cameras.main;
        camera.setZoom(view.zoom);
        camera.centerOn(view.centerX, view.centerY);
    }

    /**
     * Draws the backplate at exactly the design space's size, with its top-left corner at the origin.
     * @returns The backplate image.
     */
    private createBackplate(): Phaser.GameObjects.Image {
        const backplate: Phaser.GameObjects.Image = this.scene.add.image(0, 0, BACKPLATE_TEXTURE_KEY)
            .setOrigin(0, 0)
            .setDisplaySize(DESIGN_WIDTH, DESIGN_HEIGHT)
            .setDepth(BACKPLATE_DEPTH);
        return backplate;
    }

    /**
     * Places one prop from its layout entry, with contact shadows under its feet and a cast shadow along the floor.
     * @param placement Where the prop stands and how its shadows fall.
     * @returns The prop image.
     */
    private createProp(placement: PropPlacement): Phaser.GameObjects.Image {
        const prop: Phaser.GameObjects.Image = this.scene.add.image(placement.x, placement.y, placement.textureKey).setOrigin(0, 0);
        prop.setScale(placement.displayWidth / prop.width).setDepth(placement.depth);
        const shadowDepth: number = placement.depth + SHADOW_DEPTH_OFFSET;
        const cast: CastShadow = placement.castShadow;
        const castShadow: Phaser.GameObjects.Image = this.scene.add.image(placement.x + cast.footX * prop.scaleX, placement.y + cast.footY * prop.scaleY, CAST_SHADOW_TEXTURE_KEY)
            .setOrigin(CAST_SHADOW_ORIGIN_X, 0.5)
            .setDisplaySize(cast.length, cast.width)
            .setAngle(CAST_SHADOW_ANGLE_DEGREES)
            .setAlpha(CAST_SHADOW_ALPHA)
            .setDepth(shadowDepth);
        for (const contact of placement.contactShadows) {
            const contactShadow: Phaser.GameObjects.Image = this.scene.add.image(placement.x + contact.footX * prop.scaleX, placement.y + contact.footY * prop.scaleY, CONTACT_SHADOW_TEXTURE_KEY)
                .setDisplaySize(contact.width, contact.height)
                .setAlpha(CONTACT_SHADOW_ALPHA)
                .setDepth(shadowDepth);
        }
        return prop;
    }

    /**
     * Shows the sign's lettering: one image over the signboard, placed from the face's bounds in the signboard's own
     * pixels and just above it. Its texture holds one pixel per screen pixel, so the words are never resampled.
     * @returns The lettering image.
     */
    private createSignLettering(): Phaser.GameObjects.Image {
        const placement: PropPlacement = SIGNBOARD_PLACEMENT;
        const signScale: number = this.measureSignScale();
        const face: FaceBounds = measureSignFaceBounds();
        this.drawSignLetteringTexture(this.measureSignLetteringResolution());
        this.signLettering = this.scene.add.image(placement.x + face.left * signScale, placement.y + face.top * signScale, SIGN_LETTERING_TEXTURE_KEY)
            .setOrigin(0, 0)
            .setScale(signScale / this.signLetteringResolution)
            .setDepth(placement.depth + SIGN_TEXT_DEPTH_OFFSET);
        return this.signLettering;
    }

    /** Redraws the sign's lettering when the sign's size on screen has changed, and rescales it to match. */
    private refreshSignLettering(): void {
        if (this.signLettering == null) return;
        const resolution: number = this.measureSignLetteringResolution();
        if (resolution === this.signLetteringResolution) return;
        this.drawSignLetteringTexture(resolution);
        this.signLettering.setTexture(SIGN_LETTERING_TEXTURE_KEY).setScale(this.measureSignScale() / resolution);
    }

    /**
     * Draws the sign's lettering into its canvas texture, replacing any earlier one.
     * @param resolution The texture's pixels per signboard pixel.
     */
    private drawSignLetteringTexture(resolution: number): void {
        const textures: Phaser.Textures.TextureManager = this.scene.textures;
        if (textures.exists(SIGN_LETTERING_TEXTURE_KEY)) textures.remove(SIGN_LETTERING_TEXTURE_KEY);
        textures.addCanvas(SIGN_LETTERING_TEXTURE_KEY, drawSignLettering(resolution));
        this.signLetteringResolution = resolution;
    }

    /**
     * Measures how large the signboard is drawn.
     * @returns Design pixels per signboard texture pixel.
     */
    private measureSignScale(): number {
        return SIGNBOARD_PLACEMENT.displayWidth / this.scene.textures.getFrame(SIGNBOARD_PLACEMENT.textureKey).width;
    }

    /**
     * Measures the lettering resolution that puts one texture pixel on each screen pixel at the current cover zoom.
     * @returns Screen pixels per signboard texture pixel.
     */
    private measureSignLetteringResolution(): number {
        const view: CoverView = computeCoverView({ width: this.scene.scale.width, height: this.scene.scale.height });
        return this.measureSignScale() * view.zoom;
    }

    /**
     * Shows one codewrx print over its prop: placed from the prop's own pixels, scaled with the prop and one depth step
     * above it, so it stays glued to the surface at any viewport.
     * @param print Where the print sits on the prop.
     * @returns The print image.
     */
    private createSurfacePrint(print: SurfacePrint): Phaser.GameObjects.Image {
        const placement: PropPlacement = print.placement;
        const propScale: number = placement.displayWidth / this.scene.textures.getFrame(placement.textureKey).width;
        const bounds: PrintBounds = measurePrintBounds(print);
        const image: Phaser.GameObjects.Image = this.scene.add.image(placement.x + bounds.left * propScale, placement.y + bounds.top * propScale, print.textureKey)
            .setOrigin(0, 0)
            .setScale(propScale / PRINT_RESOLUTION)
            .setDepth(placement.depth + PRINT_DEPTH_OFFSET);
        return image;
    }

    /** Draws each codewrx print once into its canvas texture (skipped when it exists, as textures outlive a restart). */
    private createPrintTextures(): void {
        const textures: Phaser.Textures.TextureManager = this.scene.textures;
        for (const print of SURFACE_PRINTS) {
            if (textures.exists(print.textureKey)) continue;
            const logo: RasterSource = textures.get(print.logoTextureKey).getSourceImage() as RasterSource;
            const prop: RasterSource = textures.get(print.placement.textureKey).getSourceImage() as RasterSource;
            textures.addCanvas(print.textureKey, drawSurfacePrint(print, logo, prop));
        }
    }

    /** Draws the two soft shadow shapes once into canvas textures: a round contact shade and a long cast shade. */
    private createShadowTextures(): void {
        const textures: Phaser.Textures.TextureManager = this.scene.textures;
        if (!textures.exists(CONTACT_SHADOW_TEXTURE_KEY)) {
            textures.addCanvas(CONTACT_SHADOW_TEXTURE_KEY, this.drawContactShadow());
        }
        if (!textures.exists(CAST_SHADOW_TEXTURE_KEY)) {
            textures.addCanvas(CAST_SHADOW_TEXTURE_KEY, this.drawCastShadow());
        }
    }

    /**
     * Draws a round shade, black at the centre fading to clear at the rim; stretched into an ellipse where used.
     * @returns The canvas holding the shade.
     */
    private drawContactShadow(): HTMLCanvasElement {
        const size: number = CONTACT_SHADOW_TEXTURE_SIZE;
        const radius: number = size / 2;
        const canvas: HTMLCanvasElement = createCanvas(size, size);
        const context: CanvasRenderingContext2D = getCanvasContext(canvas);
        const gradient: CanvasGradient = context.createRadialGradient(radius, radius, 0, radius, radius, radius);
        gradient.addColorStop(0, "rgba(0, 0, 0, 1)");
        gradient.addColorStop(0.45, "rgba(0, 0, 0, 0.6)");
        gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
        context.fillStyle = gradient;
        context.fillRect(0, 0, size, size);
        return canvas;
    }

    /**
     * Draws a long, blurred shade that is darkest at its left end (the prop's foot) and fades out to the right.
     * @returns The canvas holding the shade.
     */
    private drawCastShadow(): HTMLCanvasElement {
        const width: number = CAST_SHADOW_TEXTURE_WIDTH;
        const height: number = CAST_SHADOW_TEXTURE_HEIGHT;
        const blur: number = CAST_SHADOW_BLUR_PIXELS;
        const canvas: HTMLCanvasElement = createCanvas(width, height);
        const context: CanvasRenderingContext2D = getCanvasContext(canvas);
        const gradient: CanvasGradient = context.createLinearGradient(blur, 0, width - blur, 0);
        gradient.addColorStop(0, "rgba(0, 0, 0, 1)");
        gradient.addColorStop(0.35, "rgba(0, 0, 0, 0.55)");
        gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
        context.filter = `blur(${blur}px)`;
        context.fillStyle = gradient;
        context.beginPath();
        context.ellipse(width / 2, height / 2, width / 2 - blur * 2, height / 2 - blur * 2, 0, 0, Math.PI * 2);
        context.fill();
        return canvas;
    }

    /** Derives a normal map for each painted texture once, and attaches it so the lights can shade the art. */
    private createNormalMaps(): void {
        for (const art of ART_FILES) {
            const strength: number = art.key === BACKPLATE_TEXTURE_KEY ? BACKPLATE_NORMAL_STRENGTH : PROP_NORMAL_STRENGTH;
            this.createNormalMap(art.key, strength);
        }
    }

    /**
     * Reads one texture's pixels, turns their brightness into a normal map and attaches it to the texture.
     * Skipped when the normal map already exists (the game's textures outlive a scene restart).
     * @param textureKey The painted texture.
     * @param strength How strongly brightness tilts the normals.
     */
    private createNormalMap(textureKey: string, strength: number): void {
        const textures: Phaser.Textures.TextureManager = this.scene.textures;
        const normalKey: string = `${textureKey}${NORMAL_MAP_KEY_SUFFIX}`;
        if (textures.exists(normalKey)) return;
        const texture: Phaser.Textures.Texture = textures.get(textureKey);
        const source: HTMLImageElement = texture.getSourceImage() as HTMLImageElement;
        const canvas: HTMLCanvasElement = createCanvas(source.width, source.height);
        const context: CanvasRenderingContext2D = getCanvasContext(canvas);
        context.drawImage(source, 0, 0);
        const imageData: ImageData = context.getImageData(0, 0, source.width, source.height);
        imageData.data.set(deriveNormalMap(imageData.data, source.width, source.height, strength));
        // A normal map needs no transparency; an opaque canvas also keeps edge normals from being premultiplied away.
        for (let i = ALPHA_OFFSET; i < imageData.data.length; i += BYTES_PER_PIXEL) imageData.data[i] = OPAQUE_ALPHA;
        context.putImageData(imageData, 0, 0);
        textures.addCanvas(normalKey, canvas);
        texture.setDataSource(canvas);
    }

    /**
     * Turns on Phaser's lights: a cool ambient fill, a warm sun behind the back framing, two halogen cones from the
     * work light, and glows on its lamp faces. WebGL only.
     * @param litImages Every image to light: the backplate, the props, and the codewrx prints and sign lettering (lit
     * with a flat normal, so they take the scene's light like the surface under them).
     * @param props The props, which also shade themselves.
     * @param dust The dust motes, lit so they shine brightest in the sun and the lamp cones.
     */
    private createLighting(litImages: Phaser.GameObjects.Image[], props: Phaser.GameObjects.Image[], dust: Phaser.GameObjects.Particles.ParticleEmitter): void {
        const lights: Phaser.GameObjects.LightsManager = this.scene.lights;
        lights.enable().setAmbientColor(AMBIENT_COLOR);
        lights.addLight(SUN_LIGHT_X, SUN_LIGHT_Y, SUN_LIGHT_RADIUS, SUN_LIGHT_COLOR, SUN_LIGHT_INTENSITY, SUN_LIGHT_HEIGHT);
        dust.setLighting(true);
        for (const image of litImages) image.setLighting(true);
        for (const prop of props) prop.setSelfShadow(true);
        this.createWorkLightLamps();
    }

    /** Adds a halogen cone, a soft PointLight glow and a filtered hot spot at each of the work light's two lamp faces. */
    private createWorkLightLamps(): void {
        const placement: PropPlacement = WORKLIGHT_PLACEMENT;
        const lampScale: number = placement.displayWidth / this.scene.textures.getFrame(placement.textureKey).width;
        const aim: number = Phaser.Math.DegToRad(WORK_LIGHT_AIM_DEGREES);
        const innerAngle: number = Phaser.Math.DegToRad(WORK_LIGHT_INNER_ANGLE_DEGREES);
        const outerAngle: number = Phaser.Math.DegToRad(WORK_LIGHT_OUTER_ANGLE_DEGREES);
        for (const face of LAMP_FACES) {
            const faceX: number = placement.x + face.x * lampScale;
            const faceY: number = placement.y + face.y * lampScale;
            this.scene.lights.addConeLight(faceX, faceY, WORK_LIGHT_RADIUS, WORK_LIGHT_COLOR, WORK_LIGHT_INTENSITY, aim, innerAngle, outerAngle, WORK_LIGHT_HEIGHT);
            this.scene.add.pointlight(faceX, faceY, LAMP_GLOW_COLOR, LAMP_GLOW_RADIUS, LAMP_GLOW_INTENSITY, LAMP_GLOW_ATTENUATION)
                .setDepth(placement.depth + LAMP_GLOW_DEPTH_OFFSET);
            this.createLampFace(faceX, faceY, face.width * lampScale, face.height * lampScale)
                .setDepth(placement.depth + LAMP_GLOW_DEPTH_OFFSET);
        }
    }

    /**
     * Adds a lens-shaped glow over one lamp face: a Glow filter in knockout mode draws only the halo around the lens,
     * so the painted lens shows through (padded so the halo is not clipped). WebGL only.
     * @param faceX The lens centre, in design pixels.
     * @param faceY The lens centre, in design pixels.
     * @param width The lens width, in design pixels.
     * @param height The lens height, in design pixels.
     * @returns The lens image that carries the glow.
     */
    private createLampFace(faceX: number, faceY: number, width: number, height: number): Phaser.GameObjects.Image {
        const lampFace: Phaser.GameObjects.Image = this.scene.add.image(faceX, faceY, LAMP_FACE_TEXTURE_KEY)
            .setDisplaySize(width, height)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setAlpha(LAMP_FACE_ALPHA);
        lampFace.enableFilters();
        lampFace.filters?.internal.addGlow(
            LAMP_FACE_GLOW_COLOR, LAMP_FACE_GLOW_OUTER_STRENGTH, LAMP_FACE_GLOW_INNER_STRENGTH, LAMP_FACE_GLOW_SCALE,
            true, LAMP_FACE_GLOW_QUALITY, LAMP_FACE_GLOW_DISTANCE,
        ).setPaddingOverride(null);
        return lampFace;
    }

    /** Adds the camera's post-processing: bloom, a colour grade, a subtle tilt-shift and a vignette. WebGL only. */
    private createPostProcessing(): void {
        const camera: Phaser.Cameras.Scene2D.Camera = this.scene.cameras.main;
        Phaser.Actions.AddEffectBloom(camera, {
            threshold: BLOOM_THRESHOLD,
            blurRadius: BLOOM_BLUR_RADIUS,
            blurSteps: BLOOM_BLUR_STEPS,
            blurQuality: BLOOM_BLUR_QUALITY,
            blendAmount: BLOOM_BLEND_AMOUNT,
        });
        const grade: Phaser.Filters.ColorMatrix = camera.filters.external.addColorMatrix();
        grade.colorMatrix.contrast(GRADE_CONTRAST).saturate(GRADE_SATURATION, true);
        camera.filters.external.addTiltShift(TILT_SHIFT_RADIUS, TILT_SHIFT_AMOUNT, TILT_SHIFT_CONTRAST, TILT_SHIFT_BLUR_X, TILT_SHIFT_BLUR_Y, TILT_SHIFT_STRENGTH);
        camera.filters.external.addVignette(VIGNETTE_CENTER, VIGNETTE_CENTER, VIGNETTE_RADIUS, VIGNETTE_STRENGTH);
    }

    /** Shows the light shafts drawn by `createAtmosphereTextures` as one additive image over the design space. */
    private createLightShafts(): void {
        const shafts: Phaser.GameObjects.Image = this.scene.add.image(0, 0, LIGHT_SHAFT_TEXTURE_KEY)
            .setOrigin(0, 0)
            .setDisplaySize(DESIGN_WIDTH, DESIGN_HEIGHT)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setAlpha(LIGHT_SHAFT_ALPHA)
            .setDepth(LIGHT_SHAFT_DEPTH);
    }

    /**
     * Starts the dust: about 60 motes at a time, born inside the light shafts, drifting slowly up. With reduced
     * motion they move more slowly. Pre-warmed so the shafts are already full on the first frame.
     * @returns The dust emitter.
     */
    private createDust(): Phaser.GameObjects.Particles.ParticleEmitter {
        const speedFactor: number = this.isReducedMotion ? DUST_REDUCED_MOTION_SPEED_FACTOR : 1;
        const shaftTriangles: Phaser.Geom.Triangle[] = LIGHT_SHAFTS.flatMap((shaft: LightShaft) => splitIntoTriangles(shaft.corners));
        const dust: Phaser.GameObjects.Particles.ParticleEmitter = this.scene.add.particles(0, 0, DUST_TEXTURE_KEY, {
            lifespan: { min: DUST_LIFESPAN_MIN_MILLISECONDS, max: DUST_LIFESPAN_MAX_MILLISECONDS },
            frequency: DUST_FREQUENCY_MILLISECONDS,
            quantity: 1,
            maxAliveParticles: DUST_MAX_ALIVE,
            speedX: { min: DUST_SPEED_X_MIN * speedFactor, max: DUST_SPEED_X_MAX * speedFactor },
            speedY: { min: DUST_SPEED_Y_MIN * speedFactor, max: DUST_SPEED_Y_MAX * speedFactor },
            scale: { min: DUST_SCALE_MIN, max: DUST_SCALE_MAX },
            alpha: { values: [0, DUST_PEAK_ALPHA, DUST_PEAK_ALPHA, 0] },
            blendMode: Phaser.BlendModes.ADD,
            advance: DUST_PREWARM_MILLISECONDS,
            emitZone: {
                type: "random",
                source: { getRandomPoint: (point: Phaser.Math.Vector2): void => { Phaser.Utils.Array.GetRandom(shaftTriangles).getRandomPoint(point); } },
            },
        });
        dust.setDepth(DUST_DEPTH);
        return dust;
    }

    /** Draws the atmosphere's textures once: the light shafts, a dust mote and a lamp-face lens. */
    private createAtmosphereTextures(): void {
        const textures: Phaser.Textures.TextureManager = this.scene.textures;
        if (!textures.exists(LIGHT_SHAFT_TEXTURE_KEY)) textures.addCanvas(LIGHT_SHAFT_TEXTURE_KEY, this.drawLightShafts());
        if (!textures.exists(DUST_TEXTURE_KEY)) textures.addCanvas(DUST_TEXTURE_KEY, drawSoftDot(DUST_TEXTURE_SIZE, "255, 255, 255"));
        if (!textures.exists(LAMP_FACE_TEXTURE_KEY)) textures.addCanvas(LAMP_FACE_TEXTURE_KEY, drawLampLens());
    }

    /**
     * Draws every light shaft, blurred, into one canvas at a fraction of the design size: each a quad filled with a
     * warm gradient that is clear near the framing, strongest in the air over the floor, and fades out at its foot.
     * @returns The canvas holding the shafts.
     */
    private drawLightShafts(): HTMLCanvasElement {
        const scale: number = LIGHT_SHAFT_TEXTURE_SCALE;
        const canvas: HTMLCanvasElement = createCanvas(DESIGN_WIDTH * scale, DESIGN_HEIGHT * scale);
        const context: CanvasRenderingContext2D = getCanvasContext(canvas);
        context.filter = `blur(${LIGHT_SHAFT_BLUR_PIXELS * scale}px)`;
        for (const shaft of LIGHT_SHAFTS) {
            const topY: number = Math.min(...shaft.corners.map((corner) => corner.y)) * scale;
            const bottomY: number = Math.max(...shaft.corners.map((corner) => corner.y)) * scale;
            const gradient: CanvasGradient = context.createLinearGradient(0, topY, 0, bottomY);
            gradient.addColorStop(LIGHT_SHAFT_FADE_IN_POSITION, `rgba(${LIGHT_SHAFT_RGB}, 0)`);
            gradient.addColorStop(LIGHT_SHAFT_PEAK_POSITION, `rgba(${LIGHT_SHAFT_RGB}, ${shaft.strength})`);
            gradient.addColorStop(1, `rgba(${LIGHT_SHAFT_RGB}, 0)`);
            context.fillStyle = gradient;
            context.beginPath();
            for (const corner of shaft.corners) context.lineTo(corner.x * scale, corner.y * scale);
            context.closePath();
            context.fill();
        }
        return canvas;
    }
}

/**
 * Works out how the logo lies on a print's surface. Its width round the surface is the arc it wraps; its height down
 * the surface keeps the logo's proportions, foreshortened as the camera looks down on the surface (the latitude
 * ellipse's radiusY / radiusX is the sine of the camera's elevation).
 * @param print The print.
 * @returns The logo's centre and extent on the surface.
 */
function placeLogoOnSurface(print: SurfacePrint): LogoPlacement {
    const centerAngle: number = Phaser.Math.DegToRad(print.centerAngleDegrees);
    const angleSpan: number = 2 * Phaser.Math.DegToRad(print.wrapHalfAngleDegrees);
    const latitude: LatitudeEllipse = interpolateLatitude(print.surface, print.centerLevel);
    const arcWidth: number = latitude.radiusX * angleSpan;
    const elevationSine: number = latitude.radiusY / latitude.radiusX;
    const screenHeight: number = (arcWidth * LOGO_ARTWORK_HEIGHT / LOGO_ARTWORK_WIDTH) * Math.sqrt(1 - elevationSine * elevationSine);
    const levelAbove: PlanePoint = projectSurfacePoint(print.surface, { angle: centerAngle, level: print.centerLevel });
    const levelBelow: PlanePoint = projectSurfacePoint(print.surface, { angle: centerAngle, level: print.centerLevel + PRINT_LEVEL_STEP });
    const pixelsPerLevel: number = Math.hypot(levelBelow.x - levelAbove.x, levelBelow.y - levelAbove.y) / PRINT_LEVEL_STEP;
    return { centerAngle, centerLevel: print.centerLevel, angleSpan, levelSpan: screenHeight / pixelsPerLevel };
}

/**
 * Measures the rectangle a print's canvas covers on its prop, by projecting points round the logo's outline.
 * @param print The print.
 * @returns The rectangle, in the prop texture's own pixels.
 */
function measurePrintBounds(print: SurfacePrint): PrintBounds {
    const logo: LogoPlacement = placeLogoOnSurface(print);
    const outline: PlanePoint[] = [];
    for (let i = 0; i <= PRINT_OUTLINE_SAMPLES; i++) {
        const share: number = i / PRINT_OUTLINE_SAMPLES;
        for (const across of [0, 1]) {
            outline.push(projectSurfacePoint(print.surface, logoToSurface(logo, share, across)));
            outline.push(projectSurfacePoint(print.surface, logoToSurface(logo, across, share)));
        }
    }
    const left: number = Math.floor(Math.min(...outline.map((point: PlanePoint) => point.x)) - PRINT_MARGIN);
    const top: number = Math.floor(Math.min(...outline.map((point: PlanePoint) => point.y)) - PRINT_MARGIN);
    const right: number = Math.ceil(Math.max(...outline.map((point: PlanePoint) => point.x)) + PRINT_MARGIN);
    const bottom: number = Math.ceil(Math.max(...outline.map((point: PlanePoint) => point.y)) + PRINT_MARGIN);
    return { left, top, width: right - left, height: bottom - top };
}

/**
 * Converts a position on the logo to a position on the surface.
 * @param logo How the logo lies on the surface.
 * @param u Across the logo, from 0 (left edge) to 1 (right edge).
 * @param v Down the logo, from 0 (top edge) to 1 (bottom edge).
 * @returns The point on the surface.
 */
function logoToSurface(logo: LogoPlacement, u: number, v: number): SurfacePosition {
    return { angle: logo.centerAngle + (u - LOGO_CENTER_SHARE) * logo.angleSpan, level: logo.centerLevel + (v - LOGO_CENTER_SHARE) * logo.levelSpan };
}

/**
 * Draws one codewrx print: the logo mapped onto the fitted surface, then cut to the surface and shaded by the prop's
 * painted light.
 * @param print Where and how the logo is printed.
 * @param logo The logo raster.
 * @param prop The prop's painted art.
 * @returns The canvas holding the print, PRINT_RESOLUTION pixels per prop pixel, covering `measurePrintBounds(print)`.
 */
function drawSurfacePrint(print: SurfacePrint, logo: RasterSource, prop: RasterSource): HTMLCanvasElement {
    const bounds: PrintBounds = measurePrintBounds(print);
    const canvas: HTMLCanvasElement = createCanvas(bounds.width * PRINT_RESOLUTION, bounds.height * PRINT_RESOLUTION);
    const placement: LogoPlacement = placeLogoOnSurface(print);
    const arcWidth: number = interpolateLatitude(print.surface, print.centerLevel).radiusX * placement.angleSpan;
    const artwork: HTMLCanvasElement = cropLogoArtwork(logo, arcWidth * PRINT_RESOLUTION * PRINT_ARTWORK_OVERSAMPLE);
    mapLogoOntoSurface(canvas, print, placement, bounds, artwork);
    shadePrintToSurface(canvas, print, bounds, prop);
    return canvas;
}

/**
 * Copies the logo's drawn artwork out of its raster, without the viewBox's empty margin, resampled to a width.
 * @param logo The logo raster (any size; its width is read against the viewBox).
 * @param width The artwork's width, in pixels; the height keeps its proportions.
 * @returns A canvas holding just the artwork.
 */
function cropLogoArtwork(logo: RasterSource, width: number): HTMLCanvasElement {
    const pixelsPerUnit: number = logo.width / LOGO_VIEWBOX_WIDTH;
    const artworkWidth: number = Math.round(width);
    const artworkHeight: number = Math.round((width * LOGO_ARTWORK_HEIGHT) / LOGO_ARTWORK_WIDTH);
    const canvas: HTMLCanvasElement = createCanvas(artworkWidth, artworkHeight);
    const context: CanvasRenderingContext2D = getCanvasContext(canvas);
    context.imageSmoothingQuality = "high";
    context.drawImage(logo, LOGO_ARTWORK_LEFT * pixelsPerUnit, LOGO_ARTWORK_TOP * pixelsPerUnit, LOGO_ARTWORK_WIDTH * pixelsPerUnit,
        LOGO_ARTWORK_HEIGHT * pixelsPerUnit, 0, 0, artworkWidth, artworkHeight);
    return canvas;
}

/**
 * Maps the logo onto the fitted surface by inverse mapping: every print pixel finds the surface point under it
 * (angle round, level down), converts that to a position on the logo and samples the artwork there. So the letters'
 * baselines follow the latitude ellipses, their uprights follow the surface's vertical lines, and they compress
 * toward the sides as the surface turns away; no separate tilt is applied.
 * @param canvas The print canvas, drawn into.
 * @param print The print.
 * @param logo How the logo lies on the surface.
 * @param bounds The rectangle the canvas covers on the prop.
 * @param artwork The logo artwork.
 */
function mapLogoOntoSurface(canvas: HTMLCanvasElement, print: SurfacePrint, logo: LogoPlacement, bounds: PrintBounds, artwork: HTMLCanvasElement): void {
    const context: CanvasRenderingContext2D = getCanvasContext(canvas);
    const artworkPixels: Uint8ClampedArray = getCanvasContext(artwork).getImageData(0, 0, artwork.width, artwork.height).data;
    const printImage: ImageData = context.createImageData(canvas.width, canvas.height);
    for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
            const onProp: PlanePoint = {
                x: bounds.left + (x + PIXEL_CENTER_OFFSET) / PRINT_RESOLUTION,
                y: bounds.top + (y + PIXEL_CENTER_OFFSET) / PRINT_RESOLUTION,
            };
            const onSurface: SurfacePosition | null = locateSurfacePoint(print.surface, onProp);
            if (onSurface === null) continue;
            const u: number = (onSurface.angle - logo.centerAngle) / logo.angleSpan + LOGO_CENTER_SHARE;
            const v: number = (onSurface.level - logo.centerLevel) / logo.levelSpan + LOGO_CENTER_SHARE;
            const artworkX: number = u * artwork.width - PIXEL_CENTER_OFFSET;
            const artworkY: number = v * artwork.height - PIXEL_CENTER_OFFSET;
            sampleColorBilinear(artworkPixels, artwork.width, artwork.height, artworkX, artworkY, printImage.data, (y * canvas.width + x) * BYTES_PER_PIXEL);
        }
    }
    context.putImageData(printImage, 0, 0);
}

/**
 * Reads an RGBA image's colour at a fractional position, blending the four nearest pixels weighted by their opacity
 * (so transparent pixels add no dark fringe); outside the image it is clear.
 * @param pixels The image's RGBA pixels.
 * @param width The image's width, in pixels.
 * @param height The image's height, in pixels.
 * @param x The position across, in pixels (pixel centres at whole numbers).
 * @param y The position down, in pixels.
 * @param output The RGBA pixels written to.
 * @param outputIndex The first byte of the output pixel.
 */
function sampleColorBilinear(pixels: Uint8ClampedArray, width: number, height: number, x: number, y: number, output: Uint8ClampedArray, outputIndex: number): void {
    const left: number = Math.floor(x);
    const top: number = Math.floor(y);
    const acrossShare: number = x - left;
    const downShare: number = y - top;
    const neighbours: ReadonlyArray<{ column: number; row: number; weight: number }> = [
        { column: left, row: top, weight: (1 - acrossShare) * (1 - downShare) },
        { column: left + 1, row: top, weight: acrossShare * (1 - downShare) },
        { column: left, row: top + 1, weight: (1 - acrossShare) * downShare },
        { column: left + 1, row: top + 1, weight: acrossShare * downShare },
    ];
    const colorSums: number[] = [0, 0, 0];
    let alphaSum: number = 0;
    for (const neighbour of neighbours) {
        if (neighbour.column < 0 || neighbour.row < 0 || neighbour.column >= width || neighbour.row >= height) continue;
        const index: number = (neighbour.row * width + neighbour.column) * BYTES_PER_PIXEL;
        const weightedAlpha: number = pixels[index + ALPHA_OFFSET] * neighbour.weight;
        for (let channel = 0; channel < ALPHA_OFFSET; channel++) colorSums[channel] += pixels[index + channel] * weightedAlpha;
        alphaSum += weightedAlpha;
    }
    if (alphaSum === 0) return;
    for (let channel = 0; channel < ALPHA_OFFSET; channel++) output[outputIndex + channel] = colorSums[channel] / alphaSum;
    output[outputIndex + ALPHA_OFFSET] = alphaSum;
}

/**
 * Cuts a print to its surface and shades it like the surface: each pixel keeps only as much opacity as the prop's
 * art under it belongs to the surface (so a handle crossing the print stays in front and the print never overhangs
 * the silhouette), is darkened where the painted surface is in shade, and lifted where it carries a highlight.
 * @param canvas The print canvas, changed in place.
 * @param print The print.
 * @param bounds The rectangle the canvas covers on the prop.
 * @param prop The prop's painted art.
 */
function shadePrintToSurface(canvas: HTMLCanvasElement, print: SurfacePrint, bounds: PrintBounds, prop: RasterSource): void {
    const surface: HTMLCanvasElement = createCanvas(canvas.width, canvas.height);
    const surfaceContext: CanvasRenderingContext2D = getCanvasContext(surface);
    surfaceContext.drawImage(prop, bounds.left, bounds.top, bounds.width, bounds.height, 0, 0, canvas.width, canvas.height);
    const surfacePixels: Uint8ClampedArray = surfaceContext.getImageData(0, 0, canvas.width, canvas.height).data;
    const context: CanvasRenderingContext2D = getCanvasContext(canvas);
    const printImage: ImageData = context.getImageData(0, 0, canvas.width, canvas.height);
    const printPixels: Uint8ClampedArray = printImage.data;
    for (let i = 0; i < printPixels.length; i += BYTES_PER_PIXEL) {
        if (printPixels[i + ALPHA_OFFSET] === 0) continue;
        shadePrintPixel(printPixels, surfacePixels, i, print);
    }
    context.putImageData(printImage, 0, 0);
}

/**
 * Shades one print pixel by the prop pixel under it (see `shadePrintToSurface`).
 * @param printPixels The print's RGBA pixels, changed in place.
 * @param surfacePixels The prop's RGBA pixels under the print, the same size.
 * @param index The pixel's first byte.
 * @param print The print.
 */
function shadePrintPixel(printPixels: Uint8ClampedArray, surfacePixels: Uint8ClampedArray, index: number, print: SurfacePrint): void {
    const red: number = surfacePixels[index];
    const green: number = surfacePixels[index + 1];
    const blue: number = surfacePixels[index + 2];
    const surfaceOpacity: number = surfacePixels[index + ALPHA_OFFSET] / MAX_CHANNEL_VALUE;
    const coverage: number = surfaceOpacity * print.matchSurface(red, green, blue);
    const luma: number = (LUMA_RED_WEIGHT * red + LUMA_GREEN_WEIGHT * green + LUMA_BLUE_WEIGHT * blue) / MAX_CHANNEL_VALUE;
    const shade: number = Math.min(1, luma / print.litLuminance);
    const gloss: number = print.glossStrength * Phaser.Math.SmoothStep(luma, print.litLuminance, 1);
    for (let channel = 0; channel < ALPHA_OFFSET; channel++) {
        const shaded: number = printPixels[index + channel] * shade;
        printPixels[index + channel] = shaded + (MAX_CHANNEL_VALUE - shaded) * gloss;
    }
    printPixels[index + ALPHA_OFFSET] *= coverage * print.printAlpha;
}

/**
 * How much a pixel belongs to the paint can's teal band (its grey wire handle and bare metal do not).
 * @param red The red channel, 0 to 255.
 * @param _green The green channel (unused: the band is told apart by blue over red).
 * @param blue The blue channel, 0 to 255.
 * @returns 0 (not the band) to 1 (the band).
 */
function matchTealBand(red: number, _green: number, blue: number): number {
    return Phaser.Math.SmoothStep(blue - red, BAND_TEAL_MARGIN_START, BAND_TEAL_MARGIN_FULL);
}

/**
 * How much a pixel belongs to the bucket's white plastic, lit or shaded: any nearly grey pixel.
 * @param red The red channel, 0 to 255.
 * @param green The green channel, 0 to 255.
 * @param blue The blue channel, 0 to 255.
 * @returns 0 (not the plastic) to 1 (the plastic).
 */
function matchWhitePlastic(red: number, green: number, blue: number): number {
    const brightest: number = Math.max(red, green, blue);
    if (brightest === 0) return 0;
    const saturation: number = (brightest - Math.min(red, green, blue)) / brightest;
    return 1 - Phaser.Math.SmoothStep(saturation, PLASTIC_SATURATION_FULL, PLASTIC_SATURATION_NONE);
}

/**
 * Measures the pixel-aligned rectangle around the sign's face corners.
 * @returns The rectangle, in the signboard texture's own pixels.
 */
function measureSignFaceBounds(): FaceBounds {
    const left: number = Math.floor(Math.min(...SIGN_FACE_CORNERS.map((corner: PlanePoint) => corner.x)));
    const top: number = Math.floor(Math.min(...SIGN_FACE_CORNERS.map((corner: PlanePoint) => corner.y)));
    const right: number = Math.ceil(Math.max(...SIGN_FACE_CORNERS.map((corner: PlanePoint) => corner.x)));
    const bottom: number = Math.ceil(Math.max(...SIGN_FACE_CORNERS.map((corner: PlanePoint) => corner.y)));
    return { left, top, width: right - left, height: bottom - top };
}

/**
 * Draws the sign's lettering fitted to its face. Each line is laid out on a flat rectangle with the face's proportions,
 * centred and sized to fill its share of the width, then drawn as vector text through the face's projective fit,
 * matched at the line's centre by an affine map: so every line runs along the face, the block leans with the face's
 * sides, and the canvas renders the glyphs crisply at the final size instead of resampling pixels.
 * @param resolution The canvas's pixels per signboard pixel.
 * @returns The canvas holding the lettering, covering `measureSignFaceBounds()`.
 */
function drawSignLettering(resolution: number): HTMLCanvasElement {
    const face: FaceBounds = measureSignFaceBounds();
    const canvas: HTMLCanvasElement = createCanvas(Math.ceil(face.width * resolution), Math.ceil(face.height * resolution));
    const context: CanvasRenderingContext2D = getCanvasContext(canvas);
    const faceCornersOnCanvas: PlanePoint[] = SIGN_FACE_CORNERS.map((corner: PlanePoint) => ({
        x: (corner.x - face.left) * resolution,
        y: (corner.y - face.top) * resolution,
    }));
    const layoutToCanvas: number[] = computeHomography(SIGN_LAYOUT_CORNERS, faceCornersOnCanvas);
    context.fillStyle = SIGN_TEXT_COLOR;
    context.textAlign = "center";
    context.textBaseline = "middle";
    for (const line of SIGN_LINES) {
        const lineCenter: PlanePoint = { x: SIGN_LAYOUT_WIDTH / 2, y: line.centerShare * SIGN_LAYOUT_HEIGHT };
        const lineToCanvas: PlaneAffine = computeLocalAffine(layoutToCanvas, lineCenter);
        context.font = `${line.fontWeight} ${SIGN_MEASURE_FONT_SIZE_PIXELS}px ${line.fontFamily}`;
        const measuredWidth: number = context.measureText(line.text).width;
        const fontSize: number = (SIGN_MEASURE_FONT_SIZE_PIXELS * line.widthShare * SIGN_LAYOUT_WIDTH) / measuredWidth;
        context.font = `${line.fontWeight} ${fontSize}px ${line.fontFamily}`;
        context.setTransform(lineToCanvas);
        context.fillText(line.text, lineCenter.x, lineCenter.y);
    }
    return canvas;
}

/**
 * Creates an off-screen canvas of the given size.
 * @param width The width, in pixels.
 * @param height The height, in pixels.
 * @returns The new canvas.
 */
function createCanvas(width: number, height: number): HTMLCanvasElement {
    const canvas: HTMLCanvasElement = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

/**
 * Gets a canvas's 2D context, set up for reading pixels back.
 * @param canvas The canvas.
 * @returns Its 2D context.
 * @throws When the browser cannot create a 2D context.
 */
function getCanvasContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
    const context: CanvasRenderingContext2D | null = canvas.getContext("2d", { willReadFrequently: true });
    if (context == null) throw new Error("UnderConstruction: the browser could not create a 2D canvas context.");
    return context;
}

/**
 * Draws a round soft dot, opaque at the centre and clear at the rim.
 * @param size The canvas's width and height, in pixels.
 * @param rgb The dot's colour, as CSS "red, green, blue".
 * @returns The canvas holding the dot.
 */
function drawSoftDot(size: number, rgb: string): HTMLCanvasElement {
    const radius: number = size / 2;
    const canvas: HTMLCanvasElement = createCanvas(size, size);
    const context: CanvasRenderingContext2D = getCanvasContext(canvas);
    const gradient: CanvasGradient = context.createRadialGradient(radius, radius, 0, radius, radius, radius);
    gradient.addColorStop(0, `rgba(${rgb}, 1)`);
    gradient.addColorStop(0.4, `rgba(${rgb}, 0.5)`);
    gradient.addColorStop(1, `rgba(${rgb}, 0)`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
    return canvas;
}

/**
 * Draws the lamp-face lens shape: a warm-white rounded rectangle that carries the lamp's Glow filter.
 * @returns The canvas holding the lens.
 */
function drawLampLens(): HTMLCanvasElement {
    const canvas: HTMLCanvasElement = createCanvas(LAMP_FACE_TEXTURE_WIDTH, LAMP_FACE_TEXTURE_HEIGHT);
    const context: CanvasRenderingContext2D = getCanvasContext(canvas);
    context.fillStyle = "rgb(255, 244, 220)";
    context.beginPath();
    context.roundRect(0, 0, LAMP_FACE_TEXTURE_WIDTH, LAMP_FACE_TEXTURE_HEIGHT, LAMP_FACE_CORNER_RADIUS);
    context.fill();
    return canvas;
}

/**
 * Splits a four-cornered shape into two triangles, so a random point can be picked inside it.
 * @param corners The four corners, in order around the shape.
 * @returns The two triangles.
 */
function splitIntoTriangles(corners: ReadonlyArray<{ x: number; y: number }>): Phaser.Geom.Triangle[] {
    const [first, second, third, fourth] = corners;
    return [
        new Phaser.Geom.Triangle(first.x, first.y, second.x, second.y, third.x, third.y),
        new Phaser.Geom.Triangle(first.x, first.y, third.x, third.y, fourth.x, fourth.y),
    ];
}

SceneManager.RegisterClass("UnderConstruction", UnderConstruction);
