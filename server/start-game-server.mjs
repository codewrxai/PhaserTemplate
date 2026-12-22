#!/usr/bin/env node
/*
 * Local Discord Game Server for this template's networked sample (development only).
 *
 * `npm run game-server` starts the Discord Game Server on ws://localhost:2567 with local test sessions: it signs one
 * test token per tab, so two tabs play together with no Discord application, codewrx key or Game Backend. It prints
 * two Shared play URLs (`/play?mode=NetworkGameMode&token=…`) and two dedicated ones (`…&net=dedicated&token=…`), whose
 * tabs join a session the server hosts itself on the dedicated scene in the settings block below. Add `&net=host` to one
 * Shared URL and `&net=client` to the other for Host / Client. Run `npm run dev` in a second terminal.
 *
 * Environment (server variables, never `VITE_` and never printed):
 *   PLAY_ORIGIN       page origin of the printed URLs (default http://localhost:5173, the Vite dev server)
 *   CODEWRX_API_KEY   also admits real players signed in through your Game Backend (codewrx Settings ▸ API Keys)
 *   CODEWRX_APP_URL   the codewrx App Builder the key belongs to, when it is not the default
 *
 * The server refuses local test sessions under NODE_ENV=production. Ctrl+C stops it.
 * Everything the game server runs lives in this `server/` folder; this file is shared by AppTemplate, PhaserTemplate and
 * ThreeTemplate and differs between them only inside the template settings block.
 */
import { existsSync } from "node:fs";
import process from "node:process";
import { GameServerConfigError, createGameServer, findGameServerState } from "@codewrx/discord-game-server";

// ── Template settings ── (the only part of this file that differs between AppTemplate, PhaserTemplate and ThreeTemplate)
/** The game the sample joins (NETWORK_SAMPLE_GAME_ID in src/phaser/classes/NetworkSampleConfig.ts). */
const GAME_ID = "phaser-template";
/**
 * The on-demand dedicated scene the sample's `net=dedicated` tabs join (NETWORK_SAMPLE_DEDICATED_SCENE). Phaser runs
 * in the server through the session module built by `npm run build:server`, which reads the arena map
 * (`sceneRoot` + `sceneFile`). The server opens the room on the first join and closes it a minute after the last tab leaves.
 */
const DEDICATED_SCENE = {
    name: "phaser-sample",
    gameId: GAME_ID,
    sceneRoot: "public/maps/",
    sceneFile: "sample-arena.json",
    sessionModule: "dist-server/dedicated-session.js",
    projectScripts: [],
    maxPlayers: 8,
    onDemand: true,
    idleSeconds: 60,
};
/** The file a dedicated join needs, relative to the project folder, and what to do when it is missing. */
const REQUIRED_DEDICATED_FILE = {
    path: "dist-server/dedicated-session.js",
    hint: "run `npm run build:server` (npm run game-server does it for you)",
};
// ── End of template settings ──

/** The Vite dev server's origin, used when PLAY_ORIGIN is not set. */
const DEFAULT_PAGE_ORIGIN = "http://localhost:5173";
/** The page origin the printed play URLs use. */
const DEVELOPMENT_PAGE_ORIGIN = process.env.PLAY_ORIGIN ?? DEFAULT_PAGE_ORIGIN;
/** How many tabs get a session. */
const TAB_COUNT = 2;
/** The play route that opens the networked sample in its Shared session. */
const NETWORK_PLAY_PATH = "/play?mode=NetworkGameMode&token=";
/** The play route that opens the networked sample as a client of the dedicated session. */
const DEDICATED_PLAY_PATH = "/play?mode=NetworkGameMode&net=dedicated&token=";
/** Exit code when the server state this launcher needs is missing. */
const MISSING_STATE_EXIT_CODE = 1;
/** Exit code when the server refuses its settings, the same as the `discord-game-server` command's. */
const CONFIG_PROBLEM_EXIT_CODE = 2;
/** Exit code when the game server's port is already taken by another process. */
const PORT_IN_USE_EXIT_CODE = 3;
/** The port the Discord Game Server listens on by default. */
const GAME_SERVER_PORT = 2567;
/** The one line printed when no CODEWRX_API_KEY is set (codewrx-api-key T5). */
const MISSING_KEY_MESSAGE = "start-game-server: no CODEWRX_API_KEY set, so only the local test tabs below can join. To also admit real "
    + "players signed in through your Game Backend, make a key in the codewrx App Builder (Settings ▸ API Keys) and run "
    + "`CODEWRX_API_KEY=cwx_… npm run game-server`.";

/**
 * @typedef {object} TestDiscordProfile The profile a test session is issued for.
 * @property {string} discordId A Discord-shaped user id (digits).
 * @property {string} username The user name.
 * @property {string} displayName The name shown in game.
 * @property {string | null} avatarHash The avatar hash; null for none.
 */

