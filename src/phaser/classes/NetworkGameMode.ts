import type Phaser from "phaser";
import { SceneManager } from "@phaserjs-toolkit/next/scenemanager";
import type { ScriptComponentProperties, ToolkitNode } from "@phaserjs-toolkit/next/scenemanager";
import { ColyseusTransport, GameMode, NETWORK_DEDICATED_SCENE_PROPERTY, NetDisconnectReason, NetworkNoticeBanner, NetworkRunner, NetworkStats, ShutdownReason } from "@phaserjs-toolkit/next/networking";
import type { NetworkInput, PlayerRef, StartGameArgs, StartGameResult } from "@phaserjs-toolkit/next/networking";
import type { GameServerConnection, MultiplayerPart } from "@codewrx/discord-game-client/multiplayer";
import type { GameClientResult } from "@codewrx/discord-game-client";
import { DefaultGameMode, DEMO_PING_MESSAGE, GAME_SCORE_MESSAGE } from "./DefaultGameMode";
import type { NetworkArena } from "./NetworkArena";
import {
    createNetworkSampleArena,
    createNetworkSampleStartArguments,
    createNetworkSampleTextures,
    despawnNetworkSamplePlayer,
    NETWORK_SAMPLE_DEDICATED_SCENE,
    NETWORK_SAMPLE_DEDICATED_SESSION,
    NETWORK_SAMPLE_SESSION,
    queueNetworkSampleArena,
    registerNetworkSample,
    spawnNetworkSamplePlayer,
} from "./NetworkSampleConfig";
import type { NetworkPlayerInput } from "./NetworkSampleConfig";
import backendSettings from "../../config/game-backend.json";

/** The local Discord Game Server (`npm run game-server`), joined while the project has no Game Backend. */
export const NETWORK_SAMPLE_SERVER_URL = "ws://localhost:2567";
/** Query parameter the local test launcher puts the sign-in session in (development builds only). */
const DEVELOPMENT_TOKEN_QUERY_PARAMETER = "token";
/** Query parameter that picks the network topology: `host`, `client` or `dedicated`; Shared without it. */
const NETWORK_TOPOLOGY_QUERY_PARAMETER = "net";
/** The `net` value that joins the game server's dedicated session instead of the sample session. */
const DEDICATED_TOPOLOGY_VALUE = "dedicated";
/** The topology each `net` value starts; any other value (or none) starts Shared mode. */
const TOPOLOGY_GAME_MODES: ReadonlyMap<string, GameMode> = new Map<string, GameMode>([
    ["host", GameMode.Host],
    ["client", GameMode.Client],
    [DEDICATED_TOPOLOGY_VALUE, GameMode.Client],
]);
/** Keys that move the player right (+x). */
const MOVE_RIGHT_KEY_CODES: readonly string[] = ["KeyD", "ArrowRight"];
/** Keys that move the player left (-x). */
const MOVE_LEFT_KEY_CODES: readonly string[] = ["KeyA", "ArrowLeft"];
/** Keys that move the player down (+y). */
const MOVE_DOWN_KEY_CODES: readonly string[] = ["KeyS", "ArrowDown"];
/** Keys that move the player up (-y). */
const MOVE_UP_KEY_CODES: readonly string[] = ["KeyW", "ArrowUp"];

/** How this tab joins, read from the page URL. */
interface NetworkTopology {
    /** The runner's mode: Shared, Host, or Client (of a host or of the dedicated server). */
    gameMode: GameMode;
    /** True for `net=dedicated`: join the game server's dedicated session as a Client. */
    isDedicated: boolean;
    /** The session to join. */
    sessionName: string;
}

/**
 * The networked sample: the default game mode's field walled in by the arena (`public/maps/sample-arena.json`), plus a
 * session on the local Discord Game Server in which every tab drives a disc with WASD or the arrow keys and collects
 * its own gems. By default the tabs join a Shared session and each spawns its own player; with `?net=host` one tab
 * hosts and spawns a player for everyone, and `?net=client` tabs join it; with `?net=dedicated` the tabs join the game
 * server's dedicated session as clients, and the server — running this same game mode headless — spawns every player
 * and moves it from its input. F8 toggles the network stats overlay, and a notice banner reports a lost connection.
 * Open it with `/play?mode=NetworkGameMode` after `npm run game-server`. When the project has a Game Backend
 * (`src/config/gameClient.ts`), the server address, the game ID and the player's token come from the Discord Game
 * Client's multiplayer hand-over instead of the local server and the address bar.
 */
