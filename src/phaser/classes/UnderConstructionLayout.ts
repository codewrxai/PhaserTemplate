/**
 * The renderer-free logic of the Under Construction scene: how the backplate covers any viewport, how painted art
 * becomes a normal map for Phaser's lights, the projective fit
 * that lays flat lettering onto the sign's face seen in perspective, and the fitted surface model that wraps prints
 * round the props' curved surfaces. It imports nothing
 * from Phaser or the toolkit (and uses only erasable TypeScript syntax), so Node can test it directly.
 */

/** The width and height, in pixels, of the scene's design space: the backplate's own size in the world. */
export const DESIGN_WIDTH = 1920;
export const DESIGN_HEIGHT = 1080;
/**
 * The design-space x the camera centres on in a portrait viewport: the middle of the workbench, the scene's hero, as
 * `UnderConstruction` places it (its visible part spans about x 0–744).
 */
export const PORTRAIT_FOCUS_X = 360;


/** Rec. 709 luminance weights of the red, green and blue channels: how bright each looks to the eye. */
const LUMINANCE_RED_WEIGHT = 0.2126;
const LUMINANCE_GREEN_WEIGHT = 0.7152;
const LUMINANCE_BLUE_WEIGHT = 0.0722;
/** The largest value of an 8-bit colour channel. */
const MAX_CHANNEL_VALUE = 255;
/** RGBA: the number of bytes per pixel, and each channel's offset within a pixel. */
const BYTES_PER_PIXEL = 4;
const RED_OFFSET = 0;
const GREEN_OFFSET = 1;
const BLUE_OFFSET = 2;
const ALPHA_OFFSET = 3;
/** The flat tangent-space normal (0, 0, 1), encoded as RGB bytes. */
const FLAT_NORMAL_RED = 128;
const FLAT_NORMAL_GREEN = 128;
const FLAT_NORMAL_BLUE = 255;

/** The size of the visible canvas, in CSS pixels. */
export interface ViewportSize {
    /** Width, in pixels; greater than 0. */
    width: number;
    /** Height, in pixels; greater than 0. */
    height: number;
}

/** Where the camera looks and how far it zooms so the design space covers the whole viewport. */
export interface CoverView {
    /** Camera zoom; at least the larger of the two viewport-to-design ratios. */
    zoom: number;
    /** The design-space point the camera centres on, in pixels. */
    centerX: number;
    centerY: number;
}

/**
 * Fits the design space over the viewport with no empty edge (cover, never contain), centred on the scene, or on
 * the workbench in a portrait viewport, and clamped so the camera never shows past the backplate.
 * @param viewport The canvas size, in pixels.
 * @returns The camera zoom and centre, in design-space pixels.
 */
export function computeCoverView(viewport: ViewportSize): CoverView {
    const zoom: number = Math.max(viewport.width / DESIGN_WIDTH, viewport.height / DESIGN_HEIGHT);
    const visibleHalfWidth: number = viewport.width / zoom / 2;
    const visibleHalfHeight: number = viewport.height / zoom / 2;
    const isPortrait: boolean = viewport.width < viewport.height;
    const preferredCenterX: number = isPortrait ? PORTRAIT_FOCUS_X : DESIGN_WIDTH / 2;
    const centerX: number = clampCenter(preferredCenterX, visibleHalfWidth, DESIGN_WIDTH);
    const centerY: number = clampCenter(DESIGN_HEIGHT / 2, visibleHalfHeight, DESIGN_HEIGHT);
    return { zoom, centerX, centerY };
}

/**
 * Builds a tangent-space normal map from a texture's brightness, so painted art can be lit by Phaser's lights.
 * Brighter pixels read as raised. Fully transparent pixels get the flat normal (128, 128, 255).
 * Green points up the image (the OpenGL convention Phaser's lighting uses, with y up), so a slope that brightens
 * downward tilts its normal up: G above 128.
 * @param pixels The source RGBA bytes, row by row (`ImageData.data`).
 * @param width The source width, in pixels.
 * @param height The source height, in pixels.
 * @param strength How strongly brightness changes tilt the normal; 1 is subtle, 4 is pronounced.
 * @returns New RGBA bytes of the same size: the normal in RGB, the source alpha in A.
 */
