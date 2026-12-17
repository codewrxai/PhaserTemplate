import Phaser from "phaser";
import { SceneController, SceneManager } from "@phaserjs-toolkit/next/scenemanager";
import type { ScriptComponentProperties, ToolkitNode } from "@phaserjs-toolkit/next/scenemanager";
import type { MessageData, MessageEnvelope } from "@phaserjs-toolkit/next/messaging";
import { PlayerMover } from "./PlayerMover";

/** The request the overlay's ping button sends; answered with `{ pong: true }`. */
export const DEMO_PING_MESSAGE = "demo:ping";
/** Posted by the overlay to pause or resume the game. Data: `{ paused: boolean }`. */
export const GAME_PAUSE_MESSAGE = "game:pause";
/** Posted by the game each time the score changes (a discrete event, never per frame). Data: `{ score: number }`. */
export const GAME_SCORE_MESSAGE = "game:score";

/** The world's size, in pixels: larger than the screen, so the camera follows the player. */
export const WORLD_WIDTH = 2400;
export const WORLD_HEIGHT = 1600;
/** The ground tile's size, in pixels. */
const GROUND_TILE_SIZE = 64;
/** The ground's two checker colours. */
const GROUND_COLOR = 0x1d3a2f;
const GROUND_ACCENT_COLOR = 0x234536;
/** The player's radius, in pixels, and colours. */
export const PLAYER_RADIUS = 18;
const PLAYER_COLOR = 0x5ad1b3;
const PLAYER_OUTLINE_COLOR = 0xeafff8;
/** Player speed, in pixels per second. */
const PLAYER_SPEED = 320;
/** The gem's radius, in pixels, and colour. */
export const GEM_RADIUS = 10;
const GEM_COLOR = 0xffd166;
/** How many gems are on the field at once. */
const GEM_COUNT = 12;
/** The gap kept between a gem and the world's edge, in pixels. */
const GEM_EDGE_MARGIN = 80;
/** The gem's idle pulse: its largest scale and one pulse's duration, in milliseconds. */
export const GEM_PULSE_SCALE = 1.25;
export const GEM_PULSE_MILLISECONDS = 600;
/** Camera follow smoothing, from 0 (still) to 1 (locked to the player). */
export const CAMERA_LERP = 0.12;
/**
 * How long the splash stays up after the scene is built, in milliseconds. Phaser has no shaders to pre-warm per scene,
 * so the splash lifts as soon as the scene renders smoothly (the toolkit's default, 2500, suits 3D game platforms).
 */
const SCENE_PREWARM_MILLISECONDS = 0;
/** Texture keys of the runtime-generated textures. */
const GROUND_TEXTURE_KEY = "default-ground";
const PLAYER_TEXTURE_KEY = "default-player";
export const GEM_TEXTURE_KEY = "default-gem";

/** The data of the overlay's `game:pause` message. */
type PauseRequest = { paused?: boolean };

/**
 * The game mode the template starts with: a small top-down game, written as a `SceneController` that the toolkit's
 * `ToolkitScene` runs. The player collects gems on a tiled field while the camera follows; each gem scores a point and
 * respawns elsewhere. The player moves through its `PlayerMover` script component (arrow keys or WASD). It draws every
 * texture at run time in `loadAssets` (no asset files), posts `game:score` only when the score changes, pauses and
 * resumes on the overlay's `game:pause`, and answers the overlay's `demo:ping` request.
 */
export class DefaultGameMode extends SceneController {
    /** The player's physics body and sprite; null before `createScene`. */
    private player: Phaser.Types.Physics.Arcade.ImageWithDynamicBody | null = null;
    /** The gems on the field; null before `createScene`. */
    private gems: Phaser.Physics.Arcade.Group | null = null;
    /** Gems collected so far. */
    private score: number = 0;
    /** Answers the overlay's `demo:ping`. */
    protected readonly pingHandler = (_data: MessageData, envelope: MessageEnvelope): void => {
        SceneManager.EventBus.Reply(envelope, { pong: true });
    };
    /** Pauses or resumes the scene (physics, tweens and every script component) when the overlay asks. */
    private readonly pauseHandler = (data: MessageData): void => {
        const isPaused: boolean = (data as PauseRequest)?.paused === true;
        if (isPaused) this.scene.scene.pause();
        else this.scene.scene.resume();
    };

    /**
     * Creates the game mode on the host's `GameMode` container.
     * @param transform The container the game mode lives on.
     * @param scene The host scene (`ToolkitScene`).
     * @param properties Host-given properties.
     * @param alias The registered name.
     */
    constructor(transform: ToolkitNode, scene: Phaser.Scene, properties: ScriptComponentProperties = {}, alias: string = "DefaultGameMode") {
        super(transform, scene, properties, alias);
        this.scenePrewarmDurationMs = SCENE_PREWARM_MILLISECONDS;
    }

    /**
     * Draws the textures, in Phaser's `preload`. A game that loads files queues them here
     * (`load.image("hero", "assets/hero.png")` from `public/`); the viewer shows the loader's progress on the splash.
     * @param _load The scene's loader (unused: every texture is drawn).
     * @param _data The navigation state's `auxiliaryData` (unused).
     */
    protected loadAssets(_load: Phaser.Loader.LoaderPlugin, _data?: unknown): void {
        this.createGeneratedTextures();
    }

