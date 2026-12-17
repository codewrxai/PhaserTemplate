import Phaser from "phaser";
import { SceneManager } from "@phaserjs-toolkit/next/scenemanager";
import type { ScriptComponentProperties, ToolkitNode } from "@phaserjs-toolkit/next/scenemanager";
import { NetworkBehaviour, Networked } from "@phaserjs-toolkit/next/networking";
import type { NetworkArray, NetworkedPropertyDefinitions, NetworkRunner } from "@phaserjs-toolkit/next/networking";
import { CAMERA_LERP, GAME_SCORE_MESSAGE, GEM_PULSE_MILLISECONDS, GEM_PULSE_SCALE, GEM_RADIUS, GEM_TEXTURE_KEY, PLAYER_RADIUS, WORLD_HEIGHT, WORLD_WIDTH } from "./DefaultGameMode";
import { NetworkArena } from "./NetworkArena";
import type { NetworkPlayerInput } from "./NetworkSampleConfig";

/** Name of the player this page drives (tests and the live check find it by name). */
export const NETWORK_PLAYER_LOCAL_NAME = "NetworkPlayer-local";
/** Name of a player another page drives. */
export const NETWORK_PLAYER_REMOTE_NAME = "NetworkPlayer-remote";
/** How many gems each player has on the field at once. */
export const PLAYER_GEM_COUNT = 8;
/** Tint of this page's player: blue. */
const LOCAL_PLAYER_TINT = 0x3fa7ff;
/** Tint of another page's player: orange. */
const REMOTE_PLAYER_TINT = 0xff8a3d;
/** Walking speed, in pixels per second (the default game mode's). */
const MOVE_SPEED = 320;
/** The gap kept between a gem and the world's edge, in pixels. */
const GEM_EDGE_MARGIN = 80;
/** How close the player's centre must come to a gem's centre to collect it, in pixels. */
const GEM_COLLECT_DISTANCE = PLAYER_RADIUS + GEM_RADIUS;
/** Draw order of the gems: above the ground, below the players. */
const GEM_DEPTH = 1;
/** Odd multipliers that spread the gem seed's parts over 32 bits before mixing. */
const SEED_PLAYER_MULTIPLIER = 0x9e3779b1;
const SEED_SLOT_MULTIPLIER = 0x85ebca77;
const SEED_GENERATION_MULTIPLIER = 0xc2b2ae3d;
/** The 32-bit mixer's multipliers and shifts (murmur3's finaliser). */
const MIX_MULTIPLIER_FIRST = 0x85ebca6b;
const MIX_MULTIPLIER_SECOND = 0xc2b2ae35;
const MIX_SHIFT_FIRST = 16;
const MIX_SHIFT_SECOND = 13;
/** 2^32, to turn an unsigned 32-bit hash into a number from 0 up to 1. */
const UINT32_RANGE = 4294967296;
/** Seed offset of a gem's y coordinate, so x and y come from different hashes. */
const GEM_Y_SEED_OFFSET = 1;
/** How many hashed places a gem tries before it settles, when the earlier ones fall on an arena wall. */
const GEM_PLACEMENT_ATTEMPTS = 8;
/** Seed offset between a gem's placement attempts. */
const GEM_ATTEMPT_SEED_OFFSET = 2;

/**
 * The networked sample's player: a disc its driver moves with WASD or the arrow keys. The driver's page sends the keys
 * as network input (NetworkPlayerInput, filled in NetworkGameMode's `onInput`), and the peers with that input — the
 * driver itself in Shared mode, the host in Host / Client mode, the game server in a dedicated session — move the disc
 * in `fixedUpdateNetwork`, stopping it at the arena's walls (NetworkArena). NetworkTransform replicates `x` and `y` to
 * every peer.
 *
 * Gems: each player has its own field of PLAYER_GEM_COUNT gems, placed by a hash of the player id, the gem's slot and
 * how many times that slot was collected (`gemGenerations`). Every peer can work out where a player's gems are, so
 * the peer with state authority collects them and raises the networked `score`, and only the driver's page draws them.
 * A place that falls on an arena wall is skipped for the next hashed one, the same on every peer.
 * The driver's page posts `game:score` to the overlay whenever its score changes.
 */
export class NetworkPlayer extends NetworkBehaviour {
    /** Gems this player collected. Networked. */
    public declare score: number;
    /** How many times each gem slot was collected; a slot's gem moves each time. Networked. */
    public declare gemGenerations: NetworkArray<number>;
    /** The disc image, tinted by owner; set by the prefab factory. */
    public disc: Phaser.GameObjects.Image | null = null;
    /** The name and score label above the disc; set by the prefab factory. */
    public label: Phaser.GameObjects.Text | null = null;
    /** The gem images this page draws, one per slot; empty unless this page drives the player. */
    private readonly gemImages: Phaser.GameObjects.Image[] = [];
    /** The generation each gem image is placed for. */
    private readonly shownGemGenerations: number[] = [];
    /** The score the label (and the overlay, on the driver's page) shows; -1 before the first. */
    private shownScore: number = -1;
    /** True when this page drives the player. */
    private isLocal: boolean = false;
    /** Reused for every gem position this player works out, so the per-tick gem check allocates nothing. */
    private readonly gemPosition: Phaser.Math.Vector2 = new Phaser.Math.Vector2();