export function deriveNormalMap(pixels: Uint8ClampedArray, width: number, height: number, strength: number): Uint8ClampedArray {
    const luminance: Float32Array = computeLuminance(pixels, width, height);
    const normals: Uint8ClampedArray = new Uint8ClampedArray(width * height * BYTES_PER_PIXEL);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            writeNormalPixel(pixels, luminance, normals, width, height, x, y, strength);
        }
    }
    return normals;
}

/**
 * Keeps a camera centre far enough from both edges of one design axis that the visible span stays inside it.
 * When the visible span is wider than the axis (never under cover-fit), it centres on the axis instead.
 * @param preferredCenter The centre the camera would like, in design pixels.
 * @param visibleHalfSpan Half the visible span along the axis, in design pixels.
 * @param designSpan The design space's length along the axis, in pixels.
 * @returns The clamped centre, in design pixels.
 */
function clampCenter(preferredCenter: number, visibleHalfSpan: number, designSpan: number): number {
    const lowestCenter: number = visibleHalfSpan;
    const highestCenter: number = designSpan - visibleHalfSpan;
    if (lowestCenter >= highestCenter) return designSpan / 2;
    return Math.min(Math.max(preferredCenter, lowestCenter), highestCenter);
}

/**
 * Converts every pixel to its luminance, from 0 (black) to 1 (white), so the Sobel pass reads one number per pixel.
 * @param pixels The source RGBA bytes, row by row.
 * @param width The source width, in pixels.
 * @param height The source height, in pixels.
 * @returns One luminance value per pixel, row by row.
 */
function computeLuminance(pixels: Uint8ClampedArray, width: number, height: number): Float32Array {
    const pixelCount: number = width * height;
    const luminance: Float32Array = new Float32Array(pixelCount);
    for (let i = 0; i < pixelCount; i++) {
        const byteIndex: number = i * BYTES_PER_PIXEL;
        const weightedSum: number =
            LUMINANCE_RED_WEIGHT * pixels[byteIndex + RED_OFFSET] +
            LUMINANCE_GREEN_WEIGHT * pixels[byteIndex + GREEN_OFFSET] +
            LUMINANCE_BLUE_WEIGHT * pixels[byteIndex + BLUE_OFFSET];
        luminance[i] = weightedSum / MAX_CHANNEL_VALUE;
    }
    return luminance;
}

/**
 * Writes one pixel of the normal map: the flat normal for a transparent pixel, otherwise the normal tilted away from
 * the brightness slope measured by a 3×3 Sobel filter. The source alpha is copied through.
 * @param pixels The source RGBA bytes, row by row.
 * @param luminance The source luminance, one value per pixel, from 0 to 1.
 * @param normals The output RGBA bytes, written in place.
 * @param width The image width, in pixels.
 * @param height The image height, in pixels.
 * @param x The pixel's column.
 * @param y The pixel's row.
 * @param strength How strongly the brightness slope tilts the normal.
 */
function writeNormalPixel(
    pixels: Uint8ClampedArray,
    luminance: Float32Array,
    normals: Uint8ClampedArray,
    width: number,
    height: number,
    x: number,
    y: number,
    strength: number,
): void {
    const byteIndex: number = (y * width + x) * BYTES_PER_PIXEL;
    const alpha: number = pixels[byteIndex + ALPHA_OFFSET];
    normals[byteIndex + ALPHA_OFFSET] = alpha;
    if (alpha === 0) {
        normals[byteIndex + RED_OFFSET] = FLAT_NORMAL_RED;
        normals[byteIndex + GREEN_OFFSET] = FLAT_NORMAL_GREEN;
        normals[byteIndex + BLUE_OFFSET] = FLAT_NORMAL_BLUE;
        return;
    }

    // Out-of-range neighbours repeat the nearest edge pixel, so borders get no false slope.
    const left: number = Math.max(x - 1, 0);
    const right: number = Math.min(x + 1, width - 1);
    const above: number = Math.max(y - 1, 0);
    const below: number = Math.min(y + 1, height - 1);
    const sample = (column: number, row: number): number => luminance[row * width + column];

    const topLeft: number = sample(left, above);
    const top: number = sample(x, above);
    const topRight: number = sample(right, above);
    const middleLeft: number = sample(left, y);
    const middleRight: number = sample(right, y);
    const bottomLeft: number = sample(left, below);
    const bottom: number = sample(x, below);
    const bottomRight: number = sample(right, below);

    const slopeX: number = topRight + 2 * middleRight + bottomRight - (topLeft + 2 * middleLeft + bottomLeft);
    const slopeY: number = bottomLeft + 2 * bottom + bottomRight - (topLeft + 2 * top + topRight);

    const normalX: number = -slopeX * strength;
    // Image rows run downward but Phaser lights in y-up space, so the vertical slope keeps its sign (green up).
    const normalY: number = slopeY * strength;
    const normalLength: number = Math.hypot(normalX, normalY, 1);
    normals[byteIndex + RED_OFFSET] = encodeNormalComponent(normalX / normalLength);
    normals[byteIndex + GREEN_OFFSET] = encodeNormalComponent(normalY / normalLength);
    normals[byteIndex + BLUE_OFFSET] = encodeNormalComponent(1 / normalLength);
}

