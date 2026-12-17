import Phaser from "phaser";
import { SceneManager } from "@phaserjs-toolkit/next/scenemanager";
import type { ToolkitNode } from "@phaserjs-toolkit/next/scenemanager";
import { Networked, NetworkObject, NetworkRunner, NetworkTransform } from "@phaserjs-toolkit/next/networking";
import type { NetworkedStructDefinition, PlanarPosition, PlayerRef, StartGameArgs } from "@phaserjs-toolkit/next/networking";
import { NetworkArena } from "./NetworkArena";
import { NetworkPlayer } from "./NetworkPlayer";
import { PLAYER_RADIUS, WORLD_HEIGHT, WORLD_WIDTH } from "./DefaultGameMode";

/*
 * The networked sample's shared setup: everything the browser game mode (NetworkGameMode) and the dedicated server's
 * session module (server/dedicated-session.ts) must agree on — the game id, the session names, the arena, the input
 * struct, the component classes and the runtime prefab table, whose hash the server checks on every join. Nothing here
 * touches the DOM, and art is made only when the scene is not headless, so the server runs it in plain Node.
 */

/** The game id the local test server registers (`npm run game-server`); lowercase letters, digits and dashes. */
export const NETWORK_SAMPLE_GAME_ID = "phaser-template";
/** The session every tab joins (Shared mode, or Host / Client with `?net=host|client`). */
export const NETWORK_SAMPLE_SESSION = "phaser-template-sample";
/** The dedicated session tabs join with `?net=dedicated`; the game server hosts it on demand. */
export const NETWORK_SAMPLE_DEDICATED_SESSION = "phaser-template-dedicated";
/** The dedicated scene the server hosts the dedicated session with (the launcher's `dedicated.scenes[].name`). */
export const NETWORK_SAMPLE_DEDICATED_SCENE = "phaser-sample";
/** Prefab GUID of the player prefab: the `runtimePrefabs` key and the `spawn` reference. */
export const NETWORK_PLAYER_PREFAB_GUID = "phaser-template-network-player";
/** Texture key of the player disc the prefab draws; white, so NetworkPlayer tints it by owner. */
export const NETWORK_PLAYER_TEXTURE_KEY = "network-player";

/** One tick of a player's movement input, the same struct on every peer (the original API's INetworkInput). */
export interface NetworkPlayerInput {
    /** Horizontal movement, from -1 (left) to 1 (right). */
    moveX: number;
    /** Vertical movement, from -1 (up) to 1 (down), in screen space. */
    moveY: number;
}

/** The networked fields of NetworkPlayerInput; registered as the default input definition. */
export const NETWORK_PLAYER_INPUT_DEFINITION: NetworkedStructDefinition = {
    moveX: Networked.float(),
    moveY: Networked.float(),
};

/** Radius of the ring players spawn on around the world's centre, in pixels. */
const SPAWN_RING_RADIUS = 160;
/** How many evenly spaced places the spawn ring has; player ids beyond it wrap around. */
const SPAWN_RING_SLOTS = 8;
/** Width of the player disc's dark outline, in pixels. */
const PLAYER_OUTLINE_WIDTH = 3;
/** The player disc's outline colour; the fill is white so a tint colours it. */
const PLAYER_OUTLINE_COLOR = 0x0b1a14;
const PLAYER_FILL_COLOR = 0xffffff;
/** Gap between the top of the player disc and its name label, in pixels. */
const PLAYER_LABEL_GAP = 6;
/** The player label's text style. */
const PLAYER_LABEL_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
    fontFamily: "system-ui, 'Segoe UI', Roboto, sans-serif",
    fontSize: "14px",
    fontStyle: "600",
    color: "#ffffff",
    stroke: "#0b1a14",
    strokeThickness: 4,
};
/** Draw order of the players: above the gems (NetworkPlayer draws them at depth 1). */
const PLAYER_DEPTH = 2;
/** Name of the player prefab's root before NetworkPlayer.spawned renames it by owner. */
const PLAYER_PREFAB_ROOT_NAME = "NetworkPlayer";

/**
 * Registers what every peer of the sample needs before `startGame`: the player behaviour and the input struct. Safe to
 * call more than once — each call re-registers the same values.
 */
export function registerNetworkSample(): void {
    SceneManager.RegisterClass("NetworkPlayer", NetworkPlayer);
    NetworkRunner.setDefaultInputDefinition(NETWORK_PLAYER_INPUT_DEFINITION);
}

/**
 * Draws the player disc texture the prefab uses. The prefab factory runs synchronously inside `spawn`, so the texture
 * must exist before `startGame`: call it from the game mode's `loadAssets`.
 * @param scene The scene whose texture manager receives the texture.
 */
export function createNetworkSampleTextures(scene: Phaser.Scene): void {
    if (scene.textures.exists(NETWORK_PLAYER_TEXTURE_KEY)) return;
    const graphics: Phaser.GameObjects.Graphics = scene.make.graphics({}, false);
    graphics.fillStyle(PLAYER_OUTLINE_COLOR).fillCircle(PLAYER_RADIUS, PLAYER_RADIUS, PLAYER_RADIUS);
    graphics.fillStyle(PLAYER_FILL_COLOR).fillCircle(PLAYER_RADIUS, PLAYER_RADIUS, PLAYER_RADIUS - PLAYER_OUTLINE_WIDTH);
    graphics.generateTexture(NETWORK_PLAYER_TEXTURE_KEY, PLAYER_RADIUS * 2, PLAYER_RADIUS * 2);
    graphics.destroy();
}