    /**
     * Builds the field, the player with its `PlayerMover`, the gems and the camera, and starts listening to the
     * overlay. Runs while every component is paused, before the splash lifts.
     * @param _data The navigation state's `auxiliaryData` (unused).
     */
    protected async createScene(_data?: unknown): Promise<void> {
        const physics: Phaser.Physics.Arcade.ArcadePhysics = this.scene.physics;
        this.score = 0;
        this.createField();
        this.player = physics.add.image(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, PLAYER_TEXTURE_KEY);
        this.player.setCollideWorldBounds(true);
        this.player.body.setCircle(PLAYER_RADIUS);
        new PlayerMover(this.player, this.scene, { speed: PLAYER_SPEED });
        this.gems = physics.add.group();
        for (let i = 0; i < GEM_COUNT; i++) this.spawnGem();
        physics.add.overlap(this.player, this.gems, (_player, gem) => this.collectGem(gem as Phaser.Types.Physics.Arcade.ImageWithDynamicBody));
        this.scene.cameras.main.startFollow(this.player, true, CAMERA_LERP, CAMERA_LERP);
        SceneManager.EventBus.OnMessage(DEMO_PING_MESSAGE, this.pingHandler);
        SceneManager.EventBus.OnMessage(GAME_PAUSE_MESSAGE, this.pauseHandler);
        this.postScore();
    }

    /** Stops answering the overlay when the game mode goes (its scene shuts down or the game is destroyed). */
    protected destroy(): void {
        SceneManager.EventBus.RemoveHandler(DEMO_PING_MESSAGE, this.pingHandler);
        SceneManager.EventBus.RemoveHandler(GAME_PAUSE_MESSAGE, this.pauseHandler);
        this.player = null;
        this.gems = null;
    }

    /** Lays the tiled ground over the whole world and bounds the physics world and the camera to it. */
    protected createField(): void {
        this.scene.physics.world.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
        this.scene.add.tileSprite(0, 0, WORLD_WIDTH, WORLD_HEIGHT, GROUND_TEXTURE_KEY).setOrigin(0, 0);
        this.scene.cameras.main.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    }

    /** Draws the ground tile, the player and the gem into textures with Graphics. */
    private createGeneratedTextures(): void {
        if (this.scene.textures.exists(GROUND_TEXTURE_KEY)) return;
        const graphics: Phaser.GameObjects.Graphics = this.scene.make.graphics({}, false);
        const halfTile: number = GROUND_TILE_SIZE / 2;
        graphics.fillStyle(GROUND_COLOR).fillRect(0, 0, GROUND_TILE_SIZE, GROUND_TILE_SIZE);
        graphics.fillStyle(GROUND_ACCENT_COLOR).fillRect(0, 0, halfTile, halfTile).fillRect(halfTile, halfTile, halfTile, halfTile);
        graphics.generateTexture(GROUND_TEXTURE_KEY, GROUND_TILE_SIZE, GROUND_TILE_SIZE);
        graphics.clear();
        graphics.fillStyle(PLAYER_OUTLINE_COLOR).fillCircle(PLAYER_RADIUS, PLAYER_RADIUS, PLAYER_RADIUS);
        graphics.fillStyle(PLAYER_COLOR).fillCircle(PLAYER_RADIUS, PLAYER_RADIUS, PLAYER_RADIUS - 3);
        graphics.generateTexture(PLAYER_TEXTURE_KEY, PLAYER_RADIUS * 2, PLAYER_RADIUS * 2);
        graphics.clear();
        graphics.fillStyle(GEM_COLOR).fillCircle(GEM_RADIUS, GEM_RADIUS, GEM_RADIUS);
        graphics.generateTexture(GEM_TEXTURE_KEY, GEM_RADIUS * 2, GEM_RADIUS * 2);
        graphics.destroy();
    }

    /** Places a new pulsing gem somewhere on the field. */
    private spawnGem(): void {
        if (this.gems == null) return;
        const x: number = Phaser.Math.Between(GEM_EDGE_MARGIN, WORLD_WIDTH - GEM_EDGE_MARGIN);
        const y: number = Phaser.Math.Between(GEM_EDGE_MARGIN, WORLD_HEIGHT - GEM_EDGE_MARGIN);
        const gem: Phaser.Types.Physics.Arcade.ImageWithDynamicBody = this.gems.create(x, y, GEM_TEXTURE_KEY);
        gem.body.setCircle(GEM_RADIUS);
        this.scene.tweens.add({ targets: gem, scale: GEM_PULSE_SCALE, duration: GEM_PULSE_MILLISECONDS, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    }

    /**
     * Scores a collected gem and spawns a replacement.
     * @param gem The gem the player touched.
     */
    private collectGem(gem: Phaser.Types.Physics.Arcade.ImageWithDynamicBody): void {
        this.scene.tweens.killTweensOf(gem);
        gem.destroy();
        this.score += 1;
        this.postScore();
        this.spawnGem();
    }

    /** Posts the score to the overlay. Called only when the score changes. */
    private postScore(): void {
        SceneManager.EventBus.PostMessage(GAME_SCORE_MESSAGE, { score: this.score });
    }
}

SceneManager.RegisterClass("DefaultGameMode", DefaultGameMode);
