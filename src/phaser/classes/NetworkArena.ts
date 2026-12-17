import Phaser from "phaser";
import { SceneManager } from "@phaserjs-toolkit/next/scenemanager";

/** Cache key of the arena's Tiled map, in the browser (the loader) and on the server (`ReadSceneFile`) alike. */
const ARENA_MAP_KEY = "sample-arena";
/** The arena map's URL under `public/`; on the dedicated server the same file is the scene's `sceneFile`. */
const ARENA_MAP_URL = "maps/sample-arena.json";
/** The tileset's name inside the Tiled map. */
const ARENA_TILESET_NAME = "arena-walls";
/** Texture key of the wall tile image the browser draws the wall layer with. */
const ARENA_TILESET_TEXTURE_KEY = "arena-walls";
/** The wall tile image's URL under `public/`. */
const ARENA_TILESET_URL = "maps/arena-walls.png";
/** Name of the map's wall layer: every tile on it is solid. */
const ARENA_WALL_LAYER_NAME = "walls";
/** The tile index of an empty cell; every other index on the wall layer collides. */
const EMPTY_TILE_INDEX = -1;
/** Draw order of the walls: above the ground, below the gems (depth 1) and the players (depth 2). */
const WALL_DEPTH = 0.5;
/** Keeps a resolved position a hair outside the wall it touched, so the next step does not start inside it. */
const WALL_CONTACT_GAP = 0.001;

/** Something with a position the arena can move: a player's root container, in pixels. */
export interface ArenaMover {
    /** Horizontal position, in pixels. */
    x: number;
    /** Vertical position, in pixels. */
    y: number;
}

/**
 * The networked sample's arena: the walls of `public/maps/sample-arena.json`, a Tiled map with one wall layer. It is
 * built the same way in the browser and on the dedicated server (Phaser's tilemap from the cache, wall tiles marked
 * colliding for Arcade), and only the browser draws it. The movement step resolves a player against the colliding
 * tiles itself, once per network tick, so the peer with authority over the player — the dedicated server, the host or
 * the Shared-mode driver — computes the stop and NetworkTransform replicates the result.
 */
export class NetworkArena {
    /** The arena built for each scene, so the players of that scene can find it. */
    private static readonly arenasByScene: WeakMap<Phaser.Scene, NetworkArena> = new WeakMap();
    /** The arena's tilemap; its wall layer's tiles carry the collision flags. */
    private readonly map: Phaser.Tilemaps.Tilemap;
    /** The scene the arena belongs to. */
    private readonly scene: Phaser.Scene;

    /**
     * Wraps a built arena tilemap; use {@link NetworkArena.create}.
     * @param scene The scene the arena belongs to.
     * @param map The arena's tilemap, with its wall tiles marked colliding.
     */
    private constructor(scene: Phaser.Scene, map: Phaser.Tilemaps.Tilemap) {
        this.scene = scene;
        this.map = map;
    }

    /**
     * Queues the arena's map and wall tile image on the browser's loader. Call it from the game mode's `loadAssets`
     * (the dedicated server skips `loadAssets` and reads the map in {@link NetworkArena.create}).
     * @param load The scene's loader.
     */
    public static queueAssets(load: Phaser.Loader.LoaderPlugin): void {
        load.tilemapTiledJSON(ARENA_MAP_KEY, ARENA_MAP_URL);
        load.image(ARENA_TILESET_TEXTURE_KEY, ARENA_TILESET_URL);
    }

    /**
     * Builds the arena on a scene: on the dedicated server it first reads the map from the scene folder into the
     * tilemap cache, then (on both sides) it makes the tilemap and marks the wall tiles colliding; the browser also draws
     * the wall layer.
     * @param scene The game mode's scene; in the browser its loader must have loaded {@link NetworkArena.queueAssets}.
     * @returns The arena, also found later with {@link NetworkArena.of}.
     * @throws Error on the server when the scene folder has no readable map.
     */
    public static async create(scene: Phaser.Scene): Promise<NetworkArena> {
        const isHeadless: boolean = SceneManager.IsHeadless(scene);
        if (isHeadless && !scene.cache.tilemap.exists(ARENA_MAP_KEY)) await NetworkArena.cacheMapFromSceneFolder(scene);
        const map: Phaser.Tilemaps.Tilemap = scene.make.tilemap({ key: ARENA_MAP_KEY });
        map.setCollisionByExclusion([EMPTY_TILE_INDEX], true, true, ARENA_WALL_LAYER_NAME);
        const arena: NetworkArena = new NetworkArena(scene, map);
        if (!isHeadless) arena.drawWalls();
        NetworkArena.arenasByScene.set(scene, arena);
        return arena;
    }

