"use client";

import { useEffect, useState } from "react";
import { platformLogo, spinnerLogo, PLATFORM_NAME } from "./loading";
import GameManager from "../phaser/globals";
import { BridgeMessage } from "@phaserjs-toolkit/next/messaging";
import type { MessageData } from "@phaserjs-toolkit/next/messaging";
import "./splash.css";

/** The fields of an `OnLoadProgress` message the splash reads. */
type LoadProgressMessage = {
  /** Status line text. */
  message?: string;
  /** Progress from 0 to 100. */
  percent?: number;
  /** Progress from 0 to 100 across several assets; preferred over `percent`. */
  overallPercent?: number;
};

/**
 * Reads a progress message's whole percent, clamped to 0-100.
 * @param progress The message data.
 * @returns The whole percent, or null when the message carries none.
 */
function readPercent(progress: LoadProgressMessage): number | null {
  const percent: number | undefined = progress.overallPercent ?? progress.percent;
  if (typeof percent !== "number" || !isFinite(percent)) return null;
  return Math.round(Math.max(0, Math.min(100, percent)));
}

/**
 * The React splash screen over the canvas while a scene loads. It listens for `OnLoadProgress` (status line and bar)
 * and `OnLoadComplete` (fade out), the same messages on every game platform. All its motion is CSS; it runs no frame
 * loop, and React state changes only when the shown text or whole percent changes.
 */
function SplashScreen() {
  const [statusText, setStatusText] = useState<string>("Loading ...");
  // The bar's whole percent (0-100), or null before the first value: React skips the re-render when it is unchanged.
  const [progressPercent, setProgressPercent] = useState<number | null>(null);
  const [isLifted, setLifted] = useState<boolean>(false);
  const [isRemoved, setRemoved] = useState<boolean>(false);

  useEffect(() => {
    /**
     * Shows a progress message's status line and percent.
     * @param data The message data.
     */
    const handleLoadProgress = (data: MessageData): void => {
      if (data == null || typeof data !== "object" || Array.isArray(data)) return;
      const progress = data as LoadProgressMessage;
      if (typeof progress.message === "string") setStatusText(progress.message);
      const percent: number | null = readPercent(progress);
      if (percent != null) setProgressPercent(percent);
    };
    /** Fills the bar and starts the fade-out. */
    const handleLoadComplete = (): void => {
      setProgressPercent(100);
      setLifted(true);
    };
    GameManager.EventBus.OnMessage(BridgeMessage.LoadProgress, handleLoadProgress);
    GameManager.EventBus.OnMessage(BridgeMessage.LoadComplete, handleLoadComplete);
    return () => {
      GameManager.EventBus.RemoveHandler(BridgeMessage.LoadProgress, handleLoadProgress);
      GameManager.EventBus.RemoveHandler(BridgeMessage.LoadComplete, handleLoadComplete);
    };
  }, []);

  if (isRemoved) return null;
  const percent: number | null = progressPercent;
  return (
    <div
      className={isLifted ? "splash splash-hidden" : "splash"}
      id="splash-screen"
      onTransitionEnd={(event) => { if (isLifted && event.target === event.currentTarget) setRemoved(true); }}
    >
      <img className="splash-logo-image" src={platformLogo} width={180} height={208} decoding="sync" alt={`${PLATFORM_NAME} logo`} />
      <div className="splash-spinner-frame">
        <img className="splash-spinner" src={spinnerLogo} width={320} height={320} decoding="sync" alt="" />
      </div>
      <div
        className="splash-status"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        aria-valuetext={statusText}
      >
        <div className="splash-status-text">{statusText}</div>
        <div className="splash-progress">
          {/* scaled, never resized: a progress update re-lays out nothing. The key gives the determinate bar its own element,
              so it does not transition in from the indeterminate slide's last position */}
          <div
            key={(percent == null) ? "indeterminate" : "determinate"}
            className={(percent == null) ? "splash-progress-fill splash-progress-indeterminate" : "splash-progress-fill"}
            style={(percent == null) ? undefined : { transform: `scaleX(${percent / 100})` }}
          />
        </div>
      </div>
    </div>
  );
}

export default SplashScreen;
