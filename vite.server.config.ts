import { defineConfig } from "vite";

/** The session module's source: the dedicated server's entry into the networked sample. */
const SESSION_MODULE_ENTRY = "server/dedicated-session.ts";
/** Where the built session module goes; the launcher's `dedicated.scenes[].sessionModule` points into it. */
const SESSION_MODULE_OUT_DIRECTORY = "dist-server";
/**
 * Packages left as imports that Node resolves from this project's node_modules when the server runs the module:
 * jsdom (CommonJS, the headless DOM shim) and phaser. Phaser must stay a real import: it reads the DOM as it loads, so
 * it may only be evaluated after the session installs the shim — the sample's classes are imported dynamically for
 * that, and an external package keeps that order where a bundled one could be hoisted.
 */
const NODE_RESOLVED_PACKAGES: string[] = ["jsdom", "phaser"];

/**
 * Builds the networked sample's session module (`npm run build:server`) into dist-server/dedicated-session.js (plus
 * the chunks of what it loads lazily), an ES module the Discord Game Server imports in plain Node. Everything else —
 * @phaserjs-toolkit/next and the sample's classes — is bundled in (`ssr.noExternal`), so the toolkit's class registry is
 * one instance shared by the session and the sample.
 */
export default defineConfig({
  publicDir: false,
  build: {
    ssr: SESSION_MODULE_ENTRY,
    outDir: SESSION_MODULE_OUT_DIRECTORY,
    emptyOutDir: true,
    target: "node20",
    minify: false,
    sourcemap: false,
  },
  ssr: {
    target: "node",
    noExternal: true,
    external: NODE_RESOLVED_PACKAGES,
  },
  resolve: {
    // One copy of Phaser: the toolkit's ToolkitScene and the sample's classes must share its classes.
    dedupe: ["phaser"],
  },
});