    /**
     * Finds the arena built on a scene.
     * @param scene The scene.
     * @returns The scene's arena, or null when it has none (another game mode, or before `createScene`).
     */
    public static of(scene: Phaser.Scene): NetworkArena | null {
        return NetworkArena.arenasByScene.get(scene) ?? null;
    }

    /**
     * Moves a square of half-size `radius` by a step, one axis at a time, and stops it flush against any wall it would
     * enter, so it slides along walls. The step on each axis must be shorter than a tile (a player covers a few pixels
     * per tick), so only the row or column it leads into can block it.
     * @param mover The position to move, in pixels; written in place.
     * @param deltaX Horizontal step, in pixels.
     * @param deltaY Vertical step, in pixels.
     * @param radius Half the mover's size, in pixels.
     */
    public moveAndCollide(mover: ArenaMover, deltaX: number, deltaY: number, radius: number): void {
        mover.x = this.resolveHorizontalStep(mover.x, mover.y, deltaX, radius);
        mover.y = this.resolveVerticalStep(mover.x, mover.y, deltaY, radius);
    }

    /**
     * Tells whether a square of half-size `radius` centred on a point overlaps a wall (or leaves the map).
     * @param x Centre, in pixels.
     * @param y Centre, in pixels.
     * @param radius Half the square's size, in pixels.
     * @returns True when any tile under the square is a wall.
     */
    public isAreaBlocked(x: number, y: number, radius: number): boolean {
        const firstColumn: number = this.columnAt(x - radius);
        const lastColumn: number = this.columnAt(x + radius - WALL_CONTACT_GAP);
        const firstRow: number = this.rowAt(y - radius);
        const lastRow: number = this.rowAt(y + radius - WALL_CONTACT_GAP);
        for (let row = firstRow; row <= lastRow; row++) {
            if (this.isColumnSpanBlocked(firstColumn, lastColumn, row)) return true;
        }
        return false;
    }

    /** Forgets the arena and destroys its tilemap (and the drawn wall layer). Call it when the game mode goes. */
    public destroy(): void {
        if (NetworkArena.arenasByScene.get(this.scene) === this) NetworkArena.arenasByScene.delete(this.scene);
        this.map.destroy();
    }

    /**
     * Reads the dedicated scene's map file (the server's `sceneFile`, `sample-arena.json`) and puts it in the tilemap
     * cache under {@link ARENA_MAP_KEY}, as the browser's loader would.
     * @param scene The headless scene.
     */
    private static async cacheMapFromSceneFolder(scene: Phaser.Scene): Promise<void> {
        const mapText: string = await SceneManager.ReadSceneFile(scene);
        scene.cache.tilemap.add(ARENA_MAP_KEY, { format: Phaser.Tilemaps.Formats.TILED_JSON, data: JSON.parse(mapText) });
    }

    /** Draws the wall layer with the loaded wall tile image. Browser only. */
    private drawWalls(): void {
        const tileset: Phaser.Tilemaps.Tileset | null = this.map.addTilesetImage(ARENA_TILESET_NAME, ARENA_TILESET_TEXTURE_KEY);
        if (tileset === null) return;
        this.map.createLayer(ARENA_WALL_LAYER_NAME, tileset, 0, 0)?.setDepth(WALL_DEPTH);
    }

