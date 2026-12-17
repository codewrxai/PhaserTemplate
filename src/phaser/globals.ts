"use client";

import type Phaser from "phaser";
import { BridgeMessage, getSharedMessageBus } from "@phaserjs-toolkit/next/messaging";
import type { WindowMessageBus } from "@phaserjs-toolkit/next/messaging";
import type { INavigationState, UnifiedNavigateFunction } from "./system/platform";

/** Where {@link GameManager.SaveGameState} keeps the global state. */
export const StorageType = {
    /** `localStorage`: survives closing the browser. */
    Local: "local",
    /** `sessionStorage`: lasts for this tab only. */
    Session: "session",
} as const;

/** One of the {@link StorageType} values. */
export type StorageTypeValue = typeof StorageType[keyof typeof StorageType];

/** The storage key the global game state is saved under. */
const GLOBAL_STATE_STORAGE_KEY = "GlobalGameState";

/**
 * The live game and its running game mode scene, kept in development builds only so page-driving tools (the App
 * Builder's game check, `bt-profile`) can read them from the running page (`window.GameManager.DebugState.game.loop`).
 */
export interface DebugState {
    /** The one Phaser game (WebGL, or its Canvas fallback). */
    game: Phaser.Game;
    /**
     * The running Phaser scene once its `create` ran, or null before that: the toolkit's `ToolkitScene` for a
     * `SceneController` game mode, the game mode scene itself for a plain `Phaser.Scene` game mode.
     */
    scene: Phaser.Scene | null;
}

/**
 * The engine-free game manager of the Phaser game platform: the message bus shared by the game and the React chrome,
 * the global game state, in-game navigation and the loading-status helper. It imports no Phaser code at run time
 * (`import type` only), so the router adapter can load it without pulling the engine onto the landing page.
 */
class GameManager {
    /** The router's navigate function, set by the router adapter while `/play` is mounted. */
    private static reactNavigationFunction: UnifiedNavigateFunction | null = null;
    /** The global game state object. */
    private static globalState: Record<string, unknown> = {};
    /** The development-only game and scene; null in production or before a game runs. */
    private static debugState: DebugState | null = null;

    /**
     * The message bus the game and the React chrome share: `@phaserjs-toolkit/next`'s window bus (the Babylon Toolkit
     * EventBus API plus `Request` and `Reply`), the same instance as `SceneManager.EventBus`. Delivery is asynchronous
     * (`postMessage`). Post discrete events only, never per-frame values.
     * @example
     * GameManager.EventBus.OnMessage("game:pause", (data) => setPaused(data.paused));
     * GameManager.EventBus.PostMessage("game:pause", { paused: true });
     */
    public static get EventBus(): WindowMessageBus {
        return getSharedMessageBus();
    }

    /** The global game state: any discrete values the game and the chrome share (never per-frame telemetry). */
    public static get GlobalState(): Record<string, unknown> {
        return GameManager.globalState;
    }

    /** The development-only game and game mode scene, or null in production. */
    public static get DebugState(): DebugState | null {
        return GameManager.debugState;
    }

    /** True in a development build (`npm run dev`). */
    public static get IsDevelopmentMode(): boolean {
        return import.meta.env.DEV === true;
    }

    /**
     * Records the live game and game mode scene in development builds and exposes the manager as
     * `window.GameManager` for page-driving tools. Does nothing in production.
     * @param debugState The live objects, or null when the viewer tears down.
     */
    public static SetDebugState(debugState: DebugState | null): void {
        if (!GameManager.IsDevelopmentMode) return;
        GameManager.debugState = debugState;
        (window as unknown as { GameManager?: typeof GameManager }).GameManager = GameManager;
    }

    /**
     * Navigates the host router, for example from a game mode to another scene.
     * @param route The route path, for example `"/play"`.
     * @param state Navigation state for the destination route (`gameMode`, `auxiliaryData`).
     * @example
     * GameManager.NavigateTo("/play", { gameMode: "DefaultGameMode" });
     */
    public static NavigateTo(route: string, state: INavigationState | null = null): void {
        if (GameManager.reactNavigationFunction == null) {
            console.warn("GameManager.NavigateTo: the router adapter has not set a navigation hook.");
            return;
        }
        GameManager.reactNavigationFunction(route, state ?? undefined);
    }

    /** @returns True when the router adapter has set its navigation hook. */
    public static HasReactNavigationHook(): boolean {
        return GameManager.reactNavigationFunction != null;
    }

    /**
     * Sets the router's navigate function. Called by the router adapter.
     * @param navigateToFunction The navigate function, or null to clear it.
     */
    public static SetReactNavigationHook(navigateToFunction: UnifiedNavigateFunction | null): void {
        GameManager.reactNavigationFunction = navigateToFunction;
    }

    /** Clears the router's navigate function, so nothing navigates after `/play` unmounts. */
    public static DeleteReactNavigationHook(): void {
        GameManager.reactNavigationFunction = null;
    }

    /**
     * Posts a loading status line to the splash screen (`OnLoadProgress` with a message and no percent).
     * @param status The text to show, for example `"Building the level ..."`.
     */
    public static PostProgressStatus(status: string): void {
        GameManager.EventBus.PostMessage(BridgeMessage.LoadProgress, { message: status });
    }

    /**
     * Loads the global game state saved by {@link GameManager.SaveGameState}; keeps the current state when none is saved.
     * @param storage Where the state was saved.
     */
    public static LoadGameState(storage: StorageTypeValue): void {
        const savedState: string | null = GameManager.storageFor(storage).getItem(GLOBAL_STATE_STORAGE_KEY);
        if (savedState != null) GameManager.globalState = JSON.parse(savedState) as Record<string, unknown>;
    }

    /**
     * Saves the global game state as JSON.
     * @param storage Where to save it.
     */
    public static SaveGameState(storage: StorageTypeValue): void {
        GameManager.storageFor(storage).setItem(GLOBAL_STATE_STORAGE_KEY, JSON.stringify(GameManager.globalState));
    }

    /** Empties the global game state. */
    public static ResetGameState(): void {
        GameManager.globalState = {};
    }

    /**
     * The browser storage for a {@link StorageType} value.
     * @param storage The storage type.
     * @returns `localStorage` or `sessionStorage`.
     */
    private static storageFor(storage: StorageTypeValue): Storage {
        return storage === StorageType.Local ? localStorage : sessionStorage;
    }
}

export default GameManager;
