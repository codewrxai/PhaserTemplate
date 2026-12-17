'use client';

/*
 * =================================================================
 * Host Navigation Adapter - React Router DOM
 * =================================================================
 * Bridges react router hooks into the game platform's
 * UnifiedNavigation context. Replace this file (or pick a different
 * adapter) when porting to TanStack Router, Next.js, etc.
 * =================================================================
 */

import { createElement, ReactNode, useCallback, useEffect, useMemo } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { NavigationProvider, UnifiedNavigateFunction, LocationState, NavigationState, NAV_STATE_STORE_KEY } from "../phaser/system/platform";

export function ReactRouterNavAdapter({ children }: { children: ReactNode }) {
  const rrNavigate = useNavigate();
  const rrLocation = useLocation();

  const navigate: UnifiedNavigateFunction = useCallback(
    (path, state) => {
      // Bridge: persist state to sessionStorage so it survives iframe reloads.
      // This is intentionally NOT in the URL — users cannot craft a shareable link
      // with a spoofed gameMode/sceneUrl. sessionStorage is origin-scoped and
      // session-scoped; modifying it only affects the user's own browser tab.
      if (state) {
        // Strip reload flag from stored state so it doesn't re-trigger on restore.
        const { reloadPage, ...storedState } = state;
        try { sessionStorage.setItem(NAV_STATE_STORE_KEY, JSON.stringify(storedState)); } catch { /* ignore */ }
        // Force a full DOM reload to release all resources from the previous page
        // and give the new scene a fresh slate.
        if (reloadPage === undefined || reloadPage === true) {
          // Resolve the app-relative path against the app's real mount point instead of the
          // origin root: a published build is served under "/play/<shareId>/", where a
          // root-absolute "/play" would escape the game entirely and land on the host app.
          const appRoot = new URL(import.meta.env.BASE_URL, window.location.href);
          window.location.href = new URL("." + path, appRoot).href;
          return;
        }
      }
      rrNavigate(path, { state });
    },
    [rrNavigate]
  );

  // Note: Register the navigation hook on the game manager so GameManager.NavigateTo
  // works from game code. GameManager is imported lazily and only on the /play route,
  // where game code runs, so the landing page never loads game-platform modules.
  const isPlayRoute = rrLocation.pathname.startsWith("/play");
  useEffect(() => {
    if (!isPlayRoute) return;
    let disposed = false;
    void import("../phaser/globals").then(({ default: GameManager }) => {
      if (!disposed) GameManager.SetReactNavigationHook(navigate);
    });
    return () => {
      disposed = true;
      void import("../phaser/globals").then(({ default: GameManager }) => {
        GameManager.DeleteReactNavigationHook();
      });
    };
  }, [navigate, isPlayRoute]);

  const location: LocationState = useMemo(
    () => ({
      pathname: rrLocation.pathname,
      search: rrLocation.search,
      state: rrLocation.state as NavigationState | undefined,
    }),
    [rrLocation]
  );

  const value = useMemo(() => ({ navigate, location }), [navigate, location]);

  return createElement(NavigationProvider, { value }, children);
}