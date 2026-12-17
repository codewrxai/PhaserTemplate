import type { Connect } from "vite";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { isGzipEncodedUrl } from "./gzip-encoding.ts";
import { LOWERCASE_HASH_CHARACTERS, lowercaseAssetFileName, lowercaseChunkFileName, lowercaseEntryFileName, lowercaseOutputGuardPlugin } from "./vite-lowercase-output.ts";
import { engineChunkGuardPlugin } from "./vite-engine-chunk-guard.ts";

// MIME type map for all common web game / media asset extensions.
// Strips query strings before matching so ?v=123 cache-busters don't break lookups.
const MEDIA_MIME_TYPES: Record<string, string> = {
  // Data (tilemaps, atlases, bitmap fonts)
  ".json":   "application/json",
  ".xml":    "application/xml",
  // Images — raster
  ".png":    "image/png",
  ".jpg":    "image/jpeg",
  ".jpeg":   "image/jpeg",
  ".webp":   "image/webp",
  ".gif":    "image/gif",
  ".bmp":    "image/bmp",
  ".tiff":   "image/tiff",
  ".tif":    "image/tiff",
  ".avif":   "image/avif",
  ".ico":    "image/x-icon",
  ".svg":    "image/svg+xml",
  // Images — compressed textures
  ".ktx":    "image/ktx",
  ".ktx2":   "image/ktx2",
  // Audio
  ".mp3":    "audio/mpeg",
  ".ogg":    "audio/ogg",
  ".wav":    "audio/wav",
  ".aac":    "audio/aac",
  ".flac":   "audio/flac",
  ".m4a":    "audio/mp4",
  ".opus":   "audio/opus",
  ".weba":   "audio/webm",
  // Video
  ".mp4":    "video/mp4",
  ".m4v":    "video/mp4",
  ".webm":   "video/webm",
  ".ogv":    "video/ogg",
  ".mov":    "video/quicktime",
  ".avi":    "video/x-msvideo",
};

function applyMediaContentType(req: Connect.IncomingMessage, res: { setHeader: (k: string, v: string) => void }) {
  if (!req.originalUrl) return;
  const path = req.originalUrl.split("?")[0].toLowerCase();
  const ext = path.substring(path.lastIndexOf("."));
  const mime = MEDIA_MIME_TYPES[ext];
  if (mime) {
    res.setHeader("Content-Type", mime);
    res.setHeader("Access-Control-Allow-Origin", "*");
  }
}

/** Hosted sandboxes this dev server is known to run behind an HTTPS proxy on (their environment variables). */
const HOSTED_PREVIEW_ENVIRONMENT_VARIABLES: readonly string[] = ["REPL_ID", "REPLIT_DEV_DOMAIN"];

/** The HTTPS port a hosted preview's proxy serves on. */
const HOSTED_PREVIEW_HTTPS_PORT: number = 443;

/**
 * The HMR client settings: wss on the proxy's port when the dev server runs in a hosted preview (detected from its
 * environment, or forced with `VITE_HMR_CLIENT_PORT=<port>`), otherwise Vite's defaults for a local machine.
 * @returns The `server.hmr` setting.
 */
