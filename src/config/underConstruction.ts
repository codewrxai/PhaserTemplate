/**
 * Where the Under Construction starter scene loads from. This file is the same in all six codewrx starters.
 *
 * The scene ships with the app in `public/samples/under-construction/`. To host it elsewhere, such as an S3 bucket, copy that
 * folder there and set `VITE_UNDER_CONSTRUCTION_URL` in `.env` to the folder's address (see `.env.example`).
 */

/** The folder used while `VITE_UNDER_CONSTRUCTION_URL` is not set, relative to the app root. */
const LOCAL_FOLDER: string = "samples/under-construction/";

/** The configured folder, always with a trailing slash. */
const sceneFolder: string = ((import.meta.env.VITE_UNDER_CONSTRUCTION_URL ?? "").trim() || LOCAL_FOLDER).replace(/\/*$/, "/");

/**
 * The absolute URL of one of the starter scene's files.
 * @param fileName The file's path inside the folder, for example `"index.html"`.
 * @returns The URL, under the app root (whatever prefix the app is served at) or on the configured host.
 */
export function underConstructionUrl(fileName: string): string {
    const appRoot: URL = new URL(import.meta.env.BASE_URL, window.location.href);
    return new URL(fileName, new URL(sceneFolder, appRoot)).href;
}
