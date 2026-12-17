"use client";

import { useEffect, useRef } from "react";
import Phaser from "phaser";

/** The colour behind every scene until a scene draws its own: the template's night slate. */
const DEFAULT_BACKGROUND_COLOR = "#121721";
/** Arcade Physics gravity, in pixels per second squared: none, for top-down games. A platformer sets its own y. */
const DEFAULT_ARCADE_GRAVITY = { x: 0, y: 0 };

/** What the viewer hands to {@link PhaserViewerProps.onCreateGame} once the game has booted. */
export interface PhaserViewerContext {
    /** The one Phaser game of this mount: WebGL, or Canvas when WebGL cannot be created. */
    game: Phaser.Game;
    /** @returns True once this mount has been torn down; asynchronous set-up checks it after every await. */
    isDisposed(): boolean;
    /**
     * Registers clean-up that runs when this mount is torn down, before the game is destroyed.
     * @param disposeCallback The clean-up function.
     */
    addDisposeCallback(disposeCallback: () => void): void;
}

/** Props of {@link BasePhaserViewer}. */
export type PhaserViewerProps = {
    /** Called once per mount when the game has booted (its `ready` event); add and start scenes here. */
    onCreateGame: (context: PhaserViewerContext) => void;
    /** The CSS colour behind the scenes (default the template's night slate). */
    backgroundColor?: string;
    /** Class name of the element the game's canvas is placed in. */
    className?: string;
};

/**
 * Creates the Phaser game configuration for a host element: `Phaser.AUTO` (WebGL, Canvas fallback), sized to the host
 * and resized with it, Arcade Physics on by default, and no scenes (the scene viewer adds them by name).
 * @param parent The element the game's canvas goes in.
 * @param backgroundColor The CSS colour behind the scenes.
 * @returns The game configuration.
 */
function createGameConfig(parent: HTMLElement, backgroundColor: string): Phaser.Types.Core.GameConfig {
    return {
        type: Phaser.AUTO,
        parent,
        backgroundColor,
        banner: false,
        scale: {
            mode: Phaser.Scale.RESIZE,
            width: Math.max(1, parent.clientWidth),
            height: Math.max(1, parent.clientHeight),
        },
        physics: {
            default: "arcade",
            arcade: { gravity: DEFAULT_ARCADE_GRAVITY },
        },
        scene: [],
    };
}

/**
 * The Phaser game host: creates ONE `Phaser.Game` in its own element, hands it to {@link PhaserViewerProps.onCreateGame}
 * once it has booted, and destroys it (canvas included) on teardown. Every mount creates its own game, so a `key`
 * remount never shares a game or leaves a second canvas behind.
 */
function BasePhaserViewer(props: PhaserViewerProps) {
    const { onCreateGame, backgroundColor = DEFAULT_BACKGROUND_COLOR, className } = props;
    const containerRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const container: HTMLDivElement | null = containerRef.current;
        if (container == null) return;
        let disposeRequested: boolean = false;
        const disposeCallbacks: Array<() => void> = [];
        const game: Phaser.Game = new Phaser.Game(createGameConfig(container, backgroundColor));

        const viewerContext: PhaserViewerContext = {
            game,
            isDisposed: (): boolean => disposeRequested,
            addDisposeCallback: (disposeCallback: () => void): void => { disposeCallbacks.push(disposeCallback); },
        };

        /** Hands the booted game to the scene viewer. */
        const handleReady = (): void => {
            if (disposeRequested) return;
            try {
                onCreateGame(viewerContext);
            } catch (createError) {
                console.error("Failed to start the Phaser game.", createError);
            }
        };
        game.events.once(Phaser.Core.Events.READY, handleReady);

        return () => {
            disposeRequested = true;
            game.events.off(Phaser.Core.Events.READY, handleReady);
            for (const disposeCallback of disposeCallbacks.reverse()) {
                try { disposeCallback(); } catch (disposeError) { console.warn(disposeError); }
            }
            game.destroy(true);
        };
    }, [onCreateGame, backgroundColor]);

    return <div ref={containerRef} className={className ?? "canvas-host"} />;
}

export default BasePhaserViewer;
