import { useEffect, useState } from "react";
import type { MessageData } from "@phaserjs-toolkit/next/messaging";
import GameManager from "../globals";
import { readNavStateStore, useUnifiedNavigation } from "./platform";

/** The bus message a game posts to ask for another game mode (the same name the Babylon Toolkit uses). */
export const SCENE_LOAD_MESSAGE = "SceneLoad";

/** The play route the scene viewer is mounted on. */
const PLAY_ROUTE_PATH = "/play";

/**
 * The fields of a `SceneLoad` message that the host reads. Switching between scenes inside one running game needs no
 * message (`this.scene.start("OtherScene")`); `SceneLoad` restarts the whole game behind the splash screen.
 */
export type SceneLoadRequest = {
    /** The registered game mode to start. */
    gameMode?: string;
    /** Extra data for the game mode's `init(data)` and `create(data)`; omitted keeps none. */
    auxiliaryData?: MessageData;
    /** The destination's display name, for a splash screen that shows one. */
    title?: string;
    /** A CSS colour for a splash screen that tints itself. */
    color?: string;
};

/**
 * Handles `SceneLoad` requests on the /play route: navigates to /play with the requested game mode (never a page
 * reload) and returns a generation number that keys the scene viewer, so the viewer remounts — destroying the running
 * game — and starts the destination behind the splash screen.
 * @returns The generation; it starts at 0 and increases by one for each accepted request.
 */
export function useSceneLoadRequests(): number {
    const { navigate } = useUnifiedNavigation();
    const [generation, setGeneration] = useState<number>(0);
    useEffect(() => {
        /**
         * Routes to /play with the requested game mode and bumps the generation.
         * @param request The message data.
         */
        const handleRequest = (request: MessageData): void => {
            if (request == null || typeof request !== "object" || Array.isArray(request)) return;
            const sceneLoadRequest = request as SceneLoadRequest;
            const gameMode: string | undefined = sceneLoadRequest.gameMode ?? readNavStateStore()?.gameMode;
            if (typeof gameMode !== "string" || gameMode === "") return;
            navigate(PLAY_ROUTE_PATH, {
                gameMode,
                auxiliaryData: sceneLoadRequest.auxiliaryData,
                reloadPage: false,
                splashTitle: sceneLoadRequest.title ?? "",
                splashColor: sceneLoadRequest.color ?? "",
            });
            setGeneration((previousGeneration: number) => previousGeneration + 1);
        };
        GameManager.EventBus.OnMessage(SCENE_LOAD_MESSAGE, handleRequest);
        return () => GameManager.EventBus.RemoveHandler(SCENE_LOAD_MESSAGE, handleRequest);
    }, [navigate]);
    return generation;
}
