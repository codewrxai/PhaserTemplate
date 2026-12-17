import type { Plugin } from "vite";

/**
 * The Phaser engine loads only on `/play`: the landing page and the menus must never wait for it. The `phaser` chunk
 * group captures every `phaser` module AND, by default, everything those modules import (rolldown's
 * `includeDependenciesRecursively`), so shared code such as React can be swept into the engine chunk and make the
 * first page download the whole engine before React can draw anything. A `react` group ahead of `phaser` keeps React
 * out; this guard fails the build whenever any page-load chunk statically imports the engine chunk, or bundles an
 * engine module itself, whatever drags it in.
 */

/** The name of the engine chunk group in `build.rollupOptions.output.advancedChunks`. */
export const ENGINE_CHUNK_NAME: string = "phaser";

/** The engine library's npm package: none of its modules may be loaded by the page before `/play`. */
export const ENGINE_LIBRARY_NAME: string = "phaser";

/** A bundle output as the guard reads it (rollup / rolldown `OutputChunk` fields, assets have no `imports`). */
export interface IGuardedOutput {
    /** "chunk" or "asset". */
    type: string;
    /** The chunk's group / entry name. */
    name?: string;
    /** True for an entry chunk (what the page's `<script>` loads). */
    isEntry?: boolean;
    /** File names of the chunks this one imports statically (loaded before it runs). */
    imports?: readonly string[];
    /** The source module ids bundled into the chunk. */
    moduleIds?: readonly string[];
}

/** One way a page-load chunk reaches the engine chunk. */
export interface IEngineChunkLeak {
    /** The static import chain, entry first, the engine chunk (or the page-load chunk holding engine modules) last (file names). */
    chain: string[];
    /** Modules in the engine chunk that are not the engine's own, or the engine modules a page-load chunk holds. */
    strayModules: string[];
}

/** How many modules an error message lists at most. */
const MAX_LISTED_MODULES: number = 12;

/**
 * A module id shortened to its path inside `node_modules`, with forward slashes.
 * @param moduleId A bundled module's id (its file path).
 * @returns For example `phaser/dist/phaser.esm.js`.
 */
function packagePathOf(moduleId: string): string {
    return moduleId.replace(/\\/g, "/").split("node_modules/").pop() ?? moduleId;
}

/**
 * Tells whether a module id belongs to the engine library's npm package.
 * @param moduleId A bundled module's id (its file path).
 * @returns True for a module under `node_modules/phaser/`.
 */
function isEngineModule(moduleId: string): boolean {
    return new RegExp(`[\\\\/]node_modules[\\\\/]${ENGINE_LIBRARY_NAME}[\\\\/]`).test(moduleId);
}

/**
 * Finds the first static import chain from an entry chunk to the engine chunk, or to any chunk that bundles an engine
 * module (the entry chunk itself included).
 * @param bundle The build's output files by file name.
 * @param engineChunkName The engine chunk group's name.
 * @returns The leak, or null when nothing the page loads up front holds engine code.
 */
export function findEngineChunkLeak(bundle: Readonly<Record<string, IGuardedOutput>>, engineChunkName: string = ENGINE_CHUNK_NAME): IEngineChunkLeak | null {
    for (const [entryFile, entry] of Object.entries(bundle)) {
        if (entry.type !== "chunk" || entry.isEntry !== true) continue;
        const cameFrom: Map<string, string | null> = new Map([[entryFile, null]]);
        const queue: string[] = [entryFile];
        while (queue.length > 0) {
            const file: string = queue.shift() as string;
            const chunk: IGuardedOutput | undefined = bundle[file];
            if (chunk == null || chunk.type !== "chunk") continue;
            if (file !== entryFile && chunk.name === engineChunkName) return { chain: chainTo(file, cameFrom), strayModules: strayModulesOf(chunk) };
            const engineModules: string[] = (chunk.moduleIds ?? []).filter(isEngineModule);
            if (engineModules.length > 0) return { chain: chainTo(file, cameFrom), strayModules: engineModules.slice(0, MAX_LISTED_MODULES).map(packagePathOf) };
            for (const imported of chunk.imports ?? []) {
                if (cameFrom.has(imported)) continue;
                cameFrom.set(imported, file);
                queue.push(imported);
            }
        }
    }
    return null;
}

/**
 * The import chain that reached a file, entry first.
 * @param file The file reached.
 * @param cameFrom Each reached file's importer (null for the entry).
 * @returns The chain.
 */
function chainTo(file: string, cameFrom: ReadonlyMap<string, string | null>): string[] {
    const chain: string[] = [];
    for (let current: string | null = file; current != null; current = cameFrom.get(current) ?? null) chain.unshift(current);
    return chain;
}

/**
 * The engine chunk's modules that are not part of the engine package, short and de-duplicated by package.
 * @param chunk The engine chunk.
 * @returns Up to {@link MAX_LISTED_MODULES} package names (or project paths).
 */
function strayModulesOf(chunk: IGuardedOutput): string[] {
    const names: Set<string> = new Set();
    for (const moduleId of chunk.moduleIds ?? []) {
        if (isEngineModule(moduleId)) continue;
        const packageMatch: RegExpMatchArray | null = moduleId.match(/node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/);
        names.add(packageMatch != null ? packageMatch[1].replace(/\\/g, "/") : moduleId.replace(/\\/g, "/").split("/").slice(-2).join("/"));
        if (names.size >= MAX_LISTED_MODULES) break;
    }
    return [...names];
}

/**
 * Fails the build when a page-load chunk statically imports the engine chunk, naming the chain and the shared modules
 * that sit in the engine chunk — so the engine can never again load before `/play` without anyone noticing.
 * @param engineChunkName The engine chunk group's name.
 * @returns The plugin.
 */
export function engineChunkGuardPlugin(engineChunkName: string = ENGINE_CHUNK_NAME): Plugin {
    return {
        name: "bt-engine-chunk-guard",
        apply: "build",
        generateBundle(_options: unknown, bundle: Record<string, IGuardedOutput>): void {
            const leak: IEngineChunkLeak | null = findEngineChunkLeak(bundle, engineChunkName);
            if (leak == null) return;
            this.error(`[build] the page loads Phaser engine code up front (${leak.chain.join(" → ")}), so the first page waits for the `
                + `whole engine. Modules involved: ${leak.strayModules.join(", ") || "(none found)"}. Give shared code its own `
                + `advancedChunks group ahead of "${engineChunkName}" (as "react" is), or stop importing it from the page-load code.`);
        },
    };
}
