"use client";

import { useEffect, useState } from "react";
import GameManager from "../phaser/globals";
import type { MessageData } from "@phaserjs-toolkit/next/messaging";
import { PLATFORM_NAME } from "./loading";
import "./overlay.css";

/** The request the ping button sends; the game mode answers it with `{ pong: true }`. */
const DEMO_PING_MESSAGE = "demo:ping";
/** How long the ping waits for the game's answer, in milliseconds. */
const PING_TIMEOUT_MILLISECONDS = 3000;
/** Posted to pause or resume the game. Data: `{ paused: boolean }`. */
const GAME_PAUSE_MESSAGE = "game:pause";
/** The discrete event the game posts each time its score changes. Data: `{ score: number }`. */
const GAME_SCORE_MESSAGE = "game:score";

/** The ping button's state: idle, waiting, or the text of the last answer or failure. */
type PingStatus = { kind: "idle" } | { kind: "waiting" } | { kind: "answered"; text: string } | { kind: "failed"; text: string };

/** The fields of the game's `demo:ping` reply. */
type PingReply = { pong?: boolean };

/**
 * Reads the score from a `game:score` message.
 * @param data The message data, `{ score: number }`.
 * @returns The score, or null when the data carries none.
 */
function readScore(data: MessageData): number | null {
  if (data == null || typeof data !== "object" || Array.isArray(data)) return null;
  const score: MessageData | undefined = data.score;
  return typeof score === "number" && Number.isFinite(score) ? score : null;
}

/**
 * The React overlay above the canvas: put menus and dialogs here. The starter shows the platform's name, the game's
 * score, a Pause / Resume button that posts `game:pause`, and a ping button that sends the `demo:ping` request and shows the answer. Its state
 * is discrete (score, paused, last ping answer), set on events only — the game posts `game:score` only when the score
 * changes — and it runs no frame loop.
 */
function CustomOverlay() {
  const [pingStatus, setPingStatus] = useState<PingStatus>({ kind: "idle" });
  const [score, setScore] = useState<number | null>(null);
  const [isPaused, setPaused] = useState<boolean>(false);

  useEffect(() => {
    /**
     * Shows the score the game posted.
     * @param data The message data.
     */
    const handleScore = (data: MessageData): void => {
      const reportedScore: number | null = readScore(data);
      if (reportedScore != null) setScore(reportedScore);
    };
    GameManager.EventBus.OnMessage(GAME_SCORE_MESSAGE, handleScore);
    return () => GameManager.EventBus.RemoveHandler(GAME_SCORE_MESSAGE, handleScore);
  }, []);

  /** Pauses the game, or resumes it when it is paused. */
  const togglePause = (): void => {
    const nextPaused: boolean = !isPaused;
    setPaused(nextPaused);
    GameManager.EventBus.PostMessage(GAME_PAUSE_MESSAGE, { paused: nextPaused });
  };

  /** Sends `demo:ping` and shows the answer and its round-trip time. */
  const sendPing = async (): Promise<void> => {
    setPingStatus({ kind: "waiting" });
    const sentAt: number = performance.now();
    try {
      const reply = await GameManager.EventBus.Request<PingReply>(DEMO_PING_MESSAGE, null, PING_TIMEOUT_MILLISECONDS);
      const roundTripMilliseconds: number = Math.round(performance.now() - sentAt);
      if (reply?.pong === true) setPingStatus({ kind: "answered", text: `Pong in ${roundTripMilliseconds} ms` });
      else setPingStatus({ kind: "failed", text: "Unexpected answer" });
    } catch {
      setPingStatus({ kind: "failed", text: "No answer" });
    }
  };

  const statusText: string = pingStatus.kind === "answered" || pingStatus.kind === "failed" ? pingStatus.text : "";
  return (
    <div className="overlay">
      <div className="overlay-title">{PLATFORM_NAME}</div>
      {score != null && (
        <div className="overlay-score" role="status" aria-label={`Score ${score}`}>
          Score <span className="overlay-score-value">{score}</span>
        </div>
      )}
      <div className="overlay-panel">
        <div className="overlay-buttons">
          <button type="button" className="overlay-button overlay-button-pause" aria-pressed={isPaused} onClick={togglePause}>
            {isPaused ? "Resume" : "Pause"}
          </button>
          <button type="button" className="overlay-button" onClick={() => void sendPing()} disabled={pingStatus.kind === "waiting"}>
            Ping
          </button>
        </div>
        <output className={pingStatus.kind === "failed" ? "overlay-answer overlay-answer-failed" : "overlay-answer"} aria-live="polite">
          {statusText}
        </output>
      </div>
    </div>
  );
}

export default CustomOverlay;