/**
 * Maps one unit-normal component from -1…1 to a colour byte, rounded so the flat normal encodes as exactly 128.
 * @param component The normal component, from -1 to 1.
 * @returns The encoded byte, from 0 to 255.
 */
function encodeNormalComponent(component: number): number {
    return Math.round((component * 0.5 + 0.5) * MAX_CHANNEL_VALUE);
}

/** A point on a plane, in pixels. */
export interface PlanePoint {
    /** Horizontal position. */
    x: number;
    /** Vertical position (down is positive, as in images). */
    y: number;
}

/** A homography is fitted to exactly four corner pairs. */
const CORNER_COUNT = 4;
/** The number of unknowns in a homography: its nine entries less the last one, fixed at 1. */
const HOMOGRAPHY_UNKNOWNS = 8;
/** A pivot smaller than this means the corners are degenerate (three of them on one line). */
const SINGULAR_PIVOT = 1e-12;

/**
 * Fits the projective transform (homography) that maps four points exactly onto four others: for example a flat
 * rectangle of lettering onto a sign face seen in perspective, whose edges a rotation or shear alone cannot follow.
 * Straight lines stay straight, and every line of the rectangle lands on the matching line between the target edges.
 * @param from The four source corners, in order around the shape.
 * @param to The four target corners, in the same order.
 * @returns The 3 × 3 matrix as nine numbers in row order, last entry 1; apply it with `applyHomography`.
 * @throws When three source corners lie on one line, so no transform is determined.
 * @example
 * const toFace = computeHomography(rectangleCorners, faceCorners);
 * const onFace = applyHomography(toFace, { x: 10, y: 20 });
 */
export function computeHomography(from: ReadonlyArray<PlanePoint>, to: ReadonlyArray<PlanePoint>): number[] {
    const rows: number[][] = [];
    for (let i = 0; i < CORNER_COUNT; i++) {
        const source: PlanePoint = from[i];
        const target: PlanePoint = to[i];
        rows.push([source.x, source.y, 1, 0, 0, 0, -source.x * target.x, -source.y * target.x, target.x]);
        rows.push([0, 0, 0, source.x, source.y, 1, -source.x * target.y, -source.y * target.y, target.y]);
    }
    return [...solveLinearSystem(rows), 1];
}

/**
 * Maps a point through a homography.
 * @param homography The nine entries from `computeHomography`.
 * @param point The point to map.
 * @returns The mapped point.
 */
export function applyHomography(homography: ReadonlyArray<number>, point: PlanePoint): PlanePoint {
    const [a, b, c, d, e, f, g, h, i] = homography;
    const weight: number = g * point.x + h * point.y + i;
    return { x: (a * point.x + b * point.y + c) / weight, y: (d * point.x + e * point.y + f) / weight };
}

/** An affine map in the order a canvas's `setTransform` takes it: (x, y) → (a·x + c·y + e, b·x + d·y + f). */
export interface PlaneAffine {
    /** How far the mapped point moves across, and down, per unit across. */
    a: number;
    b: number;
    /** How far the mapped point moves across, and down, per unit down. */
    c: number;
    d: number;
    /** Where the origin lands. */
    e: number;
    f: number;
}

/**
 * The affine map that matches a homography at one point: the same position there, and the same stretch, turn and
 * lean around it (the homography's first-order expansion). Over a small region, such as one line of lettering, it
 * stands in for the homography, so a canvas can draw crisp vector text through `setTransform` instead of resampling
 * pixels.
 * @param homography The nine entries from `computeHomography`.
 * @param point Where the two maps agree.
 * @returns The matching affine map.
 */