    /**
     * Applies a horizontal step and pulls the mover back to the face of the column it led into, if that column is wall.
     * @param x Current centre x, in pixels.
     * @param y Current centre y, in pixels.
     * @param deltaX Horizontal step, in pixels.
     * @param radius Half the mover's size, in pixels.
     * @returns The resolved centre x.
     */
    private resolveHorizontalStep(x: number, y: number, deltaX: number, radius: number): number {
        if (deltaX === 0) return x;
        const nextX: number = x + deltaX;
        const isMovingRight: boolean = deltaX > 0;
        const leadingColumn: number = this.columnAt(isMovingRight ? nextX + radius - WALL_CONTACT_GAP : nextX - radius);
        const firstRow: number = this.rowAt(y - radius);
        const lastRow: number = this.rowAt(y + radius - WALL_CONTACT_GAP);
        if (!this.isRowSpanBlocked(leadingColumn, firstRow, lastRow)) return nextX;
        const tileWidth: number = this.map.tileWidth;
        return isMovingRight ? leadingColumn * tileWidth - radius - WALL_CONTACT_GAP : (leadingColumn + 1) * tileWidth + radius + WALL_CONTACT_GAP;
    }

    /**
     * Applies a vertical step and pulls the mover back to the face of the row it led into, if that row is wall.
     * @param x Current centre x, in pixels.
     * @param y Current centre y, in pixels.
     * @param deltaY Vertical step, in pixels.
     * @param radius Half the mover's size, in pixels.
     * @returns The resolved centre y.
     */
    private resolveVerticalStep(x: number, y: number, deltaY: number, radius: number): number {
        if (deltaY === 0) return y;
        const nextY: number = y + deltaY;
        const isMovingDown: boolean = deltaY > 0;
        const leadingRow: number = this.rowAt(isMovingDown ? nextY + radius - WALL_CONTACT_GAP : nextY - radius);
        const firstColumn: number = this.columnAt(x - radius);
        const lastColumn: number = this.columnAt(x + radius - WALL_CONTACT_GAP);
        if (!this.isColumnSpanBlocked(firstColumn, lastColumn, leadingRow)) return nextY;
        const tileHeight: number = this.map.tileHeight;
        return isMovingDown ? leadingRow * tileHeight - radius - WALL_CONTACT_GAP : (leadingRow + 1) * tileHeight + radius + WALL_CONTACT_GAP;
    }

    /**
     * Tells whether any tile of one column, between two rows, is wall.
     * @param column The column.
     * @param firstRow The first row, inclusive.
     * @param lastRow The last row, inclusive.
     * @returns True when one of them is wall.
     */
    private isRowSpanBlocked(column: number, firstRow: number, lastRow: number): boolean {
        for (let row = firstRow; row <= lastRow; row++) {
            if (this.isWallTile(column, row)) return true;
        }
        return false;
    }

    /**
     * Tells whether any tile of one row, between two columns, is wall.
     * @param firstColumn The first column, inclusive.
     * @param lastColumn The last column, inclusive.
     * @param row The row.
     * @returns True when one of them is wall.
     */
    private isColumnSpanBlocked(firstColumn: number, lastColumn: number, row: number): boolean {
        for (let column = firstColumn; column <= lastColumn; column++) {
            if (this.isWallTile(column, row)) return true;
        }
        return false;
    }

    /**
     * Tells whether a cell is wall. Cells outside the map count as wall, so nothing leaves the arena.
     * @param column The cell's column.
     * @param row The cell's row.
     * @returns True for a colliding tile or a cell off the map.
     */
    private isWallTile(column: number, row: number): boolean {
        if (column < 0 || row < 0 || column >= this.map.width || row >= this.map.height) return true;
        const tile: Phaser.Tilemaps.Tile | null = this.map.getTileAt(column, row, false, ARENA_WALL_LAYER_NAME);
        return tile !== null && tile.collides;
    }

    /**
     * The column under a horizontal position.
     * @param x Position, in pixels.
     * @returns The column index.
     */
    private columnAt(x: number): number {
        return Math.floor(x / this.map.tileWidth);
    }

    /**
     * The row under a vertical position.
     * @param y Position, in pixels.
     * @returns The row index.
     */
    private rowAt(y: number): number {
        return Math.floor(y / this.map.tileHeight);
    }
}
