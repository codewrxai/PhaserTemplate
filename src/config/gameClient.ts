import { createGameClient, type GameClient } from '@codewrx/discord-game-client';
import backendSettings from './game-backend.json';

/**
 * The game's one Discord Game Client, or `null` until the project has a Game Backend
 * (set one up with Backend, beside Media, in the App Builder).
 */
export const gameClient: GameClient | null = backendSettings.gameId
  ? createGameClient({
      gameId: backendSettings.gameId,
      supabaseUrl: backendSettings.supabaseUrl,
      publishableKey: backendSettings.publishableKey,
      gameServerUrl: backendSettings.gameServerUrl,
    })
  : null;