export class NetworkGameMode extends DefaultGameMode {
    /** The runner of the session; null before `createScene` connects and after `destroy`. */
    private runner: NetworkRunner | null = null;
    /** The Discord Game Client's multiplayer part; null while the project has no Game Backend (then the local server is joined). */
    private gameClientMultiplayer: MultiplayerPart | null = null;
    /** True once `destroy` began (or the page is going away), so the shutdown it causes reports nothing. */
    private isShuttingDown: boolean = false;
    /** True when this game mode runs on the dedicated server: it builds the arena only, and the server runs the session. */
    private isHeadless: boolean = false;
    /** The arena's walls; null before `createScene` and after `destroy`. */
    private arena: NetworkArena | null = null;
    /** Key codes held right now on this page; sent as this player's input every tick. */
    private readonly heldKeys: Set<string> = new Set();
    /**
     * Leaves the session when the tab closes or navigates away. A tab that just drops its connection keeps its seat for
     * the server's reconnect grace period (20 s), so its player would linger on the other tabs; a clean leave removes
     * it at once.
     */
    private readonly pageHideListener = (): void => { this.leaveSession(); };
    /** Records a pressed key. */
    private readonly keyDownListener = (event: KeyboardEvent): void => { this.heldKeys.add(event.code); };
    /** Forgets a released key. */
    private readonly keyUpListener = (event: KeyboardEvent): void => { this.heldKeys.delete(event.code); };
    /** Forgets every held key when the page loses focus, so a key released elsewhere does not keep the player moving. */
    private readonly blurListener = (): void => { this.heldKeys.clear(); };

    /**
     * Creates the game mode on the host's `GameMode` container.
     * @param transform The container the game mode lives on.
     * @param scene The host scene (`ToolkitScene`).
     * @param properties Host-given properties.
     * @param alias The registered name.
     */
    constructor(transform: ToolkitNode, scene: Phaser.Scene, properties: ScriptComponentProperties = {}, alias: string = "NetworkGameMode") {
        super(transform, scene, properties, alias);
    }

    /**
     * Draws the default textures and the player disc, and queues the arena's map and wall tiles, in Phaser's `preload`
     * (the prefab factory needs the textures before the session starts). The dedicated server skips it.
     * @param load The scene's loader.
     * @param data The navigation state's `auxiliaryData`.
     */
    protected loadAssets(load: Phaser.Loader.LoaderPlugin, data?: unknown): void {
        super.loadAssets(load, data);
        createNetworkSampleTextures(this.scene);
        queueNetworkSampleArena(load);
    }

    /**
     * On the dedicated server, builds the arena's walls and returns: the server starts the session itself. In the
     * browser, lays the field and the arena, then joins the session, sends the keyboard as network input, spawns this
     * tab's player (in Shared mode; the host or the dedicated server spawns every player otherwise) and prepares the
     * stats overlay (hidden until F8). A failed join shows the notice banner instead of throwing.
     * @param _data The navigation state's `auxiliaryData` (unused).
     */
    protected async createScene(_data?: unknown): Promise<void> {
        this.isHeadless = SceneManager.IsHeadless(this.scene);
        if (this.isHeadless) {
            this.arena = await createNetworkSampleArena(this.scene);
            return;
        }
        this.createField();
        this.arena = await createNetworkSampleArena(this.scene);
        SceneManager.EventBus.OnMessage(DEMO_PING_MESSAGE, this.pingHandler);
        SceneManager.EventBus.PostMessage(GAME_SCORE_MESSAGE, { score: 0 });
        try {
            ColyseusTransport.ClientModule = await import("@colyseus/sdk");
        } catch (importError) {
            console.error("[NetworkGameMode] @colyseus/sdk is not installed; networking needs it (npm install @colyseus/sdk).", importError);
            return;
        }
        if (this.isShuttingDown) return;
        registerNetworkSample();
        const topology: NetworkTopology = readNetworkTopology();
        const runner: NetworkRunner = new NetworkRunner(this.scene);
        this.runner = runner;
        window.addEventListener("pagehide", this.pageHideListener);
        this.addRunnerCallbacks(runner);
        this.gameClientMultiplayer = await loadGameClientMultiplayer();
        const connection: GameServerConnection | null = await this.readGameClientConnection();
        if (this.isShuttingDown) return;
        if (this.gameClientMultiplayer !== null && connection === null) return;
        const result: StartGameResult = await runner.startGame(createJoinArguments(topology, connection));
        if (this.isShuttingDown) return;
        if (!result.ok) {
            const sessionKind: string = topology.isDedicated ? "dedicated" : GameMode[topology.gameMode];
            this.reportDisconnect("Could not join the " + sessionKind + " session: " + ShutdownReason[result.shutdownReason] + " " + (result.errorMessage ?? ""));
            return;
        }
        this.gameClientMultiplayer?.setCurrentSession(topology.sessionName);
        this.listenToKeyboard(runner);
        if (topology.gameMode === GameMode.Shared) spawnNetworkSamplePlayer(runner, runner.localPlayer);
        // Show then toggle, so the overlay exists (and owns the F8 listener) but starts hidden.
        NetworkStats.show(runner);
        NetworkStats.toggle(runner);
    }

