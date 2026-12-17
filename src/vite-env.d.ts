/// <reference types="vite/client" />

/** Environment variables the template reads (set them in `.env` files or the host's settings). */
interface ImportMetaEnv {
  /** Base URL of the hosted scene files, with a trailing slash. Defaults to `/scenes/`, served from `content/export/` in development. */
  readonly VITE_SCENE_BASE_URL?: string;
}