    /**
     * Creates the player behaviour on the prefab's root container; the runner attaches it when the object spawns.
     * @param transform The prefab root the behaviour moves.
     * @param scene The scene.
     * @param properties Authored properties (none are read).
     * @param alias The registered name.
     */
    constructor(transform: ToolkitNode, scene: Phaser.Scene, properties: ScriptComponentProperties = {}, alias: string = "NetworkPlayer") {
        super(transform, scene, properties, alias);
    }

    /**
     * The networked properties ([Networked] fields).
     * @returns The score and the gem slots' generations.
     */
    protected static getNetworkedProperties(): NetworkedPropertyDefinitions {
        return {
            score: Networked.int(),
            gemGenerations: Networked.array(Networked.int(), PLAYER_GEM_COUNT),
        };
    }

    /**
     * Names and tints the disc by who drives it, so each page can tell its own from the other peers'. The driver's
     * page also draws the player's gems and follows the player with the camera.
     */
    public spawned(): void {
        if (this.runner == null || !this.runner.isPlayer) return;
        this.isLocal = this.object?.hasInputAuthority === true;
        this.transform.name = this.isLocal ? NETWORK_PLAYER_LOCAL_NAME : NETWORK_PLAYER_REMOTE_NAME;
        this.disc?.setTint(this.isLocal ? LOCAL_PLAYER_TINT : REMOTE_PLAYER_TINT);
        this.showScore();
        if (!this.isLocal) return;
        this.createGemImages();
        this.scene.cameras.main.startFollow(this.transform, true, CAMERA_LERP, CAMERA_LERP);
    }

    /**
     * Moves the disc by its driver's input of this tick, inside the world; the state authority then collects the gems
     * it touches.
     */
    public fixedUpdateNetwork(): void {
        if (this.runner == null) return;
        const input: NetworkPlayerInput | null = this.getInput<NetworkPlayerInput>();
        if (input == null) return;
        this.move(input, this.runner.deltaTime);
        if (this.object?.hasStateAuthority === true) this.collectTouchedGems();
    }

    /** Shows a changed score and moves collected gems, once per rendered frame; nothing is posted unless a value changed. */
    public render(): void {
        if (this.score !== this.shownScore) this.showScore();
        if (this.isLocal) this.placeChangedGems();
    }

    /**
     * Removes this page's gem images when the player leaves the session.
     * @param _runner The runner that despawned the player.
     * @param _hasState True while the networked properties can still be read.
     */
    public despawned(_runner: NetworkRunner, _hasState: boolean): void {
        if (this.isLocal) this.scene.cameras.main.stopFollow();
        for (const gemImage of this.gemImages) {
            this.scene.tweens.killTweensOf(gemImage);
            gemImage.destroy();
        }
        this.gemImages.length = 0;
        this.shownGemGenerations.length = 0;
    }

    /**
     * Moves the disc at walking speed in the input's direction (diagonals are not faster), sliding along and stopping
     * at the arena's walls, and kept inside the world.
     * @param input This tick's input.
     * @param tickSeconds The tick's length, in seconds.
     */
    private move(input: NetworkPlayerInput, tickSeconds: number): void {
        const inputLength: number = Math.hypot(input.moveX, input.moveY);
        if (inputLength === 0) return;
        const stepPixels: number = (MOVE_SPEED * tickSeconds) / Math.max(inputLength, 1);
        const stepX: number = input.moveX * stepPixels;
        const stepY: number = input.moveY * stepPixels;
        const arena: NetworkArena | null = NetworkArena.of(this.scene);
        if (arena !== null) {
            arena.moveAndCollide(this.transform, stepX, stepY, PLAYER_RADIUS);
        } else {
            this.transform.x += stepX;
            this.transform.y += stepY;
        }
        this.transform.x = Phaser.Math.Clamp(this.transform.x, PLAYER_RADIUS, WORLD_WIDTH - PLAYER_RADIUS);
        this.transform.y = Phaser.Math.Clamp(this.transform.y, PLAYER_RADIUS, WORLD_HEIGHT - PLAYER_RADIUS);
    }

