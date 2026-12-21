"use client";

import { useCallback } from "react";
import Phaser from "phaser";
import { useUnifiedNavigation, readNavStateStore } from "./platform";
import type { NavigationState } from "./platform";
import BasePhaserViewer from "./viewer";
import type { PhaserViewerContext } from "./viewer";
import CustomOverlay from "../../chrome/overlay";
import SplashScreen from "../../chrome/splash";
import GameManager from "../globals";
import { SceneController, SceneManager } from "@phaserjs-toolkit/next/scenemanager";
import type { PhaserSceneClass, RegisteredClass } from "@phaserjs-toolkit/next/scenemanager";
import { TOOLKIT_SCENE_KEY, ToolkitScene } from "@phaserjs-toolkit/next/toolkitscene";
import type { ToolkitSceneData } from "@phaserjs-toolkit/next/toolkitscene";
import { BridgeMessage } from "@phaserjs-toolkit/next/messaging";
// Registers the template's game modes by name. Add an import here for each game mode you write.
import "../classes/DefaultGameMode";
import "../classes/NetworkGameMode";
import "../classes/UnderConstruction";

import "./phaser.css";

/** The game mode used when neither the props nor the navigation state name one, or the named one is not registered. */
const DEFAULT_GAME_MODE = "DefaultGameMode";
/** Percent shown on the splash for the whole `preload()` download; the first drawn frame takes it to 100. */
const DOWNLOAD_PERCENT_SHARE = 95;

/** Props of {@link PhaserSceneViewer}: the same contract as the other game platforms' scene viewers. */
export type SceneViewerProps = {
  /** Fill the page (true) or the parent element (false). */
  fullPage?: boolean;
  /** The game mode to start, by registered name; the navigation state's `gameMode` wins when `allowQueryParams` is on. */
  gameMode?: string;
  /** Accepted for contract parity and ignored: a Phaser scene loads its own assets in `preload()`. */
  sceneUrl?: string;
  /** Accepted for contract parity and ignored: Phaser games bundle their code. */
  scriptUrl?: string;
  /**
   * Extra data for the game mode: a `SceneController`'s `loadAssets` / `createScene` receive it as is, a `Phaser.Scene`'s
   * `init(data)` / `create(data)` when it is an object. The navigation state's wins when `allowQueryParams` is on.
   */
  auxiliaryData?: unknown;
  /** Read the game mode from the navigation state, and in development from `?mode=`. */
  allowQueryParams?: boolean;
  /** Render the React overlay above the canvas. */
  enableCustomOverlay?: boolean;
};

/** What the viewer starts, after props, navigation state and development query parameters are combined. */
interface ResolvedGameMode {
  /** The game mode's name, as asked for (it may not be registered). */
  gameModeName: string;
  /** Extra data for the game mode. */
  auxiliaryData: unknown;
}

/**
 * Combines the props, the navigation state (router state first, the session-stored copy after a reload) and, in
 * development, the `?mode=` query parameter into the game mode to start.
 * @param props The viewer props.
 * @param navigationState The router's location state, if any.
 * @returns The game mode name and its data.
 */
function resolveGameMode(props: SceneViewerProps, navigationState: NavigationState | undefined): ResolvedGameMode {
  const resolved: ResolvedGameMode = { gameModeName: props.gameMode || DEFAULT_GAME_MODE, auxiliaryData: props.auxiliaryData };
  if (props.allowQueryParams !== true) return resolved;
  const hasRouterState: boolean = navigationState?.gameMode != null || navigationState?.auxiliaryData != null;
  const storedState: NavigationState | null = hasRouterState ? navigationState : readNavStateStore();
  resolved.gameModeName = storedState?.gameMode || resolved.gameModeName;
  resolved.auxiliaryData = storedState?.auxiliaryData ?? resolved.auxiliaryData;
  if (import.meta.env.DEV) {
    // Development preview link: /play?mode=<GameMode>
    resolved.gameModeName = new URL(window.location.href).searchParams.get("mode") || resolved.gameModeName;
  }
  return resolved;
}

/**
 * Tells whether a registered class is a game mode: a `SceneController` subclass (run by the toolkit's `ToolkitScene`)
 * or a plain `Phaser.Scene` subclass (started directly). Script components such as `PlayerMover` are registered too,
 * but are not game modes.
 * @param registeredClass The class registered under a name, or null.
 * @returns True when the viewer can start it.
 */