    /**
     * Leaves the session without reporting it (in the browser; the dedicated server shuts its own session down), removes
     * the arena, then stops answering the overlay.
     */
    protected destroy(): void {
        if (!this.isHeadless) {
            window.removeEventListener("pagehide", this.pageHideListener);
            this.leaveSession();
        }
        this.arena?.destroy();
        this.arena = null;
        super.destroy();
    }

    /**
     * Sends the held keys as input every tick, reports a lost session, and — on a host — spawns a player for each
     * joiner and despawns it when the joiner leaves. Added before `startGame`, which raises `onPlayerJoined` for the
     * players already in the session, the local one included.
     * @param runner The runner, not started yet.
     */
    private addRunnerCallbacks(runner: NetworkRunner): void {
        runner.addCallbacks({
            onInput: (_runner: NetworkRunner, input: NetworkInput) => input.set<NetworkPlayerInput>(this.readMovementInput()),
            onPlayerJoined: (activeRunner: NetworkRunner, player: PlayerRef) => {
                if (activeRunner.gameMode === GameMode.Host) spawnNetworkSamplePlayer(activeRunner, player);
            },
            onPlayerLeft: (activeRunner: NetworkRunner, player: PlayerRef) => {
                if (activeRunner.gameMode === GameMode.Host) despawnNetworkSamplePlayer(activeRunner, player);
            },
            onShutdown: (_runner: NetworkRunner, reason: ShutdownReason) => this.reportDisconnect("The network session ended (" + ShutdownReason[reason] + ")."),
            onDisconnectedFromServer: (_runner: NetworkRunner, reason: NetDisconnectReason) => this.reportDisconnect("Disconnected from the game server (" + NetDisconnectReason[reason] + ")."),
        });
    }

    /**
     * Starts recording held keys for this player's input. Only a peer with a local player reads the keyboard.
     * @param runner The started runner.
     */
    private listenToKeyboard(runner: NetworkRunner): void {
        if (!runner.isPlayer) return;
        window.addEventListener("keydown", this.keyDownListener);
        window.addEventListener("keyup", this.keyUpListener);
        window.addEventListener("blur", this.blurListener);
    }

    /** Stops recording held keys and forgets the ones held. */
    private stopListeningToKeyboard(): void {
        window.removeEventListener("keydown", this.keyDownListener);
        window.removeEventListener("keyup", this.keyUpListener);
        window.removeEventListener("blur", this.blurListener);
        this.heldKeys.clear();
    }

    /**
     * Removes the stats overlay and the keyboard listeners and shuts the runner down (a clean leave), without reporting
     * a disconnect. Tells the Discord Game Client the player is in no room, so its next `checkJoin` allows another.
     */
    private leaveSession(): void {
        this.isShuttingDown = true;
        this.stopListeningToKeyboard();
        NetworkStats.hide();
        void this.runner?.shutdown();
        this.runner = null;
        this.gameClientMultiplayer?.setCurrentSession(null);
    }

    /**
     * Asks the Discord Game Client for the game server's address, the game ID and the player's token. A refusal (signed
     * out, or no game server set up) is shown on the notice banner.
     * @returns The connection; null when the project has no Game Backend, or when the client refused (already shown).
     */
    private async readGameClientConnection(): Promise<GameServerConnection | null> {
        if (this.gameClientMultiplayer === null) return null;
        const answer: GameClientResult<GameServerConnection> = await this.gameClientMultiplayer.connection();
        if (answer.status === "ok") return answer.value;
        this.reportDisconnect("Could not join the session: " + answer.message);
        return null;
    }

    /**
     * Turns the held keys into this tick's movement input.
     * @returns The movement, each axis -1, 0 or 1.
     */
    private readMovementInput(): NetworkPlayerInput {
        const moveX: number = this.isAnyKeyHeld(MOVE_RIGHT_KEY_CODES) - this.isAnyKeyHeld(MOVE_LEFT_KEY_CODES);
        const moveY: number = this.isAnyKeyHeld(MOVE_DOWN_KEY_CODES) - this.isAnyKeyHeld(MOVE_UP_KEY_CODES);
        return { moveX, moveY };
    }

