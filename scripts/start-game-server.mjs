#!/usr/bin/env node
// Development only: starts the unchanged Discord Game Server (3.0.0 or later) with local test sessions, so two browser
// tabs can join the networked sample with no Discord application, codewrx key or Game Backend (codewrx-api-key D16).
// The server signs the two tab tokens itself with a key it makes at start and keeps in memory, and admits them for this
// game only. The server refuses these settings under NODE_ENV=production.
//
// Run it with `npm run game-server` (it builds the dedicated session module first, `npm run build:server`), start the
// Vite dev server (`npm run dev`), then open each printed "Tab N:" URL in its own tab: both join the Shared session.
// Add `&net=host` to the first URL and `&net=client` to the second to try Host / Client instead. Open each
// "Tab N dedicated:" URL instead for the dedicated session the server hosts on demand on a headless Phaser game
// (dist-server/dedicated-session.js running NetworkGameMode on public/maps/sample-arena.json). Ctrl+C (SIGINT) or
// SIGTERM stops the server at once (drainSeconds 0).
//
// Environment (server variables, read only by this Node script; never a VITE_ variable, never in src/):
//   PLAY_ORIGIN      The origin of the page that plays the sample (default http://localhost:5173, the Vite dev server),
//                    used by the printed play URLs. Set it when the dev server runs elsewhere, e.g.
//                    `PLAY_ORIGIN=http://localhost:5174 npm run game-server`.
//   CODEWRX_API_KEY  Optional locally: your key from the codewrx App Builder (Settings ▸ API Keys), e.g.
//                    `CODEWRX_API_KEY=cwx_… npm run game-server`. The test tabs play without it; it is needed only to
//                    admit real players signed in through your Game Backend. It is a secret: never printed or logged.
//   CODEWRX_APP_URL  Optional: the App Builder the key is checked with (default https://codewrx.ai), e.g.
//                    http://localhost:5173 for a local App Builder.
import { existsSync } from "node:fs";
import process from "node:process";
import { GameServerConfigError, createGameServer, findGameServerState } from "@codewrx/discord-game-server";

/** The game the sample joins (NETWORK_SAMPLE_GAME_ID). */
const GAME_ID = "phaser-template";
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
/** The built session module the dedicated scene runs (`npm run build:server`), relative to the project folder. */
const SESSION_MODULE_FILE = "dist-server/dedicated-session.js";
/**
 * The on-demand dedicated scene the sample's `net=dedicated` tabs join (NETWORK_SAMPLE_DEDICATED_SCENE): the server
 * hosts it with the session module on the arena map (the module reads `sceneRoot` + `sceneFile`), opening a room on
 * the first join and closing it after a minute with nobody in it.
 */
const DEDICATED_SCENE = {
    name: "phaser-sample",
    gameId: GAME_ID,
    sceneRoot: "public/maps/",
    sceneFile: "sample-arena.json",
    sessionModule: SESSION_MODULE_FILE,
    projectScripts: [],
    maxPlayers: 8,
    onDemand: true,
    idleSeconds: 60,
};
/** Exit code when the server state this launcher needs is missing. */
const MISSING_STATE_EXIT_CODE = 1;
/** Exit code when the server refuses its settings, the same as the `discord-game-server` command's. */
const CONFIG_PROBLEM_EXIT_CODE = 2;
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
 * Starts the game server with the sample's development settings. A refused setting (local test sessions under
 * NODE_ENV=production, a malformed CODEWRX_APP_URL) prints the server's problems and exits with code 2.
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
        if (!(error instanceof GameServerConfigError)) throw error;
        console.error(error.message);
        process.exit(CONFIG_PROBLEM_EXIT_CODE);
    }
}

if (!existsSync(SESSION_MODULE_FILE)) {
    console.warn(`start-game-server: ${SESSION_MODULE_FILE} is not built, so dedicated joins will fail; run \`npm run build:server\` (npm run game-server does it for you).`);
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