function isGameModeClass(registeredClass: RegisteredClass | null): boolean {
  if (registeredClass == null) return false;
  return registeredClass.prototype instanceof SceneController || SceneManager.IsPhaserSceneClass(registeredClass);
}

/**
 * The registered name to start: the one asked for, or the default game mode when no game mode is registered under it.
 * @param gameModeName The name from the navigation state.
 * @returns A registered game mode name.
 */
function resolveRegisteredName(gameModeName: string): string {
  if (isGameModeClass(SceneManager.GetClass(gameModeName))) return gameModeName;
  console.warn(`PhaserSceneViewer: no game mode is registered as "${gameModeName}"; starting ${DEFAULT_GAME_MODE}.`);
  return DEFAULT_GAME_MODE;
}

/**
 * The data a `Phaser.Scene` game mode's `init(data)` and `create(data)` receive: the auxiliary data when it is an
 * object, else none.
 * @param auxiliaryData The navigation state's `auxiliaryData`.
 * @returns The scene data object.
 */
function toSceneData(auxiliaryData: unknown): object {
  return auxiliaryData != null && typeof auxiliaryData === "object" ? auxiliaryData : {};
}

/**
 * Adds a scene to the game without starting it, and points `GameManager.DebugState.scene` at it once its `create` ran.
 * @param game The booted game.
 * @param key The scene key.
 * @param sceneClass The `Phaser.Scene` subclass.
 */
function addScene(game: Phaser.Game, key: string, sceneClass: PhaserSceneClass): void {
  const scene: Phaser.Scene | null = game.scene.add(key, sceneClass, false);
  scene?.events.on(Phaser.Scenes.Events.CREATE, () => GameManager.SetDebugState({ game, scene }));
}

/**
 * Adds the toolkit's `ToolkitScene` once (it runs every `SceneController` game mode) and every registered
 * `Phaser.Scene` game mode, without starting any, so a running scene can switch to another by key
 * (`this.scene.start("OtherGameMode")`, or `this.scene.start("ToolkitScene", { gameMode: "OtherController" })`).
 * @param game The booted game.
 */
function addRegisteredScenes(game: Phaser.Game): void {
  addScene(game, TOOLKIT_SCENE_KEY, ToolkitScene);
  for (const name of SceneManager.GetClassNames()) {
    const registeredClass: RegisteredClass | null = SceneManager.GetClass(name);
    if (!SceneManager.IsPhaserSceneClass(registeredClass)) continue;
    addScene(game, name, registeredClass);
  }
}

/**
 * Reports the scene's `preload()` download on the shared bus as `OnLoadProgress` (at most
 * {@link DOWNLOAD_PERCENT_SHARE} percent), posted only when the whole percent changes, until its `create` runs.
 * @param scene The scene about to start: `ToolkitScene` for a `SceneController`, else the game mode scene.
 */
function reportDownloadProgress(scene: Phaser.Scene): void {
  let lastPostedPercent: number = -1;
  const handleLoadProgress = (progress: number): void => {
    const percent: number = Math.round(progress * DOWNLOAD_PERCENT_SHARE);
    if (percent === lastPostedPercent) return;
    lastPostedPercent = percent;
    GameManager.EventBus.PostMessage(BridgeMessage.LoadProgress, { percent, message: `Loading ${Math.round(progress * 100)}%` });
  };
  scene.load.on(Phaser.Loader.Events.PROGRESS, handleLoadProgress);
  scene.events.once(Phaser.Scenes.Events.CREATE, () => scene.load.off(Phaser.Loader.Events.PROGRESS, handleLoadProgress));
}

/**
 * Lifts the splash for a plain `Phaser.Scene` game mode: posts `OnLoadComplete` on the first frame drawn after its
 * `create` ran. (A `SceneController` lifts it itself through `SceneManager.HideSplashScreen` once its scene renders.)
 * @param game The booted game.
 * @param scene The game mode scene, added but not yet started.
 */