export function computeLocalAffine(homography: ReadonlyArray<number>, point: PlanePoint): PlaneAffine {
    const [xFromX, xFromY, , yFromX, yFromY, , weightFromX, weightFromY, weightOffset] = homography;
    const weight: number = weightFromX * point.x + weightFromY * point.y + weightOffset;
    const mapped: PlanePoint = applyHomography(homography, point);
    // The quotient rule on X = (xFromX·x + xFromY·y + xOffset) / weight, and the same for Y.
    const a: number = (xFromX - mapped.x * weightFromX) / weight;
    const b: number = (yFromX - mapped.y * weightFromX) / weight;
    const c: number = (xFromY - mapped.x * weightFromY) / weight;
    const d: number = (yFromY - mapped.y * weightFromY) / weight;
    return { a, b, c, d, e: mapped.x - a * point.x - c * point.y, f: mapped.y - b * point.x - d * point.y };
}

/**
 * Solves the homography's eight linear equations by Gaussian elimination with partial pivoting.
 * @param rows Eight rows of eight coefficients followed by the right-hand side; changed in place.
 * @returns The eight unknowns.
 * @throws When the system is singular.
 */
function solveLinearSystem(rows: number[][]): number[] {
    const size: number = HOMOGRAPHY_UNKNOWNS;
    for (let column = 0; column < size; column++) {
        let pivotRow: number = column;
        for (let row = column + 1; row < size; row++) {
            if (Math.abs(rows[row][column]) > Math.abs(rows[pivotRow][column])) pivotRow = row;
        }
        if (Math.abs(rows[pivotRow][column]) < SINGULAR_PIVOT) throw new Error("computeHomography: three corners lie on one line.");
        [rows[column], rows[pivotRow]] = [rows[pivotRow], rows[column]];
        for (let row = column + 1; row < size; row++) {
            const factor: number = rows[row][column] / rows[column][column];
            for (let k = column; k <= size; k++) rows[row][k] -= factor * rows[column][k];
        }
    }
    const unknowns: number[] = new Array<number>(size).fill(0);
    for (let row = size - 1; row >= 0; row--) {
        let sum: number = rows[row][size];
        for (let k = row + 1; k < size; k++) sum -= rows[row][k] * unknowns[k];
        unknowns[row] = sum / rows[row][row];
    }
    return unknowns;
}

/**
 * A latitude line of a round prop (a can's band edge, a bucket's rim, a ring round a hard hat's dome) as the camera
 * sees it: an ellipse, in the prop texture's own pixels.
 */
export interface LatitudeEllipse {
    /** The ellipse's centre. */
    centerX: number;
    centerY: number;
    /** Its half-width along its long axis: the surface's radius at this height, as seen. */
    radiusX: number;
    /** Its half-height along its short axis: the radius foreshortened by the camera's elevation (radiusY / radiusX = sin(elevation)). */
    radiusY: number;
    /** The turn of its long axis on screen, in degrees (negative is anticlockwise: the right end higher). */
    rotationDegrees: number;
}

/**
 * A curved prop surface fitted between two painted latitude lines. Every line in between is the ellipse interpolated
 * between them, so the surface follows the art's own perspective (lower lines are rounder) and the vertical
 * lines of the surface run from one ellipse to the other.
 */
export interface SurfaceLoft {
    /** The upper latitude line (level 0). */
    upper: LatitudeEllipse;
    /** The lower latitude line (level 1). */
    lower: LatitudeEllipse;
}

/** A point on a fitted surface. */
export interface SurfacePosition {
    /** How far round the surface, in radians: 0 faces the camera, negative is toward the left, ±π/2 is the silhouette. */
    angle: number;
    /** How far down, from 0 (the upper line) to 1 (the lower line); values outside extend the surface. */
    level: number;
}

/** The levels `locateSurfacePoint` searches between, and how many times it halves the search. */
const LEVEL_SEARCH_MIN = -2;
const LEVEL_SEARCH_MAX = 3;
const LEVEL_SEARCH_STEPS = 30;
/** Radians per degree. */
const RADIANS_PER_DEGREE = Math.PI / 180;

/**
 * Returns the latitude line at a level of a surface, interpolated between its two fitted lines.
 * @param surface The fitted surface.
 * @param level From 0 (the upper line) to 1 (the lower line).
 * @returns The latitude ellipse.
 */
