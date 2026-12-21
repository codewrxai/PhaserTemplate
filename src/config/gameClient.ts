import { createGameClient, type GameClient } from '@codewrx/discord-game-client';
import backendSettings from './game-backend.json';

/** The settings file as the App Builder writes it: every value is public. */
interface GameBackendSettingsFile {
  enabled?: boolean;
  gameId: string | null;
  supabaseUrl: string | null;
  publishableKey: string | null;
  gameServerUrl: string | null;
  playerServices: { gameKey: string; url: string } | null;
}

const settings: GameBackendSettingsFile = backendSettings as GameBackendSettingsFile;

/**
 * Whether CODEWRX game services are on for this game: the `enabled` switch, the settings file's first field. Only
 * `"enabled": false` turns them off; then the game builds its own services and this file makes no client at all.
 */
export const gameServicesEnabled: boolean = settings.enabled !== false;

/** The game's CODEWRX Player Services: its key and address, written by the App Builder when the project opens. */
const playerServices: GameBackendSettingsFile["playerServices"] = settings.playerServices;

/**
 * Whether players sign in with CODEWRX sign-in (no Game Backend needed for sign-in and simple leaderboards): true
 * while game services are on and the App Builder has written the game's CODEWRX key.
 */
export const usesCodewrxSignIn: boolean = gameServicesEnabled && playerServices !== null;

/** The game ID the client uses: the Game Backend's, else the game's CODEWRX key while it signs in with CODEWRX. */
const gameId: string | null = settings.gameId ?? (usesCodewrxSignIn ? playerServices?.gameKey ?? null : null);

/**
 * The game's one Discord Game Client, set up entirely from `game-backend.json`. With no Game Backend it signs
 * players in and keeps simple leaderboards through CODEWRX Player Services. It is `null` while game services are off
 * (`"enabled": false`), and when the game has neither a Game Backend nor, yet, its CODEWRX key.
 */
export const gameClient: GameClient | null =
  !gameServicesEnabled || gameId === null
    ? null
    : createGameClient({
        gameId,
        supabaseUrl: settings.supabaseUrl,
        publishableKey: settings.publishableKey,
        gameServerUrl: settings.gameServerUrl,
        playerServices,
        // Browser sign-in is always CODEWRX. Client 3.1.1 would otherwise default a game with a Game Backend to the
        // developer's own application; delete this line when the client pin reaches 3.2.0, which ignores it.
        signInProvider: "codewrx",
      });