    /** Scores every gem the disc touches and moves it elsewhere (its slot's generation goes up). State authority only. */
    private collectTouchedGems(): void {
        const playerId: number = this.object?.inputAuthority?.playerId ?? 0;
        const arena: NetworkArena | null = NetworkArena.of(this.scene);
        for (let slot = 0; slot < PLAYER_GEM_COUNT; slot++) {
            const generation: number = this.gemGenerations.get(slot);
            const gemPosition: Phaser.Math.Vector2 = computeGemPosition(playerId, slot, generation, arena, this.gemPosition);
            const distance: number = Phaser.Math.Distance.Between(this.transform.x, this.transform.y, gemPosition.x, gemPosition.y);
            if (distance > GEM_COLLECT_DISTANCE) continue;
            this.gemGenerations.set(slot, generation + 1);
            this.score += 1;
        }
    }

    /** Creates one pulsing gem image per slot, at the slot's current place. */
    private createGemImages(): void {
        for (let slot = 0; slot < PLAYER_GEM_COUNT; slot++) {
            const gemImage: Phaser.GameObjects.Image = this.scene.add.image(0, 0, GEM_TEXTURE_KEY).setDepth(GEM_DEPTH);
            this.scene.tweens.add({ targets: gemImage, scale: GEM_PULSE_SCALE, duration: GEM_PULSE_MILLISECONDS, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
            this.gemImages.push(gemImage);
            this.shownGemGenerations.push(-1);
        }
        this.placeChangedGems();
    }

    /** Moves each gem image whose slot was collected since it was placed. */
    private placeChangedGems(): void {
        const playerId: number = this.object?.inputAuthority?.playerId ?? 0;
        const arena: NetworkArena | null = NetworkArena.of(this.scene);
        for (let slot = 0; slot < this.gemImages.length; slot++) {
            const generation: number = this.gemGenerations.get(slot);
            if (generation === this.shownGemGenerations[slot]) continue;
            const gemPosition: Phaser.Math.Vector2 = computeGemPosition(playerId, slot, generation, arena, this.gemPosition);
            this.gemImages[slot].setPosition(gemPosition.x, gemPosition.y);
            this.shownGemGenerations[slot] = generation;
        }
    }

    /** Writes the score into the label and, on the driver's page, posts it to the overlay. Called only on a change. */
    private showScore(): void {
        this.shownScore = this.score;
        const playerName: string = this.isLocal ? "You" : "Player " + (this.object?.inputAuthority?.playerId ?? "?");
        this.label?.setText(playerName + " · " + this.shownScore);
        if (this.isLocal) SceneManager.EventBus.PostMessage(GAME_SCORE_MESSAGE, { score: this.shownScore });
    }
}

/**
 * Where a player's gem is: the same on every peer, from the player, the slot and the slot's generation. When the
 * arena has a wall there, the next hashed place is tried, up to GEM_PLACEMENT_ATTEMPTS times.
 * @param playerId The player who owns the gem.
 * @param slot The gem's slot, 0 to PLAYER_GEM_COUNT - 1.
 * @param generation How many times the slot was collected.
 * @param arena The scene's arena, or null to ignore walls.
 * @param output Receives the position.
 * @returns `output`: the gem's centre, in pixels, inside the world's margins.
 */
function computeGemPosition(playerId: number, slot: number, generation: number, arena: NetworkArena | null, output: Phaser.Math.Vector2): Phaser.Math.Vector2 {
    const seed: number = Math.imul(playerId + 1, SEED_PLAYER_MULTIPLIER) ^ Math.imul(slot + 1, SEED_SLOT_MULTIPLIER) ^ Math.imul(generation + 1, SEED_GENERATION_MULTIPLIER);
    for (let attempt = 0; attempt < GEM_PLACEMENT_ATTEMPTS; attempt++) {
        const attemptSeed: number = seed + attempt * GEM_ATTEMPT_SEED_OFFSET;
        output.x = GEM_EDGE_MARGIN + hashToUnit(attemptSeed) * (WORLD_WIDTH - GEM_EDGE_MARGIN * 2);
        output.y = GEM_EDGE_MARGIN + hashToUnit(attemptSeed + GEM_Y_SEED_OFFSET) * (WORLD_HEIGHT - GEM_EDGE_MARGIN * 2);
        if (arena === null || !arena.isAreaBlocked(output.x, output.y, GEM_RADIUS)) return output;
    }
    return output;
}

/**
 * Mixes a 32-bit seed into an evenly spread number (murmur3's finaliser), deterministic on every peer.
 * @param seed Any integer.
 * @returns A number from 0 up to (not including) 1.
 */
function hashToUnit(seed: number): number {
    let mixed: number = seed | 0;
    mixed = Math.imul(mixed ^ (mixed >>> MIX_SHIFT_FIRST), MIX_MULTIPLIER_FIRST);
    mixed = Math.imul(mixed ^ (mixed >>> MIX_SHIFT_SECOND), MIX_MULTIPLIER_SECOND);
    mixed ^= mixed >>> MIX_SHIFT_FIRST;
    return (mixed >>> 0) / UINT32_RANGE;
}
