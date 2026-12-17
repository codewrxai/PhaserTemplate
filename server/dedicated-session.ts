import { installHeadlessEnvironment, startDedicatedServerSession } from "@phaserjs-toolkit/next/headless";
import type { DedicatedServerContext, DedicatedServerHandle } from "@phaserjs-toolkit/next/headless";
import { SceneManager } from "@phaserjs-toolkit/next/scenemanager";
import type { INetworkRunnerCallbacks, NetworkObject, NetworkRunner, PlayerRef } from "@phaserjs-toolkit/next/networking";

/*
 * The networked sample's session module: the Discord Game Server imports it (built by `npm run build:server` into
 * dist-server/dedicated-session.js) to host the dedicated session `phaser-template-dedicated` on a headless Phaser game.
 * The server runs the browser's own game mode, NetworkGameMode, which builds the arena from the scene's map file
 * (public/maps/sample-arena.json) and draws nothing; NetworkSampleConfig gives it the same classes, input struct and
 * prefab table as the browser. The sample's classes import Phaser, which reads the DOM as it loads, so they are loaded
 * only after the DOM shim is installed; their browser-only code (keyboard, stats overlay, notice banner) never runs here.
 */

/** The game mode the server runs: the browser's networked sample, headless. */
const NETWORK_GAME_MODE_NAME = "NetworkGameMode";

/** The sample's shared setup module (spawning, registration, start arguments). */
type NetworkSampleModule = typeof import("../src/phaser/classes/NetworkSampleConfig");
/** The sample's game mode module. */
type NetworkGameModeModule = typeof import("../src/phaser/classes/NetworkGameMode");

/**
 * Hosts one dedicated session of the networked sample: boots a headless Phaser game running NetworkGameMode on the
 * scene's arena map, starts a Server-mode runner on the server's transport, and gives every joining player a disc they
 * drive with their input.
 * @param context The session the server hands over: its name, scene folder and map file, transport and frame statistics sink.
 * @returns The started runner, game and scene, and the `stop()` that ends the session and destroys its game.
 * @throws Error when the server speaks another network protocol version, the map cannot be read, or the runner does not start.
 */
export async function startDedicatedSession(context: DedicatedServerContext): Promise<DedicatedServerHandle> {
    installHeadlessEnvironment();
    const [sample, gameModeModule]: [NetworkSampleModule, NetworkGameModeModule] = await Promise.all([
        import("../src/phaser/classes/NetworkSampleConfig"),
        import("../src/phaser/classes/NetworkGameMode"),
    ]);
    return startDedicatedServerSession(context, {
        gameMode: NETWORK_GAME_MODE_NAME,
        registerGame: () => {
            sample.registerNetworkSample();
            SceneManager.RegisterClass(NETWORK_GAME_MODE_NAME, gameModeModule.NetworkGameMode);
        },
        startArguments: sample.createNetworkSampleStartArguments(),
        onRunnerStarted: (runner: NetworkRunner) => runner.addCallbacks(createPlayerSpawner(sample)),
    });
}

/**
 * The server's player bookkeeping: a disc for each player who joins, with input authority given to that player,
 * despawned when they leave. It keeps its own record of the discs, so a leave never depends on whether the runner
 * still knows the player's player object when it raises onPlayerLeft.
 * @param sample The sample's shared setup.
 * @returns The runner callbacks that spawn and despawn the players' discs.
 */
function createPlayerSpawner(sample: NetworkSampleModule): INetworkRunnerCallbacks {
    const discsByPlayerId: Map<number, NetworkObject> = new Map();
    return {
        onPlayerJoined: (runner: NetworkRunner, player: PlayerRef): void => {
            discsByPlayerId.set(player.playerId, sample.spawnNetworkSamplePlayer(runner, player));
        },
        onPlayerLeft: (runner: NetworkRunner, player: PlayerRef): void => {
            const disc: NetworkObject | undefined = discsByPlayerId.get(player.playerId);
            discsByPlayerId.delete(player.playerId);
            if (disc != null && disc.isValid) runner.despawn(disc);
        },
    };
}
