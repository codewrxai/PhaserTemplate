import Phaser from "phaser";
import { SceneController, SceneManager } from "@phaserjs-toolkit/next/scenemanager";
import type { ScriptComponentProperties, ToolkitNode } from "@phaserjs-toolkit/next/scenemanager";
import type { MessageData, MessageEnvelope } from "@phaserjs-toolkit/next/messaging";
import { underConstructionUrl } from "../../config/underConstruction";
import { DEMO_PING_MESSAGE, GAME_PAUSE_MESSAGE } from "./DefaultGameMode";
import { sharpenCanvas } from "./SharpCanvas";

/** The splash lifts as soon as the scene is built: Phaser has no shaders to pre-warm per scene. */
const SCENE_PREWARM_MILLISECONDS = 0;
/** The building site: a 3840 × 2160 picture taken from the BabylonJS starter scene. */
const PICTURE_FILE = "under-construction.webp";
const PICTURE_TEXTURE_KEY = "underconstruction-picture";
/** The texture the picture is drawn into, at exactly the canvas's size. */
const VIEW_TEXTURE_KEY = "underconstruction-view";
/** The left and right edges of what stays in view on a narrow screen, as shares of the picture's width: the sign and a small margin. */
const SIGN_LEFT = 0.605;
const SIGN_RIGHT = 0.765;

/** The space the dust is laid out in, whatever the picture's size on screen. */
const DESIGN_WIDTH = 1920;
const DESIGN_HEIGHT = 1080;
/** The sunlit air the motes appear in: x, y, width and height in design pixels. */
const DUST_AIR = { x: 120, y: 80, width: 1680, height: 900 };
const DUST_TEXTURE_KEY = "underconstruction-dust";
/** Width and height of the mote's picture, in pixels. */
const DUST_TEXTURE_SIZE = 32;
/** The most motes alive at once, and the time between two new ones. */
const DUST_MAX_ALIVE = 60;
const DUST_FREQUENCY_MILLISECONDS = 200;
const DUST_LIFESPAN_MIN_MILLISECONDS = 9000;
const DUST_LIFESPAN_MAX_MILLISECONDS = 15000;
/** The motes' drift, in design pixels per second: up, with a little sideways wander. */
const DUST_SPEED_X_MIN = -6;
const DUST_SPEED_X_MAX = 8;
const DUST_SPEED_Y_MIN = -14;
const DUST_SPEED_Y_MAX = -3;
/** A mote's size, as a share of its picture's size. */
const DUST_SCALE_MIN = 0.08;
const DUST_SCALE_MAX = 0.26;
/** A mote's opacity over its life: it fades in, is fully visible for the middle third, and fades out. */
const DUST_ALPHA_OVER_LIFE = [0, 1, 1, 0];
/** Warm sunlight, as CSS "red, green, blue". */
const DUST_RGB = "255, 246, 228";
/** Dust that has already drifted this long when the scene appears, so the air is full from the first frame. */
const DUST_PREWARM_MILLISECONDS = 12000;
/** The visitor's "reduce motion" setting, and the share of its speed the dust keeps then. */
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const DUST_REDUCED_MOTION_SPEED_FACTOR = 0.35;

/** The data of the overlay's `game:pause` message. */
type PauseRequest = { paused?: boolean } | null;

/** Where the picture lies on the canvas, in canvas pixels. */
interface PictureFrame {
    left: number;
    top: number;
    width: number;
    height: number;
}

/**
 * The starter scene: a half-finished building site with an "Under Construction" sign, the stand-in a project replaces
 * with its own game. It shows a picture taken from the BabylonJS starter scene, framed as that scene's camera frames
 * it and drawn at the screen's full resolution, with live dust drifting through the sunlight. It has no player, input or
 * physics; it stops on the overlay's `game:pause` and answers its `demo:ping`.
 */