/**
 * Queues the arena's map and wall tiles on the browser's loader; call it from the game mode's `loadAssets`.
 * @param load The scene's loader.
 */
export function queueNetworkSampleArena(load: Phaser.Loader.LoaderPlugin): void {
    NetworkArena.queueAssets(load);
}

/**
 * Builds the sample's arena on a scene, in the browser or on the dedicated server: the map comes from the loader in
 * the browser and from the scene folder (`SceneManager.ReadSceneFile`) on the server, its wall tiles collide on both
 * sides, and only the browser draws them. Players find it with `NetworkArena.of(scene)` and stop at its walls.
 * @param scene The game mode's scene.
 * @returns The built arena.
 */
export function createNetworkSampleArena(scene: Phaser.Scene): Promise<NetworkArena> {
    return NetworkArena.create(scene);
}

/**
 * The `startGame` fields every peer shares: the game id and the runtime prefab table. The caller adds the game mode,
 * the session, the server address and the sign-in.
 * @returns A fresh partial StartGameArgs.
 */
export function createNetworkSampleStartArguments(): Partial<StartGameArgs> {
    return {
        gameId: NETWORK_SAMPLE_GAME_ID,
        config: { runtimePrefabs: { [NETWORK_PLAYER_PREFAB_GUID]: createPlayerPrefab } },
    };
}

/**
 * Spawns a player's disc on the spawn ring, at a place picked by its player id so players do not overlap, and records
 * it as the player's object. The player gets input authority over it.
 * @param runner The started runner with authority to spawn (a Shared-mode peer for itself, or the host or dedicated
 *     server for everyone).
 * @param player The player who drives the disc.
 * @returns The spawned disc's network object.
 */
export function spawnNetworkSamplePlayer(runner: NetworkRunner, player: PlayerRef): NetworkObject {
    const ringSlot: number = player.playerId % SPAWN_RING_SLOTS;
    const angleRadians: number = (ringSlot / SPAWN_RING_SLOTS) * Math.PI * 2;
    const spawnPosition: PlanarPosition = {
        x: WORLD_WIDTH / 2 + Math.cos(angleRadians) * SPAWN_RING_RADIUS,
        y: WORLD_HEIGHT / 2 + Math.sin(angleRadians) * SPAWN_RING_RADIUS,
    };
    const playerObject: NetworkObject = runner.spawn(NETWORK_PLAYER_PREFAB_GUID, spawnPosition, 0, player);
    runner.setPlayerObject(player, playerObject);
    return playerObject;
}

/**
 * Despawns a player's disc, if it has one. The host calls it when a client leaves (in Shared mode the disc goes by
 * itself: its NetworkObject is destroyed when its state authority leaves).
 * @param runner The started runner with state authority over the disc.
 * @param player The player who left.
 */
export function despawnNetworkSamplePlayer(runner: NetworkRunner, player: PlayerRef): void {
    const playerObject: NetworkObject | null = runner.tryGetPlayerObject(player);
    if (playerObject != null) runner.despawn(playerObject);
}

/**
 * Builds the player prefab the runner spawns on every peer: a container holding the player disc and its label, with
 * the NetworkObject, NetworkTransform and NetworkPlayer components. A headless scene (the dedicated server) gets the
 * bare container: it has no textures and draws nothing.
 * @param runner The runner spawning the player.
 * @param position Where the player starts, in pixels.
 * @param rotation How the player starts turned, in radians.
 * @returns The player's root container.
 */
function createPlayerPrefab(runner: NetworkRunner, position: PlanarPosition, rotation: number): ToolkitNode {
    const scene: Phaser.Scene = runner.scene;
    const playerRoot: Phaser.GameObjects.Container = scene.add.container(position?.x ?? 0, position?.y ?? 0);
    playerRoot.name = PLAYER_PREFAB_ROOT_NAME;
    playerRoot.rotation = rotation ?? 0;
    playerRoot.setDepth(PLAYER_DEPTH);
    new NetworkObject(playerRoot, scene, { prefabGuid: NETWORK_PLAYER_PREFAB_GUID, destroyWhenStateAuthorityLeaves: true });
    new NetworkTransform(playerRoot, scene, {});
    const player: NetworkPlayer = new NetworkPlayer(playerRoot, scene, {});
    if (!SceneManager.IsHeadless(scene)) addPlayerArt(scene, playerRoot, player);
    return playerRoot;
}

/**
 * Adds the player's disc and name label to its root container and hands them to its NetworkPlayer, which tints and
 * fills them. Browser only.
 * @param scene The scene.
 * @param playerRoot The player's root container.
 * @param player The player's behaviour.
 */
function addPlayerArt(scene: Phaser.Scene, playerRoot: Phaser.GameObjects.Container, player: NetworkPlayer): void {
    const disc: Phaser.GameObjects.Image = scene.add.image(0, 0, NETWORK_PLAYER_TEXTURE_KEY);
    const label: Phaser.GameObjects.Text = scene.add.text(0, -PLAYER_RADIUS - PLAYER_LABEL_GAP, "", PLAYER_LABEL_STYLE).setOrigin(0.5, 1);
    playerRoot.add([disc, label]);
    player.disc = disc;
    player.label = label;
}
