/// <reference types="vite/client" />

/** Environment variables the template reads (set them in `.env` files or the host's settings). */
interface ImportMetaEnv {
  /** Folder the Under Construction starter scene loads from. Defaults to the app's own `samples/under-construction/`. */
  readonly VITE_UNDER_CONSTRUCTION_URL?: string;
  /** Base URL of the hosted scene files, with a trailing slash. Defaults to `/scenes/`, served from `content/export/` in development. */
  readonly VITE_SCENE_BASE_URL?: string;
}