export function interpolateLatitude(surface: SurfaceLoft, level: number): LatitudeEllipse {
    const blend = (upperValue: number, lowerValue: number): number => upperValue + (lowerValue - upperValue) * level;
    const { upper, lower } = surface;
    return {
        centerX: blend(upper.centerX, lower.centerX),
        centerY: blend(upper.centerY, lower.centerY),
        radiusX: blend(upper.radiusX, lower.radiusX),
        radiusY: blend(upper.radiusY, lower.radiusY),
        rotationDegrees: blend(upper.rotationDegrees, lower.rotationDegrees),
    };
}

/**
 * Projects a point of a surface to the screen: the point at its angle round the latitude ellipse at its level.
 * @param surface The fitted surface.
 * @param position The point on the surface.
 * @returns The point, in the prop texture's own pixels.
 */
export function projectSurfacePoint(surface: SurfaceLoft, position: SurfacePosition): PlanePoint {
    const latitude: LatitudeEllipse = interpolateLatitude(surface, position.level);
    const rotation: number = latitude.rotationDegrees * RADIANS_PER_DEGREE;
    const alongMajor: number = latitude.radiusX * Math.sin(position.angle);
    const alongMinor: number = latitude.radiusY * Math.cos(position.angle);
    return {
        x: latitude.centerX + alongMajor * Math.cos(rotation) - alongMinor * Math.sin(rotation),
        y: latitude.centerY + alongMajor * Math.sin(rotation) + alongMinor * Math.cos(rotation),
    };
}

/**
 * Finds which point of a surface's camera-facing side lies under a screen point (the inverse of `projectSurfacePoint`).
 * The level is found by bisection: lower levels sit lower on screen.
 * @param surface The fitted surface.
 * @param point The screen point, in the prop texture's own pixels.
 * @returns The point on the surface, or null when the screen point is past the surface's sides.
 */
export function locateSurfacePoint(surface: SurfaceLoft, point: PlanePoint): SurfacePosition | null {
    let low: number = LEVEL_SEARCH_MIN;
    let high: number = LEVEL_SEARCH_MAX;
    for (let step = 0; step < LEVEL_SEARCH_STEPS; step++) {
        const middle: number = (low + high) / 2;
        if (measureFrontOffset(surface, point, middle) > 0) low = middle;
        else high = middle;
    }
    const level: number = (low + high) / 2;
    const across: number = measureAcrossShare(surface, point, level);
    if (Math.abs(across) > 1) return null;
    return { angle: Math.asin(across), level };
}

/**
 * Expresses a screen point in a latitude ellipse's own axes.
 * @param latitude The ellipse.
 * @param point The screen point.
 * @returns The point along the ellipse's long and short axes, from its centre.
 */
function toLatitudeAxes(latitude: LatitudeEllipse, point: PlanePoint): PlanePoint {
    const rotation: number = latitude.rotationDegrees * RADIANS_PER_DEGREE;
    const offsetX: number = point.x - latitude.centerX;
    const offsetY: number = point.y - latitude.centerY;
    return { x: offsetX * Math.cos(rotation) + offsetY * Math.sin(rotation), y: -offsetX * Math.sin(rotation) + offsetY * Math.cos(rotation) };
}

/**
 * Measures where a screen point falls across the latitude ellipse at a level: its offset along the long axis over the radius.
 * @param surface The fitted surface.
 * @param point The screen point.
 * @param level The level.
 * @returns −1 at the left side, 0 at the centre, 1 at the right side; beyond ±1 is past the sides.
 */
function measureAcrossShare(surface: SurfaceLoft, point: PlanePoint, level: number): number {
    const latitude: LatitudeEllipse = interpolateLatitude(surface, level);
    return toLatitudeAxes(latitude, point).x / latitude.radiusX;
}

/**
 * Measures how far a screen point lies below the camera-facing half of the latitude ellipse at a level.
 * @param surface The fitted surface.
 * @param point The screen point.
 * @param level The level.
 * @returns Positive when the point is below that half, so the point's level is greater.
 */
function measureFrontOffset(surface: SurfaceLoft, point: PlanePoint, level: number): number {
    const latitude: LatitudeEllipse = interpolateLatitude(surface, level);
    const local: PlanePoint = toLatitudeAxes(latitude, point);
    const across: number = Math.min(1, Math.abs(local.x / latitude.radiusX));
    return local.y - latitude.radiusY * Math.sqrt(1 - across * across);
}
