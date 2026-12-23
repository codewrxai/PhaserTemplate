# Phaser Game Template

The **Phaser game platform** of the multi-platform starter templates: a 2D game starter for **Phaser 4**. BabylonJS is
the default game platform; ThreeJS, Phaser, Unity WebGL, Unreal Engine WASM and Generic Engine are the others. All of
them share the same React app shell, the same navigation contract and the same message contract; the only real
difference is what renders on the `/play` route.

Phaser renders with **WebGL**, and falls back to **Canvas** when WebGL cannot be created (`type: Phaser.AUTO`).
Phaser has no WebGPU renderer.

Games are written with **[`@phaserjs-toolkit/next`](https://www.npmjs.com/package/@phaserjs-toolkit/next)**, the Babylon
Toolkit programming model on Phaser: a game mode is a `SceneController`, behaviour on game objects is a
`ScriptComponent` with the Unity-like lifecycle (`awake`, `start`, `update`, `late`, `destroy` …), and the game and the
React chrome share the toolkit's message bus — the same classes and calls as the BabylonJS and ThreeJS game platforms.

![The sample game](Screenshot.png)

## Run it

```bash
npm install
npm run dev        # http://localhost:5173 (set PORT to change it)
npm run build      # type-check and build into dist/
npm run lint
```

Open the home page and choose **Open the starter scene**: it opens `UnderConstruction`, the template's static placeholder
scene — a lit, painted building site with drifting dust, light shafts and a sign that reads "UNDER CONSTRUCTION". It
has no gameplay: it stands in until your game replaces it. The sample game (move with the arrow keys or WASD and collect
the gems) is still there at `/play?mode=DefaultGameMode`. In development, `/play?mode=<GameMode>` starts any registered
game mode.

**Replacing the placeholder:** write your game mode (see *Writing a game* below), register it in
`src/phaser/system/phaser.tsx`, then point the button in `src/pages/Home.tsx` at it —
`navigate('/play', { gameMode: '<YourGameMode>' })` instead of `'UnderConstruction'`.

## How it fits together

| Path | What it is |
|---|---|
| `src/phaser/system/viewer.tsx` | `BasePhaserViewer`: creates ONE `Phaser.Game` per mount (`Phaser.AUTO`, `Scale.RESIZE`, Arcade Physics), destroys it on teardown |
| `src/phaser/system/phaser.tsx` | `PhaserSceneViewer`: reads the navigation state, starts the named game mode — a `SceneController` through the toolkit's `ToolkitScene`, a plain `Phaser.Scene` directly — and reports loading to the splash; imports every game mode once |
| `src/phaser/classes/UnderConstruction.ts` | The static placeholder Home opens: a cover-fitted, normal-mapped, lit and filtered building-site diorama with ambient motion only (no player, no input); WebGL lit, Canvas unlit |
| `src/phaser/classes/UnderConstructionLayout.ts` | Its Phaser-free helpers: the cover-fit camera, run-time normal maps derived from the art, the sign's homography and the prints' surface model |
| `public/samples/under-construction/` | The placeholder's generated art (WebP) and `readme.md` with every prompt, to regenerate it |
| `src/phaser/classes/DefaultGameMode.ts` | The sample game (`/play?mode=DefaultGameMode`, and the fallback for an unknown name): a top-down `SceneController` with Arcade Physics, a following camera, a score and pause |
| `src/phaser/classes/PlayerMover.ts` | The sample's `ScriptComponent`: moves the player from the arrow keys or WASD |
| `src/phaser/classes/NetworkGameMode.ts`, `NetworkPlayer.ts`, `NetworkSampleConfig.ts`, `NetworkArena.ts` | The networked sample: a Shared (Host / Client, or dedicated) session with one player per tab, in a walled arena |
| `server/` | **Everything the game server runs**, in one folder (the rows below); add server-side code here, never in `tools/` |
| `server/start-game-server.mjs` | `npm run game-server`: the local Discord Game Server with local test sessions and the on-demand `phaser-sample` dedicated scene |
| `server/dedicated-session.ts`, `server/vite.server.config.ts` | The dedicated server's session module and its Node build (`npm run build:server` → `dist-server/dedicated-session.js`) |
| `public/maps/sample-arena.json`, `arena-walls.png` | The networked sample's arena: a Tiled map (75 × 50 tiles of 32 px) with a `walls` layer, read by the browser and the server |
| `src/phaser/globals.ts` | `GameManager`: `EventBus` (the toolkit's bus), `GlobalState`, `NavigateTo`, `PostProgressStatus`, `DebugState` (development) |
| `@phaserjs-toolkit/next` | `SceneManager`, `SceneController`, `ScriptComponent` (`/scenemanager`), `ToolkitScene` (`/toolkitscene`), the bus and the message contract (`/messaging`) |
| `src/chrome/` | Splash screen, preloader and the React overlay (menus go here) |
| `src/scripts/` | Your game modes |
| `public/` | Your assets (images, atlases, tilemaps, audio), loaded by a scene's `preload()` |

## The starter scene

Home's **Under Construction** link opens the starter scene in `public/samples/under-construction/`: the generated art; the scene itself is built in `src/phaser/classes/UnderConstruction.ts`.

To load it from somewhere else, such as an S3 bucket, copy that folder there and set its address in `.env` (see
`.env.example`), then restart the dev server or build again:

```bash
VITE_UNDER_CONSTRUCTION_URL=https://your-bucket.example.com/under-construction/
```

The host must allow this site to read the files (CORS: `Access-Control-Allow-Origin` for `GET`), which an S3 bucket's CORS setting does.

To start your own game instead, change the `navigate('/play', …)` call in `src/pages/Home.tsx`.

## Writing a game

A game mode is a `SceneController` in its own file, registered by name when the file is imported; behaviour on game
objects is a `ScriptComponent`. The class name, the file name and the registered name are the same:

```typescript
import Phaser from "phaser";
import { SceneController, ScriptComponent, SceneManager } from "@phaserjs-toolkit/next/scenemanager";
import type { ScriptComponentProperties, ToolkitNode } from "@phaserjs-toolkit/next/scenemanager";

/** Turns its game object from the arrow keys. */
export class ShipSteering extends ScriptComponent {
    /** Turn rate, in degrees per second. */
    private static readonly TURN_RATE: number = 180;
    /** The arrow keys; null when the page has no keyboard. */
    private cursors: Phaser.Types.Input.Keyboard.CursorKeys | null = null;

    /** Reads the arrow keys, the first frame the component ticks. */
    protected awake(): void {
        this.cursors = this.scene.input.keyboard?.createCursorKeys() ?? null;
    }

    /** Turns the ship from the held keys. */
    protected update(): void {
        if (this.cursors == null) return;
        const turn: number = Number(this.cursors.right.isDown) - Number(this.cursors.left.isDown);
        this.transform.angle += turn * ShipSteering.TURN_RATE * this.getDeltaSeconds();
    }
}
SceneManager.RegisterClass("ShipSteering", ShipSteering);

/** A ship on a starfield loaded from public/. */
export class SpaceGameMode extends SceneController {
    /**
     * Creates the game mode on the host's `GameMode` container.
     * @param transform The container the game mode lives on.
     * @param scene The host scene.
     * @param properties Host-given properties.
     * @param alias The registered name.
     */
    constructor(transform: ToolkitNode, scene: Phaser.Scene, properties: ScriptComponentProperties = {}, alias: string = "SpaceGameMode") {
        super(transform, scene, properties, alias);
    }

    /**
     * Queues the assets from public/ in Phaser's `preload`; the splash screen shows the progress.
     * @param load The scene's loader.
     */
    protected loadAssets(load: Phaser.Loader.LoaderPlugin): void {
        load.image("ship", "assets/ship.png");
    }

    /** Places the ship and attaches its steering. Runs behind the splash, with every component paused. */
    protected async createScene(): Promise<void> {
        const ship: Phaser.GameObjects.Image = this.scene.add.image(this.scene.scale.width / 2, this.scene.scale.height / 2, "ship");
        new ShipSteering(ship, this.scene);
        SceneManager.EventBus.PostMessage("game:score", { score: 0 });
    }
}
SceneManager.RegisterClass("SpaceGameMode", SpaceGameMode);
```

Save it as `src/scripts/SpaceGameMode.ts` (a reusable component can have its own file), add
`import "../../scripts/SpaceGameMode";` after the last import line of `src/phaser/system/phaser.tsx`, then open it with
`navigate('/play', { gameMode: 'SpaceGameMode' })` (from `useUnifiedNavigation`) or `/play?mode=SpaceGameMode` in
development. `DefaultGameMode.ts` and `PlayerMover.ts` in `src/phaser/classes/` are the full reference.

- **Lifecycle:** `loadAssets(load, data)` runs in Phaser's `preload`, `createScene(data)` in `create` (components paused
  until it finishes), and the splash lifts once the scene renders. Components run `awake`, `start`, `ready`, then
  `update` / `late` / `after` every frame and `step` / `fixed` on a 0.02 s fixed step; `destroy` runs when the
  component, its game object or its scene goes — remove bus handlers there.
- **Plain Phaser scenes:** a `Phaser.Scene` subclass with `super("<Name>")` and the same `RegisterClass` line also works
  as a game mode; the viewer starts it directly. Script components attached inside it tick only if it calls
  `ScriptComponentLoop.Bind(this)` (from `@phaserjs-toolkit/next/scenemanager`) in `preload` or `create`.
- **Several scenes:** `ToolkitScene` and every registered `Phaser.Scene` game mode are added to the game, so a running
  scene switches with `this.scene.start("ToolkitScene", { gameMode: "OtherGameMode" })` (a controller) or
  `this.scene.start("OtherScene")` (a plain scene), and runs a HUD scene beside it with `this.scene.launch("HudScene")`.
- **Data:** `navigate('/play', { gameMode, auxiliaryData: { level: 2 } })` hands `{ level: 2 }` to a controller's
  `loadAssets` and `createScene` (and to a plain scene's `init(data)` and `create(data)`).
- **Assets:** put them in `public/` (lowercase names) and queue them in `loadAssets` (a plain scene's `preload()`); the
  splash shows the loader's progress. The sample draws its textures with Graphics, so it ships no asset files.
- **Physics:** Arcade Physics is on for every scene with no gravity (top-down). A platformer sets gravity in its scene:
  `super({ key: "PlatformGameMode", physics: { arcade: { gravity: { x: 0, y: 900 } } } })`.

React talks to the game over `GameManager.EventBus` — `PostMessage` for events, `Request` for questions that need an
answer (the game answers with `SceneManager.EventBus.Reply(envelope, data)`; it is the same bus). Delivery is
asynchronous (`window.postMessage`). The sample uses these messages: `game:score` `{ score }` (game → overlay, only when
the score changes), `game:pause` `{ paused }` (overlay → game, which calls `this.scene.scene.pause()` /
`resume()` on its host scene), and the `demo:ping` request. Keep per-frame values (speed, timers,
bars) out of React state and off the bus: draw them in the game, or write them into the DOM from one frame loop
through refs.

## Networking

The networked sample runs a Shared session on a local Discord Game Server:

```bash
npm run game-server   # builds the session module, starts the server on ws://localhost:2567, prints the play URLs
npm run dev           # in a second terminal
```

Open the two printed `/play?mode=NetworkGameMode&token=…` URLs in two tabs (or two windows: a hidden tab stops its game
loop) and move with WASD or the arrow keys: each tab sees the other tab's player (blue is yours, orange the other's),
and each player collects its own gems for a networked score. F8 shows the network stats overlay. Add `&net=host` to the
first URL and `&net=client` to the second to try Host / Client. If the dev server runs on another port, start the
server with `PLAY_ORIGIN=http://localhost:<port> npm run game-server`. The players walk in an arena
(`public/maps/sample-arena.json`) whose walls stop them.

### CODEWRX_API_KEY

`npm run game-server` needs `@codewrx/discord-game-server` 3.0.0 or later. Its two tabs sign in with local test
sessions: the server signs their tokens with a key it makes at start and keeps in memory, so they play with no Discord
application, codewrx key or Game Backend. The server refuses these settings under `NODE_ENV=production`.

A key is needed only to also admit real players signed in through your Game Backend. Make one in the codewrx App
Builder (**Settings ▸ API Keys**) and pass it from the shell:

```bash
CODEWRX_API_KEY=cwx_… npm run game-server
```

`CODEWRX_API_KEY` is a server variable, read only by the Node script `server/start-game-server.mjs`. It is a secret:
never make it a `VITE_` variable, never put it in `src/`, and never commit it.
The page never sees it. Set `CODEWRX_APP_URL` as well to check the key with another App Builder than
`https://codewrx.ai`, such as a local one.

### Dedicated server

Open the two printed `Tab N dedicated:` URLs (`/play?mode=NetworkGameMode&net=dedicated&token=…`) instead, and the
game server itself runs the game: the first tab opens the on-demand dedicated scene `phaser-sample`, the server boots
a headless Phaser game running the same `NetworkGameMode` on the same arena map, and both tabs join its session
`phaser-template-dedicated` as clients. The server spawns each tab's player and moves it from that tab's input, so the
walls that stop it are computed on the server; the room closes a minute after the last tab leaves.

- `server/dedicated-session.ts` is the session module: `startDedicatedSession(context)` calls
  `startDedicatedServerSession` from `@phaserjs-toolkit/next/headless` (Node only — never import it from browser code)
  with the sample's registration, prefab table and a player spawner. It installs the DOM shim before it loads the
  sample's classes, because Phaser reads the DOM as it loads.
- `npm run build:server` (`server/vite.server.config.ts`) builds it into `dist-server/dedicated-session.js`, with `jsdom` (a
  development dependency) and `phaser` resolved from `node_modules` when the server runs it; `npm run game-server` runs
  it first.
- One game mode runs on both sides: `SceneManager.IsHeadless(this.scene)` is true on the server, where the toolkit skips
  `loadAssets`, the game mode reads the map with `SceneManager.ReadSceneFile(this.scene)` (the scene's `sceneFile`)
  instead of the loader, and nothing is drawn.
- Gems keep working: the server collects them (it has state authority) and each tab draws its own.

## Phaser 4 reference

Phaser 4 changed some Phaser 3 APIs (filters instead of FX pipelines, `setTint(...).setTintMode(...)` instead of
`setTintFill`, `Phaser.Math.Vector2` instead of `Geom.Point`). The installed package carries the full type declarations
in `node_modules/phaser/types/phaser.d.ts` and task guides in `node_modules/phaser/skills/` (start with
`v3-to-v4-migration` when following a Phaser 3 tutorial).

## Links

- Phaser: https://phaser.io
- Phaser 4 API docs: https://docs.phaser.io
- Awesome design documents: https://github.com/voltagent/awesome-design-md