    /**
     * Reads one direction of movement from the keys with that meaning.
     * @param keyCodes The keys that mean the direction.
     * @returns 1 while any of them is held, else 0.
     */
    private isAnyKeyHeld(keyCodes: readonly string[]): number {
        return keyCodes.some((keyCode: string) => this.heldKeys.has(keyCode)) ? 1 : 0;
    }

    /**
     * Tells the player the session is gone: a console warning and the notice banner. Silent while the game mode shuts
     * the session down itself (leaving the page).
     * @param text The notice to show.
     */
    private reportDisconnect(text: string): void {
        if (this.isShuttingDown || this.scene == null) return;
        console.warn("[NetworkGameMode] " + text);
        const nowMilliseconds: number = Date.now();
        NetworkNoticeBanner.show(this.scene, {
            noticeId: "sample-disconnect-" + nowMilliseconds,
            text,
            severity: "warning",
            countdownSeconds: null,
            sentAtMilliseconds: nowMilliseconds,
        });
    }
}

/**
 * Builds the `startGame` arguments of this tab's join: the shared sample fields plus the server URL, the sign-in, the
 * topology and the session. A dedicated join also names the dedicated scene, so the server hosts the session on demand.
 * @param topology How this tab joins.
 * @param connection The Discord Game Client's hand-over (server address, game ID, player token), or null to join the local
 *     server with the development token from the address bar.
 * @returns The start arguments.
 */
function createJoinArguments(topology: NetworkTopology, connection: GameServerConnection | null): StartGameArgs {
    const sampleArguments: Partial<StartGameArgs> = createNetworkSampleStartArguments();
    const joinArguments: StartGameArgs = {
        ...sampleArguments,
        gameMode: topology.gameMode,
        sessionName: topology.sessionName,
        gameId: connection?.gameId ?? sampleArguments.gameId,
        authToken: connection?.authToken ?? readDevelopmentAuthToken() ?? undefined,
        config: { ...sampleArguments.config, serverUrl: connection?.serverUrl ?? NETWORK_SAMPLE_SERVER_URL },
    };
    if (!topology.isDedicated) return joinArguments;
    return { ...joinArguments, sessionProperties: { [NETWORK_DEDICATED_SCENE_PROPERTY]: NETWORK_SAMPLE_DEDICATED_SCENE } };
}

/**
 * Loads the Discord Game Client's multiplayer part, only when the project has a Game Backend (`src/config/game-backend.json`
 * has a game ID), so a game without one never downloads the client.
 * @returns The part of the game's one client, or null without a Game Backend.
 */
async function loadGameClientMultiplayer(): Promise<MultiplayerPart | null> {
    if (!backendSettings.gameId) return null;
    const [{ gameClient }, { multiplayer }] = await Promise.all([
        import("../../config/gameClient"),
        import("@codewrx/discord-game-client/multiplayer"),
    ]);
    return gameClient === null ? null : multiplayer(gameClient);
}

/**
 * Reads which topology the page URL asks for.
 * @returns Host or Client of the sample session for `net=host` / `net=client`, Client of the dedicated session for
 *     `net=dedicated`, else Shared.
 */
function readNetworkTopology(): NetworkTopology {
    const topologyValue: string | null = new URL(window.location.href).searchParams.get(NETWORK_TOPOLOGY_QUERY_PARAMETER);
    const mappedGameMode: GameMode | undefined = topologyValue === null ? undefined : TOPOLOGY_GAME_MODES.get(topologyValue);
    const gameMode: GameMode = mappedGameMode ?? GameMode.Shared;
    const isDedicated: boolean = topologyValue === DEDICATED_TOPOLOGY_VALUE;
    const sessionName: string = isDedicated ? NETWORK_SAMPLE_DEDICATED_SESSION : NETWORK_SAMPLE_SESSION;
    return { gameMode, isDedicated, sessionName };
}

/**
 * Reads the sign-in session the local test launcher (`npm run game-server`) put in the page URL. Only development
 * builds read it, so a production page never takes a token from its address.
 * @returns The session token, or null in production builds or when the URL has none.
 */
function readDevelopmentAuthToken(): string | null {
    if (!import.meta.env.DEV) return null;
    return new URL(window.location.href).searchParams.get(DEVELOPMENT_TOKEN_QUERY_PARAMETER);
}

SceneManager.RegisterClass("NetworkGameMode", NetworkGameMode);