export class UnderConstruction extends SceneController {
    /** The loaded picture; null before `createScene`. */
    private picture: CanvasImageSource | null = null;
    /** The canvas-sized texture the picture is drawn into; null before `createScene`. */
    private view: Phaser.Textures.CanvasTexture | null = null;
    /** The drifting dust; null before `createScene`. */
    private dust: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
    /** Gives the canvas back to the viewer's own sizing; null before `createScene`. */
    private restoreCanvas: (() => void) | null = null;
    /** Answers the overlay's `demo:ping`. */
    private readonly pingHandler = (_data: MessageData, envelope: MessageEnvelope): void => {
        SceneManager.EventBus.Reply(envelope, { pong: true });
    };
    /** Pauses or resumes the scene when the overlay asks. */
    private readonly pauseHandler = (data: MessageData): void => {
        const isPaused: boolean = (data as PauseRequest)?.paused === true;
        if (isPaused) this.scene.scene.pause();
        else this.scene.scene.resume();
    };
    /** Draws the picture again when the canvas changes size. */
    private readonly resizeHandler = (): void => this.layOut();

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
     * Queues the picture; the viewer shows the loader's progress on the splash.
     * @param load The scene's loader.
     * @param _data The navigation state's `auxiliaryData` (unused).
     */
    protected loadAssets(load: Phaser.Loader.LoaderPlugin, _data?: unknown): void {
        load.image(PICTURE_TEXTURE_KEY, underConstructionUrl(PICTURE_FILE));
    }

    /**
     * Draws the picture and the dust, and starts listening to the overlay and to resizes, before the splash lifts.
     * @param _data The navigation state's `auxiliaryData` (unused).
     */
    protected async createScene(_data?: unknown): Promise<void> {
        const textures: Phaser.Textures.TextureManager = this.scene.textures;
        this.restoreCanvas = sharpenCanvas(this.scene.game);
        if (textures.exists(VIEW_TEXTURE_KEY)) textures.remove(VIEW_TEXTURE_KEY);
        this.view = textures.createCanvas(VIEW_TEXTURE_KEY, this.scene.scale.width, this.scene.scale.height);
        if (this.view == null || !textures.exists(PICTURE_TEXTURE_KEY)) throw new Error("UnderConstruction: the starter scene's picture could not be loaded.");
        this.picture = textures.get(PICTURE_TEXTURE_KEY).getSourceImage() as CanvasImageSource;
        this.scene.add.image(0, 0, VIEW_TEXTURE_KEY).setOrigin(0, 0);
        this.dust = this.createDust();
        this.layOut();
        this.scene.scale.on(Phaser.Scale.Events.RESIZE, this.resizeHandler);
        SceneManager.EventBus.OnMessage(DEMO_PING_MESSAGE, this.pingHandler);
        SceneManager.EventBus.OnMessage(GAME_PAUSE_MESSAGE, this.pauseHandler);
    }

    /** Stops listening and gives the canvas back when the game mode goes. */
    protected destroy(): void {
        SceneManager.EventBus.RemoveHandler(DEMO_PING_MESSAGE, this.pingHandler);
        SceneManager.EventBus.RemoveHandler(GAME_PAUSE_MESSAGE, this.pauseHandler);
        this.scene.scale.off(Phaser.Scale.Events.RESIZE, this.resizeHandler);
        this.restoreCanvas?.();
        this.restoreCanvas = null;
        this.picture = null;
        this.view = null;
        this.dust = null;
    }

    /**
     * Draws the picture at the canvas's exact size and lays the dust over it. The browser shrinks the picture with
     * its best filter here; the GPU would show it at one pixel in four, which looks grainy.
     */
    private layOut(): void {
        if (this.view == null || this.picture == null) return;
        const width: number = Math.floor(this.scene.scale.width);
        const height: number = Math.floor(this.scene.scale.height);
        const frame: PictureFrame = framePicture(width, height);
        this.view.setSize(width, height);
        const context: CanvasRenderingContext2D = this.view.context;
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";
        context.drawImage(this.picture, frame.left, frame.top, frame.width, frame.height);
        this.view.refresh();
        this.dust?.setPosition(frame.left, frame.top).setScale(frame.width / DESIGN_WIDTH);
    }

