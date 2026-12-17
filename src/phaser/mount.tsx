"use client";

// SSR-safe, router-agnostic mount point for the Phaser game.
//
// Every Phaser import is deferred behind React.lazy, so the engine is only downloaded and touched in the browser,
// after this component mounts. Use this from any host (BrowserRouter, TanStack Start, Next.js App Router, Remix)
// instead of importing `./system/phaser` directly from a route file. The host must provide a navigation adapter
// (see `src/routing/adapter.tsx`).
//
// In SSR frameworks:
//   - Next.js (App Router):
//       const PhaserMount = dynamic(() => import('@/phaser/mount'), { ssr: false });
//   - TanStack Start (route file):
//       export const Route = createFileRoute('/play')({ ssr: false, ... });
//   - Plain BrowserRouter SPA:
//       <PhaserMount /> works as-is.

import { lazy, Suspense, type ReactNode } from "react";
import { DefaultPreloader } from "../chrome/loading";

/** Props passed through to the scene viewer. */
export type SceneProps = {
  /** Fill the page (true) or the parent element (false). */
  fullPage?: boolean;
  /** Read the game mode from the navigation state (and `?mode=` in development). */
  allowQueryParams?: boolean;
  /** Render the React overlay above the canvas. */
  enableCustomOverlay?: boolean;
};

/** Props of {@link PhaserMount}. */
export type PhaserMountProps = SceneProps & {
  /** Shown while the engine chunk downloads; defaults to the template preloader. */
  fallback?: ReactNode;
};

/** The scene viewer, loaded on first render so the Phaser chunk never reaches pages that do not show it. */
const InnerScene = lazy(async () => {
  const { default: PhaserSceneViewer } = await import("./system/phaser");
  return {
    default: ({ fullPage = true, allowQueryParams = true, enableCustomOverlay = true }: SceneProps) => (
      <PhaserSceneViewer fullPage={fullPage} allowQueryParams={allowQueryParams} enableCustomOverlay={enableCustomOverlay} />
    ),
  };
});

/**
 * Mounts the Phaser scene viewer behind a Suspense boundary.
 * @param props The scene props and an optional fallback.
 */
export default function PhaserMount({ fallback, ...sceneProps }: PhaserMountProps) {
  return (
    <Suspense fallback={fallback ?? <DefaultPreloader />}>
      <InnerScene {...sceneProps} />
    </Suspense>
  );
}