function resolveHostedPreviewHmr(): { clientPort: number; protocol: string } | undefined {
  const forcedClientPort: string | undefined = process.env.VITE_HMR_CLIENT_PORT;
  if (forcedClientPort != null && forcedClientPort !== "") return { clientPort: parseInt(forcedClientPort, 10), protocol: "wss" };
  const isHostedPreview: boolean = HOSTED_PREVIEW_ENVIRONMENT_VARIABLES.some((name: string) => process.env[name] != null);
  return isHostedPreview ? { clientPort: HOSTED_PREVIEW_HTTPS_PORT, protocol: "wss" } : undefined;
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  base: "./", // Relative: the build must boot under ANY serving prefix (shares are served at /play/<id>/, never an origin root)
  build: {
    emptyOutDir: true,
    copyPublicDir: true,
    // No module-preload helper: the generated __vitePreload helper is a module
    // shared by every chunk with dynamic imports, and rolldown can emit it into
    // the phaser chunk — forcing the eager landing entry to statically import
    // the engine. Plain import() keeps the graphs fully separate.
    modulePreload: false,
    minify: "esbuild",
    target: "esnext",
    sourcemap: false,
    rollupOptions: {
      output: {
        // Every output path is lowercase (vite-lowercase-output.ts): the Unity export lowercases the files it copies.
        entryFileNames: lowercaseEntryFileName,
        chunkFileNames: lowercaseChunkFileName,
        assetFileNames: lowercaseAssetFileName,
        hashCharacters: LOWERCASE_HASH_CHARACTERS,
        inlineDynamicImports: false,
        // Keep all Phaser code (and the toolkit's engine code) in one chunk, loaded only by /play. Remaining
        // third-party code (react, react-router, ...) gets its own chunks so shared
        // modules and vite runtime helpers are never emitted into the phaser chunk —
        // otherwise the eager landing entry would statically import the engine.
        advancedChunks: {
          groups: [
            // The toolkit's engine-free message bus, first: the splash and GameManager import it on page load, so it must
            // never land in the phaser chunk (the rest of @phaserjs-toolkit/next is engine code and goes there).
            { name: "toolkit-messaging", test: /[\\/]node_modules[\\/]@phaserjs-toolkit[\\/]next[\\/]dist[\\/]messaging[\\/]/ },
            // Vite's injected preload helper ("\0vite/preload-helper.js") is used by every chunk with dynamic imports.
            // Isolate it in its own tiny eager chunk so it is never emitted into the phaser chunk.
            { name: "preload-helper", test: /preload-helper/ },
            // React first, so no React module is ever captured by the engine group.
            // engineChunkGuardPlugin fails the build if any page-load chunk reaches Phaser.
            { name: "react", test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: "phaser", test: /[\\/]node_modules[\\/](phaser|@phaserjs-toolkit[\\/]next)[\\/]/ },
            // The Discord Game Client and supabase-js load only with the sample online menu (a project with a Game Backend), so they
            // get their own lazy chunk instead of riding in the vendor chunk every page loads.
            { name: "game-client", test: /[\\/](@supabase|GameClient|@codewrx[\\/]game-client)[\\/]/ },
            // The Colyseus client loads only when the networked sample starts (a dynamic import in NetworkGameMode), so it
            // gets its own lazy chunk instead of riding in the vendor chunk every page loads.
            { name: "colyseus", test: /[\\/]node_modules[\\/]@colyseus[\\/]/ },
            { name: "vendor", test: /node_modules/ },
          ],
        },
      }
    }
  },
  optimizeDeps: {
    include: mode === 'development' ? ["scheduler"] : [],
  },
  assetsInclude: ["**/*.wasm"],  
  server: {
    headers: {
      "Cross-Origin-Embedder-Policy": "credentialless",
      "Cross-Origin-Opener-Policy": "same-origin",
    },
    fs: {
      allow: [".."]
    },
    middlewareMode: false,
    allowedHosts: true,    // allow the .replit.dev domain through without whitelisting it
    strictPort: true,      // fail loudly if the port is taken — never silently fall back
    host: "0.0.0.0",       // bind all interfaces — required for the Replit proxy to reach it
    port: parseInt(process.env.PORT || "5173"),  // read PORT from the workflow env var
    // NO `open: true`. On a hosted sandbox there is no browser to open and no `xdg-open` to do it
    // with, so it only ever produced an `xdg-open ENOENT` error on every dev-server start.
    // The platform opens the preview itself.
    // A hosted preview is reached over HTTPS on 443, so there the HMR client must dial wss://<host>
    // rather than the ws://<host>:<port> it would infer from the dev server's own port. On a local
    // machine nothing listens on wss://localhost:443, and forcing it fills the console with
    // websocket errors and reload loops, so the default stays Vite's own.
    hmr: resolveHostedPreviewHmr(),
    // Pre-transform the whole /play entry chain so the first /play visit
    // doesn't have to crawl the engine modules mid-navigation.
    // Globs auto-pick up any new files you add under src/phaser/.
    warmup: {
      clientFiles: [
        "./src/routing/router.tsx",
        "./src/phaser/**/*.{ts,tsx}",
        "./src/scripts/**/*.{ts,tsx}",
      ],
    },

  },
  plugins: [
    react(),
    // Fails the build when any output file (bundled or copied from public/) has an uppercase letter in its path.
    lowercaseOutputGuardPlugin(),
    // Fails the build when the landing page's chunks hold or statically import Phaser (it must load only on /play).
    engineChunkGuardPlugin(),
    {
      name: "configure-response-headers",
      configureServer: (server) => {
        server.middlewares.use((_req, res, next) => {
          res.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
          res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
          next();
        });
      },
      configurePreviewServer: (server) => {
        server.middlewares.use((_req, res, next) => {
          res.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
          res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
          next();
        });
      }
    },
    {
      name: "wasm-content-type-plugin",
      configureServer(server) {
        server.middlewares.use((req: Connect.IncomingMessage, res, next) => {
          if (req.originalUrl && req.originalUrl.endsWith(".wasm")) {
            res.setHeader("Content-Type", "application/wasm");
          }
          next();
        });
      },
      configurePreviewServer(server) {
        server.middlewares.use((req: Connect.IncomingMessage, res, next) => {
          if (req.originalUrl && req.originalUrl.endsWith(".wasm")) {
            res.setHeader("Content-Type", "application/wasm");
          }
          next();
        });
      }
    },
    {
      name: "gzip-response-headers",
      configureServer(server) {
        server.middlewares.use((req: Connect.IncomingMessage, res, next) => {
          if (isGzipEncodedUrl(req.originalUrl)) {
            res.setHeader("Content-Encoding", "gzip");
          }
          next();
        });
      },
      configurePreviewServer(server) {
        server.middlewares.use((req: Connect.IncomingMessage, res, next) => {
          if (isGzipEncodedUrl(req.originalUrl)) {
            res.setHeader("Content-Encoding", "gzip");
          }
          next();
        });
      }
    },
    {
      name: "media-content-type-plugin",
      configureServer(server) {
        server.middlewares.use((req: Connect.IncomingMessage, res, next) => {
          applyMediaContentType(req, res);
          next();
        });
      },
      configurePreviewServer(server) {
        server.middlewares.use((req: Connect.IncomingMessage, res, next) => {
          applyMediaContentType(req, res);
          next();
        });
      }
    }
  ]
}))
