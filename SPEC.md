# Project Spec

> **This is the source of truth for the project.** It defines the durable,
> cross-feature architecture, systems, conventions, and decisions. Feature specs
> in `_specs/` are derived **from** and constrained **by** this document.
>
> **Read this before speccing, planning, or executing any feature.** If a request
> conflicts with this spec, flag it before proceeding. When a landed feature
> changes anything below, update this file to match what was built.

---

## Architecture & Module Layout  _(current-state — replace/merge)_
_Top-level structure, entry points, how the app is built and run. How modules are
organized and depend on each other._

- PhaserTemplate is the **Phaser game platform** of the multi-platform starters (BabylonJS is the default game
  platform; ThreeJS, Phaser, Unity WebGL, Unreal Engine WASM and Generic Engine are the others): a Phaser 4 2D starter
  copied from ThreeTemplate, whose only real difference is what renders on the `/play` route. Phaser renders with
  WebGL and falls back to Canvas (`Phaser.AUTO`); it has no WebGPU renderer.
- `src/main.tsx` → `src/app.tsx` (router; Home eager, `/play` lazy in the `phaser` chunk). `src/phaser/` holds the
  Phaser host:
  - `system/viewer.tsx` (`BasePhaserViewer`: one `Phaser.Game` per mount in its own host element — `type:
    Phaser.AUTO`, `scale.mode: Phaser.Scale.RESIZE`, `backgroundColor`, Arcade Physics with no gravity, `scene: []` —
    handed to the scene viewer on the game's `ready` event; `game.destroy(true)` on teardown);
  - `system/phaser.tsx` (`PhaserSceneViewer`, the registration file: navigation state → the toolkit's `ToolkitScene`
    and every registered `Phaser.Scene` game mode added → the named one started; it imports each library game mode
    once, `import "../classes/DefaultGameMode";`);
  - `system/platform.tsx`, `system/sceneload.ts`;
  - `globals.ts` (engine-free `GameManager`: `import type` only from Phaser; `EventBus` is the toolkit's bus);
  - `classes/UnderConstruction.ts` (the "Under Construction" starter scene Home opens — a `SceneController`) and
    `classes/SharpCanvas.ts` (`sharpenCanvas`, which draws a game mode at the screen's full resolution);
  - `classes/DefaultGameMode.ts` (the sample game — a `SceneController` — and the Blank Canvas starting point) and
    `classes/PlayerMover.ts` (its player `ScriptComponent`);
  - `mount.tsx` (`PhaserMount`, the SSR-safe lazy mount for other hosts).
- **`@phaserjs-toolkit/next`** (the Babylon Toolkit programming model on Phaser, a port of `@threejs-toolkit/next`)
  supplies `SceneManager`, `SceneController`, `ScriptComponent` (`/scenemanager`), the host scene `ToolkitScene`
  (`/toolkitscene`, the only toolkit module the browser loads that imports Phaser at run time) and the message bus with its contract
  (`/messaging`, `/protocol`). There is no `src/messaging/` folder any more, as on ThreeTemplate.
- `src/chrome/` is the React chrome (splash, loading, overlay); `src/scripts/` holds the project's own game modes.
- `server/` holds everything the game server runs: the launcher `start-game-server.mjs`, the session module and its
  Node build config. `server/dedicated-session.ts` is the networked sample's dedicated session module, built by
  `npm run build:server` (`server/vite.server.config.ts`, an SSR build for Node) into the git-ignored `dist-server/dedicated-session.js`; everything
  is bundled except `jsdom` and `phaser`, which Node resolves from `node_modules`. It is never part of the browser
  build. The launcher is shared with AppTemplate and ThreeTemplate, identical outside its template settings block
  (`GAME_ID`, `DEDICATED_SCENE`, `REQUIRED_DEDICATED_FILE`; D1 of plan `starter-game-server-setup`).
- Assets live in `public/` and are loaded by a scene's `preload()` with Phaser's loader. There is no scene file:
  `sceneUrl` is accepted in the navigation state and ignored. `public/samples/under-construction/` holds the
  starter scene's picture (`under-construction.webp`, 3840×2160, about 0.9 MB) and a `readme.md` that says how to make it again.
- `src/config/codewrx.ts` holds the codewrx badge settings (`SHOW_CODEWRX_BADGES`, `REMIX_REPOSITORY_URL`); `src/chrome/codewrx-badge.tsx` (with the pure `codewrx-badge-link.ts` and `codewrx-badge.css`) is rendered by `src/app.tsx` after the routes and shows at the bottom center of every page but `/play`: a slim two-part label, 20 px tall with a 44 px tap area; the "codewrx" part has the platform's color (`PLATFORM_COLOR` in `src/chrome/loading.tsx`). The four badge files are identical in all starters.
- `src/components/SampleOnlineMenu.tsx` is the sample online menu (sign in, save, post a score, buy a test item through
  the Discord Game Client), lazy-loaded by `app.tsx` only when `src/config/game-backend.json` names a game.

## Game Systems  _(current-state — replace/merge)_
_Each system, its responsibility, and its boundaries (what it owns vs. what it
delegates). One subsection per system._

### Scene viewer

- **Owns:** the Phaser game and the start of the game mode. It reads `gameMode` and `auxiliaryData` from the
  navigation state (router state first, the session-stored copy after a reload), and in development from
  `?mode=<GameMode>`. On the game's `ready` event it adds the toolkit's `ToolkitScene` once and every `Phaser.Scene`
  class registered with `SceneManager` (none started), so a running scene can `this.scene.start()` another by key. A
  name that is not a registered game mode (`SceneController` or `Phaser.Scene` subclass — script components are
  registered too) warns and starts `DefaultGameMode`.
  - A **`SceneController`** game mode starts as `game.scene.start("ToolkitScene", { gameMode, auxiliaryData })`:
    `ToolkitScene.preload` binds the component loop to the scene, makes a `Container` named `GameMode`, constructs the
    controller on it and calls its optional `loadAssets(load, auxiliaryData)`; `create` awaits
    `preCreateScene(auxiliaryData)` (`createScene` runs with every component paused). The controller lifts the splash
    itself: `SceneManager.HideSplashScreen` posts `OnLoadComplete` once the scene renders smoothly, no earlier than its
    `scenePrewarmDurationMs` (`DefaultGameMode` sets 0).
  - A plain **`Phaser.Scene`** game mode starts directly, with the auxiliary data (an object) as its `init` / `create`
    data, and `OnLoadComplete` is posted on the first `postrender` after its `create` ran.
  - Loading, both kinds: the started scene's loader `progress` (0–1) is posted as `OnLoadProgress`
    `{ percent, message }` (percent 0–95, posted only when the whole percent changes).
  - Development only: `GameManager.SetDebugState({ game, scene })` and `window.GameManager`. `DebugState` is
    `{ game: Phaser.Game; scene: Phaser.Scene | null }`: `scene` is null until an added scene's `create` runs, then the
    scene created last — `ToolkitScene` for a `SceneController` game mode, the game mode scene itself otherwise; the
    whole state is null after teardown. The App Builder's probe reads `game.isRunning`, `game.loop.frame` and
    `scene.children.list.length`.
- **Boundaries:** game logic lives in a game mode, never in the viewer. Never two games alive: each mount creates one
  and destroys it on unmount (a `SceneLoad` remounts the viewer).

### Game modes

- **Owns:** gameplay. A game mode is a `SceneController` subclass from `@phaserjs-toolkit/next/scenemanager` in its own
  file (constructor `(transform, scene, properties = {}, alias = "<Name>")`, optional `loadAssets(load, data)`,
  `createScene(data)`, the script-component hooks `update`, `late`, `destroy` …), registered on import with
  `SceneManager.RegisterClass("<Name>", <Name>);`. Behaviour on game objects is a `ScriptComponent` attached with
  `new <Component>(gameObject, scene, properties)` and registered the same way. Class name, file name and registered
  name are identical. Library classes live in `src/phaser/classes/`, project ones in `src/scripts/`, each imported once
  by `src/phaser/system/phaser.tsx`.
  - Plain `Phaser.Scene` subclasses (`super("<Name>")`, the same `RegisterClass` line) still work as game modes. Script
    components attached inside one tick only if that scene calls `ScriptComponentLoop.Bind(this)` (in `preload` or
    `create`); `ToolkitScene` does this for controllers.
  - `DefaultGameMode` (a `SceneController`): a top-down field (a tiled ground drawn into a texture in `loadAssets`), a
    player with Arcade Physics moved by its `PlayerMover` script component (arrow keys or WASD, `speed` property in
    pixels per second), gems that pulse, score and respawn, and a camera that follows within the world bounds. It posts
    `game:score` `{ score }` once at start and then only when the score changes, pauses / resumes the host scene on
    `game:pause` `{ paused }` (physics, tweens and components stop), answers `demo:ping` with `{ pong: true }`, and
    removes its bus handlers in `destroy`.
  - `UnderConstruction` (a `SceneController`): the starter scene Home's **PLAY** button opens, the stand-in a project
    replaces with its own game. It shows `under-construction.webp`, a 3840×2160 picture of the BabylonJS starter scene,
    framed as that scene's camera frames it (full height, centered; a wider screen is filled from side to side, and a
    narrow one moves just far enough to keep the sign in view). The picture is drawn into a texture of exactly the
    canvas's size with the browser's high-quality filter, and drawn again on every `resize`. A particle emitter adds about
    60 drifting dust motes, the only motion; `prefers-reduced-motion: reduce` slows them. It has no player, input or
    physics, posts no `game:score`, pauses on `game:pause`, answers `demo:ping` with `{ pong: true }`, and removes its
    handlers in `destroy`. It looks the same on WebGL and Canvas.
  - `sharpenCanvas(game)` (`SharpCanvas.ts`): makes the canvas one pixel per screen pixel (up to 3 per CSS pixel) while a
    game mode runs, and returns the function that restores the viewer's `Scale.RESIZE`. `scene.scale.width` / `height` are
    then device pixels. Only `UnderConstruction` uses it; the sample games keep their CSS-pixel canvas.
- **Boundaries:** no binary assets in the library classes; assets a game needs go in `public/`
  (`UnderConstruction`'s picture is in `public/samples/under-construction/`).

### Networked sample

- **Owns:** the multiplayer reference, on `@phaserjs-toolkit/next/networking` and the local Discord Game Server.
  - `NetworkGameMode` (extends `DefaultGameMode`, reusing its textures and field): loads `@colyseus/sdk` dynamically,
    creates a `NetworkRunner` and starts `GameMode.Shared` on the session `phaser-template-sample` (game ID
    `phaser-template`), or `GameMode.Host` / `GameMode.Client` with `?net=host|client`, or joins the dedicated session
    `phaser-template-dedicated` (scene property `phaser-sample`) as `GameMode.Client` with `?net=dedicated`. The same
    class runs on the server: when `SceneManager.IsHeadless(this.scene)` its `createScene` only builds the arena (the
    headless runtime starts the runner), and its teardown skips the browser-only keyboard and stats cleanup. Shared: each tab spawns its own
    player; Host: the host spawns a player per joiner in `onPlayerJoined` and despawns it in `onPlayerLeft`. Held keys
    (WASD / arrows, tracked by `keydown` / `keyup` on the window) become the input struct in `onInput`. The server
    address, game ID and token come from the Discord Game Client with a Game Backend, else `ws://localhost:2567` and the
    development `?token=`. A clean leave on `pagehide` removes the tab's player from the others at once. F8 toggles
    `NetworkStats` (created hidden); a lost session shows `NetworkNoticeBanner`. The overlay's Pause does nothing here
    (a shared session cannot pause); it answers `demo:ping`.
  - `NetworkPlayer` (`NetworkBehaviour`): moves its container in `fixedUpdateNetwork` from `getInput` (320 px/s,
    clamped to the world, stopped by the arena's walls); `NetworkTransform` replicates `x` / `y`. Networked `score` (`Networked.int()`) and
    `gemGenerations` (`Networked.array(Networked.int(), 8)`). Local player blue and named "You", remote orange and named
    "Player N"; the label shows the score and is rewritten only when it changes; the local player's page posts
    `game:score` only on a change.
  - `NetworkSampleConfig`: the IDs, the input struct (`moveX`, `moveY` floats), the runtime prefab (a `Container` with a
    tinted disc and a label, carrying `NetworkObject` with `destroyWhenStateAuthorityLeaves`, `NetworkTransform`,
    `NetworkPlayer`; on the server a bare container), spawn / despawn helpers (`spawnNetworkSamplePlayer` returns the
    `NetworkObject`), the disc texture, and the arena: queued in `loadAssets` in the browser, read with
    `SceneManager.ReadSceneFile` on the server.
  - The arena: `public/maps/sample-arena.json`, a Tiled map of 75 × 50 tiles of 32 px (2400 × 1600) whose `walls` layer
    (border, blocks and bars, tileset `arena-walls`, image `public/maps/arena-walls.png`) is drawn in the browser and
    collides on both sides. `NetworkArena` (`src/phaser/classes/NetworkArena.ts`) marks the wall tiles colliding and
    moves a player one axis at a time, flush against colliding tiles, once per network tick on whichever peer has state
    authority (the dedicated server, the host, or the Shared driver); `NetworkTransform` replicates the result. Gems
    whose place lands on a wall are re-hashed deterministically.
  - `server/dedicated-session.ts`: `startDedicatedSession(context)` calls `installHeadlessEnvironment()`, imports the
    sample classes dynamically (they import Phaser, which needs the shim first) and returns
    `startDedicatedServerSession(context, { gameMode: "NetworkGameMode", registerGame,
    startArguments: createNetworkSampleStartArguments(), onRunnerStarted })`; `registerGame` runs
    `registerNetworkSample()` and registers `NetworkGameMode`, and the `onRunnerStarted` callbacks spawn a player per joiner
    and despawn it when they leave. In dedicated mode the server has state authority, collects gems and raises scores.
  - `server/start-game-server.mjs` (`npm run game-server`, which runs `npm run build:server` first): the Discord Game
    Server with a local test sign-in and the on-demand dedicated scene `{ name: "phaser-sample", gameId:
    "phaser-template", sceneRoot: "public/maps/", sceneFile: "sample-arena.json", sessionModule:
    "dist-server/dedicated-session.js", maxPlayers: 8, onDemand: true, idleSeconds: 60 }`, printing two
    `/play?mode=NetworkGameMode&token=…` URLs (Shared) and two `…&net=dedicated&token=…` URLs (dedicated) on
    `PLAY_ORIGIN` (default `http://localhost:5173`). The game ID and the dedicated scene sit in its template settings
    block; it warns at start when `dist-server/dedicated-session.js` is missing (run `npm run build:server`).
- **Boundaries:** per-frame values never cross the bus. The sample online menu's "Join a room" opens it with the Discord
  Game Client's connection. The server-side module imports no chrome; `NetworkGameMode` imports `NetworkStats` and
  `NetworkNoticeBanner`, but never shows them when `SceneManager.IsHeadless(this.scene)`.

### Message bus

- **Owns:** messages between the game and the React chrome. `GameManager.EventBus` (the same instance as
  `SceneManager.EventBus`) is the toolkit's page-wide `WindowMessageBus` from `getSharedMessageBus()` in
  `@phaserjs-toolkit/next/messaging`: the Babylon Toolkit EventBus API (`OnMessage`, `PostMessage`, `RemoveHandler`,
  `ResetHandlers`, `Dispose`) plus `Request` and `Reply`, with the envelope of the shared `protocol.ts`
  (`{ source: "eventbus", message, data?, binary?, requestId? }`). Delivery is asynchronous, through
  `window.postMessage`, as on ThreeJS; a request times out after 5000 ms by default.
- **Messages the template uses:** `OnLoadProgress`, `OnLoadComplete` (viewer → splash), `game:score` (game →
  overlay), `game:pause` (overlay → game), `demo:ping` (overlay → game, request), `SceneLoad` `{ gameMode,
  auxiliaryData?, title?, color? }` (game → host: restart the game with another game mode).
- **Boundaries:** discrete events only. Per-frame values never cross the bus (Game UI Performance).

## Conventions  _(current-state — replace/merge)_
_Naming, file/folder organization, script-component patterns, state management,
styling, error handling, testing patterns actually used in this repo._

- Prefer ESM imports throughout; import Phaser as `import Phaser from "phaser";`. The chrome (`src/chrome/`),
  `globals.ts`, `platform.tsx` and `sceneload.ts` never import Phaser at run time (`import type` only), and import from
  the toolkit only `@phaserjs-toolkit/next/messaging`, which has no Phaser import.
- The message contract is the toolkit's `protocol.ts` (`@phaserjs-toolkit/next/messaging` or `/protocol`), word for word
  the same as the other toolkits' and templates' copies; change it in all of them or none.
- Home and everything it imports stay Phaser-free: the engine loads only with the `/play` chunk. `vite.config.ts` puts
  the toolkit's `dist/messaging/` in its own small `toolkit-messaging` chunk, `node_modules/phaser` and the rest of
  `@phaserjs-toolkit/next` (including `ToolkitScene`) in the `phaser` chunk, and `vite-engine-chunk-guard.ts` fails the
  build if a page-load chunk imports the `phaser` chunk or bundles any Phaser module itself.
- React chrome keeps only discrete state: the splash and overlay change state on bus events, never per frame, and
  all their motion is CSS.
- Every build output path is lowercase (`vite-lowercase-output.ts`); the build fails if any output file — `public/`
  included — has an uppercase letter. Name new `public/` files and their references in lowercase.
- HMR dials `wss://<host>:443` only in a hosted preview (detected from `REPL_ID` / `REPLIT_DEV_DOMAIN`, or forced with
  `VITE_HMR_CLIENT_PORT`); locally it uses Vite's defaults.
- The codewrx badge lives in `app.tsx`, never in Home: keep it when Home is redesigned, remove it only with `SHOW_CODEWRX_BADGES = false`, and keep the line `export const REMIX_REPOSITORY_URL: string = "…";` in that exact form, because Share writes it before it builds.

## Decisions  _(append-only log)_
_Architectural decisions and their rationale — the "why", so future features don't
relitigate settled choices. Append new entries; supersede rather than delete._

- **Phaser game platform (2026-12-15):** created from ThreeTemplate's app shell (home page, splash, loading screen,
  overlay, router, navigation adapter, badge, online menu).
  - Renderer: `Phaser.AUTO` — WebGL, with the Canvas fallback Phaser 4.3 makes when WebGL cannot be created. Phaser has
    no WebGPU renderer.
  - Game modes are plain `Phaser.Scene` subclasses with a template-owned name registry (`SceneManager`), mirroring the
    ThreeJS template's `SceneManager.RegisterClass` form so the App Builder's scaffold works unchanged.
  - The message bus is a template-owned in-page `LocalMessageBus` over the shared `src/messaging/protocol.ts`; no
    engine library supplies one.
  - Removed from the ThreeJS copy: Blender `content/`, the GLB loader and decoders, `vite-scene-content.ts`,
    `vite-three-decoders.ts`, and the networked sample (`NetworkGameMode`, `NetworkPlayer`, `NetworkSampleConfig`, the
    dedicated session module, `npm run game-server`). The networked sample was built on the ThreeJS toolkit's
    networking runtime (runner, networked transform, headless dedicated server), which has no Phaser counterpart; the
    sample online menu stays without its "Join a room" button.

- **Phaser game platform on the toolkit (2026-12-16):** the template runs on `@phaserjs-toolkit/next` (plan
  `phaser-toolkit`, decisions D4, D5, D8, D9). Supersedes the 2026-12-15 entries on the registry, the bus and the
  networked sample.
  - Game modes are `SceneController`s run by the toolkit's `ToolkitScene`, with `ScriptComponent`s on game objects —
    the BabylonJS / ThreeJS programming model. `SceneManager.RegisterClass` also accepts a `Phaser.Scene` subclass, and
    the viewer starts those directly, so plain-scene game modes keep working. The template's own `SceneManager`
    registry (`system/scenemanager.ts`) is deleted.
  - The bus is the toolkit's `WindowMessageBus` (`getSharedMessageBus()`, asynchronous `postMessage` delivery, as on
    ThreeJS). The template's `LocalMessageBus` (`system/messagebus.ts`) and `src/messaging/` are deleted:
    `protocol.ts` comes from the toolkit, and `FrameMessageBus.ts` / `GameClientBridge.ts` were imported by nothing
    (ThreeTemplate has no `src/messaging/` either).
  - `DebugState` keeps `{ game, scene }`; `scene` is `ToolkitScene` for a controller, so the App Builder's probe is
    unchanged. `DefaultGameMode` stays the Blank Canvas, now a `SceneController` with a `PlayerMover` component.
  - The networked sample is no longer "without a Phaser counterpart": the toolkit ports the ThreeJS networking runtime,
    and the sample returns in a later task of the same plan.
  - `DefaultGameMode` sets `scenePrewarmDurationMs` to 0: the toolkit's 2500 ms default hides 3D shader warm-up, which
    Phaser does not need, and the splash lifted on the first frame before.

- **Networked Phaser sample (2026-12-16):** the networked sample returns on `@phaserjs-toolkit/next/networking` (plan
  `phaser-toolkit` T5, D6, D7), mirroring ThreeTemplate's without its dedicated session.
  - Gems are per player and deterministic: a gem's place is a hash of the player id, its slot and how many times the
    slot was collected (`gemGenerations`, networked), so every peer agrees where a player's gems are, the state
    authority collects them and raises the networked `score`, and only the player's own page draws them. Shared gems
    would need a networked object per gem and an owner to arbitrate pickups; out of scope for the sample.
  - Players move their container directly (no Arcade body): `NetworkRigidbody` is not in toolkit 1.0.0, and a
    `NetworkTransform` replicates a node the game moves itself.
  - `@colyseus/sdk` gets its own lazy `colyseus` chunk in `vite.config.ts`, so the landing page never downloads it (it
    was riding in the eager vendor chunk).
  - `DefaultGameMode` exposes `createField()`, `pingHandler` and its size / texture constants so the networked mode
    reuses them.

- **Dedicated Phaser server (2026-12-16):** the networked sample gains a dedicated (Server-mode) session hosted by the
  Discord Game Server through `@phaserjs-toolkit/next/headless` (plan `phaser-dedicated-server` D1–D7), mirroring
  ThreeTemplate's `three-sample`.
  - One `NetworkGameMode` runs in the browser and on the server; drawing happens only when not headless, and the map
    comes from the loader in the browser and `SceneManager.ReadSceneFile` on the server.
  - Walls are resolved in the per-tick movement step on the authority, not by an Arcade body on the player: an Arcade
    body moves at render rate, outside the network tick, and would fight `NetworkTransform`. It assumes a per-tick step
    shorter than a tile.
  - `jsdom` and `phaser` stay external in the server build, so Phaser evaluates after the shim; `jsdom` is a
    development dependency because only `build:server` and `game-server` use it.

- **Under Construction placeholder (2026-12-19):** Home's button opens `UnderConstruction`, a static placeholder scene,
  instead of the gem game, so a new project starts on a polished stand-in that it replaces with its own game mode
  (plan `under-construction-scene`). `DefaultGameMode` stays the sample game and the fallback for an unknown name.
  - Its art is generated (KIE `nano-banana-3`) into `public/samples/under-construction/`, with the prompts in that
    folder's `readme.md` so the set can be regenerated; the sign's words are Phaser Text, never baked into an image.
  - Its normal maps are derived at run time from each texture's brightness (a Sobel filter in
    `UnderConstructionLayout.ts`) instead of shipped as files: no image tooling or extra downloads. They are green-up,
    because Phaser lights in y-up GL space.
  - Lights, filters and glows run only on WebGL; on Canvas the baked-light art is the finished image.

- **Fitted sign lettering and codewrx prints (2026-12-19, supersedes the sign part of the entry above):** the sign's
  words are no longer Phaser Text: they are drawn from string constants into one texture and mapped onto the sign's
  perspective face with a homography, because Phaser Text can only rotate and scale, and the face's top and bottom
  edges differ by about 8°. They stay editable code text, never baked into generated art. The codewrx logo prints use
  the official SVG, drawn and wrapped in code rather than regenerated, for the same reason. Each print
  is fitted between two painted lines rather than on one cylinder or sphere, because the generated art is not one
  consistent projection (the can band's top edge is flatter than its bottom), and the eye judges a print against
  those lines.
- **A still camera and steady lights (2026-12-19):** the parallax drift and the work-light flicker were removed at
  the user's request. A single painted backplate holds the floor, so swaying the props at different rates from it
  slid them across the floor, and moving or dimming the lights over run-time normal maps made highlights crawl over
  the lettering and the props. Only the dust moves.
- **Sign lettering drawn as text at screen resolution (2026-12-19):** bending the words pixel by pixel into a texture
  that the GPU then shrank about 3.5× (no mipmaps) left the strokes soft and wavy. Each line is now drawn as vector
  text through the face's fit, matched at the line's centre, at one texture pixel per screen pixel, and redrawn on
  resize.
- **Shared launcher (2026-12-20):** the launcher's template-specific values moved into one marked settings block, so
  `server/start-game-server.mjs` is the same file in AppTemplate, PhaserTemplate and ThreeTemplate outside it, and
  it warns at start when the file a dedicated join needs is missing (plan `starter-game-server-setup` D1, D2). Only
  the three toolkit starters carry `@codewrx/discord-game-server`; Unity, Unreal and Generic use their engine's own
  networking.

- **Under Construction Home and shared loading screens (2026-12-22):** the six codewrx starters share one landing page and
  one set of loading screens; only the logo and the starter scene differ.
  - Home (`src/pages/Home.tsx`, `Home.css`) is the same page in all six: the centered platform logo with the
    **PLAY** button (`.splash-play`) under it, which opens the starter scene. Its tile has the platform's
    color (`PLATFORM_COLOR` in `src/chrome/loading.tsx`) and takes the splash orange (`--splash-accent`) under the
    pointer. BabylonJS and Generic, whose own color is that orange, take purple and navy blue. Its click handler is
    the recipe for starting a game (`navigate('/play', …)`), written for this platform. Nothing else is on the page. A game
    replaces it.
  - `src/chrome/splash.css` is byte-identical in all six and styles both the preloader and the splash. Both draw
    `src/assets/platform-logo.svg` with the `.splash-logo-image` rule (180 × 208 artwork, 150 px wide, centered), so the logo does not
    move when the splash takes over. Change the logo's size or place only in that rule.
  - `index.html` links `splash.css` and marks the /play page (`play-route`), so the page has the splash background before
    React draws. The background color is the one part of that look that differs per platform: `--splash-background` in
    `src/chrome/splash-colors.css`, chosen to suit the logo. `splash.css` imports it and the viewer's CSS uses it.
  - The overlay is below the splash (z-index 1002 and 9999). `src/chrome/overlay.css` is byte-identical in
    all six. Top right: `PLATFORM_NAME` (`src/chrome/loading.tsx`), 5 px from both edges; a game puts its own title there.
    Top left: **Pause / Resume** (posts `game:pause` `{ paused }`) and **Ping** (`demo:ping`), with the answer below.
  - The starter scene behaves the same on every platform: the camera and lights are still, about 60 dust motes drift slowly
    up through the sunlight, `game:pause` freezes them, and `demo:ping` is answered, also while paused.
    The dust is a particle emitter (`src/phaser/classes/UnderConstruction.ts`).
  - The starter scene is `public/samples/under-construction/`: the picture; the scene itself is built in `src/phaser/classes/UnderConstruction.ts`.
    `src/config/underConstruction.ts` (the same file in all six) builds its URLs. `VITE_UNDER_CONSTRUCTION_URL`, the address of
    a copy of that folder, replaces the local folder. README.md lists the headers such a host must send.
- **The starter scene is a picture of the BabylonJS one (2026-12-22, supersedes the painted scene of 2026-12-19):** the user
  asked for the Phaser scene to look exactly like the BabylonJS version. Generated art could only approximate its angles,
  and lights and filters over it softened it. Phaser draws 2D, so it now shows a 3840×2160 picture taken from the BabylonJS
  scene with live dust on top. The painted sprites, their normal maps, lights, filters, sign lettering and logo prints,
  and `UnderConstructionLayout.ts` are gone.
  - The canvas was also half the screen's resolution on Retina displays, because `Scale.RESIZE` works in CSS pixels.
    `sharpenCanvas` fixes that per game mode. It is not the viewer's default because it changes `scale.width` / `height`
    to device pixels, which would halve the apparent size of a game written for CSS pixels.

## Dependencies  _(current-state — replace/merge)_
_Runtime and build dependencies with versions, and why each is here. Nothing new
lands without an entry._

- **phaser** `^4.3.0` — the engine (WebGL / Canvas renderer, scenes, Arcade Physics, loader, input, tweens). Types ship
  in the package.
- **@phaserjs-toolkit/next** `3.3.0` (npm) — the Babylon Toolkit programming model on Phaser: `SceneController`,
  `ScriptComponent`, `SceneManager`, `ToolkitScene`, the message bus, the Fusion-style networking and the headless
  dedicated-server session. Installed from npm like any dependency; to try an unpublished workspace build, run
  `node PhaserToolkit/scripts/install-local.mjs StarterProjects/PhaserTemplate`.
- **react**, **react-dom**, **react-router-dom** — the app shell and routing.
- **@colyseus/sdk** `^0.18.10` — the Colyseus client the toolkit's `ColyseusTransport` uses; loaded only by the
  networked sample (dynamic import, own chunk).
- **@codewrx/discord-game-client** `3.3.0` — the Discord Game Client behind the sample online menu (loaded only with a
  Game Backend).
- **@codewrx/discord-game-server** `3.3.0` (dev) — the Discord Game Server package the three toolkit starters (App,
  Phaser, Three) carry; `npm run game-server` runs it for the networked sample and hosts its dedicated session through
  `sessionModule`.
- **jsdom** `^29.1.1` (dev) — the DOM `@phaserjs-toolkit/next/headless` installs so Phaser runs in Node; needed by
  `npm run build:server` (left external) and by the game server that loads `dist-server/dedicated-session.js`.

---

## How to update this spec

This file is an initial **seed scaffold**. Sections carry a mode tag in their
heading — follow it exactly when writing back:

- **`(current-state — replace/merge)`** — Architecture, Game Systems, Conventions,
  Dependencies. These describe *what is true now*. On the first real content,
  **remove the seed placeholder** and write the actual content. On later features,
  **merge/replace** so the section keeps matching the shipped code — never leave
  stale text, never let it contradict reality.
- **`(append-only log)`** — Decisions. **Append** a new entry (newest last);
  preserve history. To reverse a past decision, add a new entry that supersedes it
  — do not delete the old one.

Add a new Game System as its own subsection under Game Systems. Record every new
dependency (with version + why) under Dependencies as part of the task that
introduces it.

## How this spec stays true (the spec-driven loop)

- **bt-spec (read down):** reads this file, aligns the feature to it, flags
  conflicts, and records a `spec_impact` classification in the feature spec.
- **bt-plan (read down):** treats this file as a required analysis input; the plan
  must conform. For spec-impacting features it appends an explicit
  **`Update SPEC.md`** task so the write-back is tracked.
- **bt-execute (write up):** reads this file before each task, flags any divergence
  from reality, and runs the `Update SPEC.md` task through the same verifier gate
  as every other task — this file is never allowed to silently drift.