/**
 * @typedef {object} ServerSessionState The part of the running server's state this launcher uses.
 * @property {{ issue: (profile: TestDiscordProfile, gameId: string) => Promise<{ token: string }> } | null} testSessions
 *   Issues local test sessions (`lib/development/LocalTestSessions.js`); null while development.localTestSessions is off.
 */

/**
 * @typedef {object} CodewrxSettings The server's codewrx settings this launcher passes on.
 * @property {string | null} apiKey The CODEWRX_API_KEY, or null when none is set.
 * @property {string} [appUrl] The App Builder the key is checked with; the server's default when absent.
 */

/**
 * Reads an environment variable, treating an unset, empty or blank value as missing.
 * @param {string} variableName The variable's name.
 * @returns {string | null} The trimmed value, or null when it is missing.
 */
function readEnvironmentValue(variableName) {
    const value = process.env[variableName]?.trim() ?? "";
    return value === "" ? null : value;
}

/**
 * Builds the server's codewrx settings from the shell: the key, and the App Builder address only when one is set.
 * @returns {CodewrxSettings} The settings for createGameServer's `codewrx` option.
 */
function readCodewrxSettings() {
    const apiKey = readEnvironmentValue("CODEWRX_API_KEY");
    const appUrl = readEnvironmentValue("CODEWRX_APP_URL");
    return appUrl === null ? { apiKey: apiKey } : { apiKey: apiKey, appUrl: appUrl };
}

/**
 * Issues a local test session for one tab, signed with the running server's in-memory test key.
 * @param {ServerSessionState} serverState The running server's state.
 * @param {number} tabNumber 1-based tab number.
 * @returns {Promise<string>} The session token.
 */
async function issueTabSession(serverState, tabNumber) {
    /** @type {TestDiscordProfile} */
    const profile = { discordId: `10000000000000000${tabNumber}`, username: `tab-${tabNumber}`, displayName: `Tab ${tabNumber}`, avatarHash: null };
    const grant = await serverState.testSessions.issue(profile, GAME_ID);
    return grant.token;
}

/**
 * Starts the game server with the sample's development settings. A taken port that the server package rejects with
 * EADDRINUSE prints one line and exits with code 3 (@codewrx/discord-game-server 3.1.1 logs that error and keeps
 * waiting instead, so today the launcher stays running); a refused setting (local test sessions under NODE_ENV=production, a malformed CODEWRX_APP_URL) prints the server's
 * problems and exits with code 2.
 * @param {CodewrxSettings} codewrxSettings The key and App Builder address read from the shell.
 * @returns {Promise<void>} Resolves once the server is listening.
 */
async function startGameServer(codewrxSettings) {
    try {
        await createGameServer({
            handleSignals: true,
            config: {
                codewrx: codewrxSettings,
                development: { localTestSessions: true },
                admin: { console: false },
                dedicated: { scenes: [DEDICATED_SCENE], boot: [] },
                drainSeconds: 0,
            },
        });
    } catch (error) {
        if (error?.code === "EADDRINUSE") {
            console.error(`start-game-server: port ${GAME_SERVER_PORT} is already in use; stop the other game server (or the process holding it) and run this again.`);
            process.exit(PORT_IN_USE_EXIT_CODE);
        }
        if (!(error instanceof GameServerConfigError)) throw error;
        console.error(error.message);
        process.exit(CONFIG_PROBLEM_EXIT_CODE);
    }
}

if (!existsSync(REQUIRED_DEDICATED_FILE.path)) {
    console.warn(`start-game-server: ${REQUIRED_DEDICATED_FILE.path} is missing, so dedicated joins will fail; ${REQUIRED_DEDICATED_FILE.hint}.`);
}
const codewrxSettings = readCodewrxSettings();
if (codewrxSettings.apiKey === null) console.info(MISSING_KEY_MESSAGE);
await startGameServer(codewrxSettings);
const serverState = findGameServerState();
if (serverState?.testSessions == null) {
    console.error("start-game-server: the running server has no local test sessions (findGameServerState().testSessions); it needs @codewrx/discord-game-server 3.0.0 or later.");
    process.exit(MISSING_STATE_EXIT_CODE);
}
const tabTokens = [];
for (let tabNumber = 1; tabNumber <= TAB_COUNT; tabNumber++) {
    tabTokens.push(await issueTabSession(serverState, tabNumber));
}
tabTokens.forEach((token, tabIndex) => {
    console.info(`Tab ${tabIndex + 1}: ${DEVELOPMENT_PAGE_ORIGIN}${NETWORK_PLAY_PATH}${encodeURIComponent(token)}`);
});
tabTokens.forEach((token, tabIndex) => {
    console.info(`Tab ${tabIndex + 1} dedicated: ${DEVELOPMENT_PAGE_ORIGIN}${DEDICATED_PLAY_PATH}${encodeURIComponent(token)}`);
});