function postLoadCompleteAfterFirstFrame(game: Phaser.Game, scene: Phaser.Scene): void {
  scene.events.once(Phaser.Scenes.Events.CREATE, () => {
    game.events.once(Phaser.Core.Events.POST_RENDER, () => GameManager.EventBus.PostMessage(BridgeMessage.LoadComplete));
  });
}

/**
 * Starts a `SceneController` game mode: the toolkit's `ToolkitScene` constructs it on its `GameMode` container, runs
 * its `loadAssets` in `preload` and its `createScene` in `create`, and the controller lifts the splash.
 * @param game The booted game.
 * @param gameModeName The registered `SceneController` name.
 * @param auxiliaryData The navigation state's `auxiliaryData`.
 */
function startControllerGameMode(game: Phaser.Game, gameModeName: string, auxiliaryData: unknown): void {
  const hostScene: Phaser.Scene | null = game.scene.getScene(TOOLKIT_SCENE_KEY);
  if (hostScene == null) return;
  reportDownloadProgress(hostScene);
  const sceneData: ToolkitSceneData = { gameMode: gameModeName, auxiliaryData };
  game.scene.start(TOOLKIT_SCENE_KEY, sceneData);
}

/**
 * Starts a plain `Phaser.Scene` game mode directly, as the template did before the toolkit.
 * @param game The booted game.
 * @param gameModeName The registered scene name (its key).
 * @param auxiliaryData The navigation state's `auxiliaryData`.
 */
function startPhaserSceneGameMode(game: Phaser.Game, gameModeName: string, auxiliaryData: unknown): void {
  const gameModeScene: Phaser.Scene | null = game.scene.getScene(gameModeName);
  if (gameModeScene == null) {
    console.error(`PhaserSceneViewer: the game mode "${gameModeName}" is not registered; import it in src/phaser/system/phaser.tsx.`);
    GameManager.EventBus.PostMessage(BridgeMessage.LoadComplete);
    return;
  }
  reportDownloadProgress(gameModeScene);
  postLoadCompleteAfterFirstFrame(game, gameModeScene);
  game.scene.start(gameModeName, toSceneData(auxiliaryData));
}

/**
 * The Phaser scene viewer for the `/play` route. It keeps the other game platforms' viewer props and navigation-state
 * contract: it creates one Phaser game behind the React splash screen, adds the toolkit's `ToolkitScene` and every
 * registered `Phaser.Scene` game mode, and starts the one the navigation state names (falling back to
 * `DefaultGameMode`): a `SceneController` through `ToolkitScene` (`{ gameMode, auxiliaryData }`), which lifts the splash
 * with `SceneManager.HideSplashScreen` once its scene renders, or a `Phaser.Scene` directly, with `OnLoadComplete`
 * posted on its first drawn frame. Either way the scene's `preload()` progress is forwarded as `OnLoadProgress`, and
 * the viewer composes the splash, the canvas and the overlay.
 */
function PhaserSceneViewer(props: SceneViewerProps) {
  const { fullPage, gameMode, auxiliaryData, allowQueryParams, enableCustomOverlay } = props;
  const { location } = useUnifiedNavigation();

  const createGame = useCallback((context: PhaserViewerContext): void => {
    const { game } = context;
    const resolved: ResolvedGameMode = resolveGameMode({ gameMode, auxiliaryData, allowQueryParams }, location?.state);
    context.addDisposeCallback(() => GameManager.SetDebugState(null));
    GameManager.SetDebugState({ game, scene: null });
    GameManager.EventBus.PostMessage(BridgeMessage.LoadProgress, { percent: 0, message: "Loading ..." });
    addRegisteredScenes(game);
    const gameModeName: string = resolveRegisteredName(resolved.gameModeName);
    if (SceneManager.IsPhaserSceneClass(SceneManager.GetClass(gameModeName))) {
      startPhaserSceneGameMode(game, gameModeName, resolved.auxiliaryData);
      return;
    }
    startControllerGameMode(game, gameModeName, resolved.auxiliaryData);
  }, [gameMode, auxiliaryData, allowQueryParams, location]);

  return (
    <div className={fullPage ? "page-viewer" : "div-viewer"}>
      <SplashScreen />
      <BasePhaserViewer onCreateGame={createGame} className="canvas-host" />
      {enableCustomOverlay && <CustomOverlay />}
    </div>
  );
}

export default PhaserSceneViewer;
