import Phaser from "phaser";

/** The most device pixels drawn per CSS pixel. Above this the eye sees no difference and the GPU fills far more. */
const DEVICE_PIXEL_RATIO_MAXIMUM = 3;

/**
 * Makes the game draw one pixel for every pixel of the screen, so it is as sharp as the screen allows. The viewer's
 * `Phaser.Scale.RESIZE` sizes the canvas in CSS pixels, which a high-density (Retina) screen then stretches.
 *
 * While this is on, the game's size (`scene.scale.width` / `height`) is in device pixels: twice the CSS size on a
 * Retina screen. A game mode lays itself out from that size, or zooms its camera by the ratio, on each
 * `Phaser.Scale.Events.RESIZE`. The canvas follows its parent and the screen, also while the scene is paused.
 * @param game The running game.
 * @returns A function that gives the canvas back to `Phaser.Scale.RESIZE`; call it in the game mode's `destroy`.
 */
export function sharpenCanvas(game: Phaser.Game): () => void {
    const scale: Phaser.Scale.ScaleManager = game.scale;
    const parent: HTMLElement | null = game.canvas.parentElement;
    if (parent == null) return () => {};
    let fittedWidth: number = 0;
    let fittedHeight: number = 0;
    let fittedRatio: number = 0;

    /** Fits the canvas when the parent's size or the screen's density changed. Runs before a frame, so no frame is blank. */
    const fit = (): void => {
        const ratio: number = Math.min(window.devicePixelRatio || 1, DEVICE_PIXEL_RATIO_MAXIMUM);
        const width: number = Math.round(parent.clientWidth * ratio);
        const height: number = Math.round(parent.clientHeight * ratio);
        if (width === 0 || height === 0) return;
        if (width === fittedWidth && height === fittedHeight && ratio === fittedRatio) return;
        fittedWidth = width;
        fittedHeight = height;
        fittedRatio = ratio;
        scale.resize(width, height);
        // Set last: it writes the canvas's CSS size from the size above
        scale.setZoom(1 / ratio);
    };

    scale.scaleMode = Phaser.Scale.NONE;
    fit();
    game.events.on(Phaser.Core.Events.PRE_STEP, fit);

    return (): void => {
        game.events.off(Phaser.Core.Events.PRE_STEP, fit);
        scale.scaleMode = Phaser.Scale.RESIZE;
        scale.zoom = 1;
        game.canvas.style.width = "";
        game.canvas.style.height = "";
        scale.refresh();
    };
}