    /**
     * Fills the air with slowly rising motes, in design pixels; `layOut` fits them to the picture.
     * @returns The dust.
     */
    private createDust(): Phaser.GameObjects.Particles.ParticleEmitter {
        const textures: Phaser.Textures.TextureManager = this.scene.textures;
        if (!textures.exists(DUST_TEXTURE_KEY)) textures.addCanvas(DUST_TEXTURE_KEY, drawMote());
        const speedFactor: number = window.matchMedia(REDUCED_MOTION_QUERY).matches ? DUST_REDUCED_MOTION_SPEED_FACTOR : 1;
        const air: Phaser.Geom.Rectangle = new Phaser.Geom.Rectangle(DUST_AIR.x, DUST_AIR.y, DUST_AIR.width, DUST_AIR.height);
        return this.scene.add.particles(0, 0, DUST_TEXTURE_KEY, {
            lifespan: { min: DUST_LIFESPAN_MIN_MILLISECONDS, max: DUST_LIFESPAN_MAX_MILLISECONDS },
            frequency: DUST_FREQUENCY_MILLISECONDS,
            quantity: 1,
            maxAliveParticles: DUST_MAX_ALIVE,
            speedX: { min: DUST_SPEED_X_MIN * speedFactor, max: DUST_SPEED_X_MAX * speedFactor },
            speedY: { min: DUST_SPEED_Y_MIN * speedFactor, max: DUST_SPEED_Y_MAX * speedFactor },
            scale: { min: DUST_SCALE_MIN, max: DUST_SCALE_MAX },
            alpha: { values: DUST_ALPHA_OVER_LIFE },
            blendMode: Phaser.BlendModes.ADD,
            advance: DUST_PREWARM_MILLISECONDS,
            emitZone: { type: "random", source: { getRandomPoint: (point: Phaser.Math.Vector2): void => { air.getRandomPoint(point); } } },
        });
    }
}

/**
 * Frames the picture as the BabylonJS scene's camera does: the full height, centered. A screen too narrow to show the
 * sign that way moves just far enough to show it; one wider than the picture is filled from side to side.
 * @param width The canvas's width, in pixels.
 * @param height The canvas's height, in pixels.
 * @returns Where the picture lies on the canvas.
 */
function framePicture(width: number, height: number): PictureFrame {
    const scale: number = Math.max(width / DESIGN_WIDTH, height / DESIGN_HEIGHT);
    const pictureWidth: number = DESIGN_WIDTH * scale;
    const pictureHeight: number = DESIGN_HEIGHT * scale;
    const centeredLeft: number = (width - pictureWidth) / 2;
    const signShownLeft: number = Math.min(centeredLeft, width - SIGN_RIGHT * pictureWidth);
    // Narrower than the sign itself: center it
    const isSignWider: boolean = (SIGN_RIGHT - SIGN_LEFT) * pictureWidth > width;
    const left: number = isSignWider ? width / 2 - ((SIGN_LEFT + SIGN_RIGHT) / 2) * pictureWidth : signShownLeft;
    return { left: Math.round(left), top: Math.round((height - pictureHeight) / 2), width: pictureWidth, height: pictureHeight };
}

/**
 * Draws the mote: a round dot, solid at its middle, whose opacity falls softly to its edge.
 * @returns The canvas holding the mote.
 */
function drawMote(): HTMLCanvasElement {
    const radius: number = DUST_TEXTURE_SIZE / 2;
    const canvas: HTMLCanvasElement = document.createElement("canvas");
    canvas.width = DUST_TEXTURE_SIZE;
    canvas.height = DUST_TEXTURE_SIZE;
    const context: CanvasRenderingContext2D | null = canvas.getContext("2d");
    if (context == null) throw new Error("UnderConstruction: the browser could not create a 2D canvas context.");
    const gradient: CanvasGradient = context.createRadialGradient(radius, radius, 0, radius, radius, radius);
    gradient.addColorStop(0, `rgba(${DUST_RGB}, 1)`);
    gradient.addColorStop(0.35, `rgba(${DUST_RGB}, 0.9)`);
    gradient.addColorStop(0.65, `rgba(${DUST_RGB}, 0.3)`);
    gradient.addColorStop(1, `rgba(${DUST_RGB}, 0)`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, DUST_TEXTURE_SIZE, DUST_TEXTURE_SIZE);
    return canvas;
}

SceneManager.RegisterClass("UnderConstruction", UnderConstruction);
