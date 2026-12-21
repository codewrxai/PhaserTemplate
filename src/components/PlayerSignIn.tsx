import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { useLocation } from 'react-router-dom';
import type { GameClient, PlayerIdentity, ScoreEntry } from '@codewrx/discord-game-client';
import { leaderboards } from '@codewrx/discord-game-client/leaderboards';
import { signIn } from '@codewrx/discord-game-client/sign-in';
import './player-sign-in.css';

/** How many of the first board's best scores the player menu lists. */
const HIGH_SCORES_SHOWN = 5;

/** The game's route: the chip hides there, where the game's own UI speaks. */
const PLAY_ROUTE = '/play';

/** What the High scores list says when the game has no board or the board has no score yet. */
const NO_SCORES_TEXT = 'No scores yet.';

/** What the High scores list says while the scores are being read. */
const LOADING_SCORES_TEXT = 'Loading…';

/** The first board's best scores, or a refusal sentence when they could not be read. */
type HighScoresAnswer = { entries: ScoreEntry[] } | { refusal: string };

/** Props of the default sign-in button and player chip. */
interface PlayerSignInProps {
  /** The game's one Discord Game Client (`src/config/gameClient.ts`). */
  client: GameClient;
}

/**
 * The default CODEWRX sign-in: a *Sign in with Discord* button fixed at the bottom right that becomes the player's chip
 * once they are signed in. The chip opens a small menu with the game's high scores and *Sign out*. A refused answer
 * shows the client's own sentence under it.
 *
 * `app.tsx` lazy-loads it only while the game signs in with CODEWRX and has a client. It shares the game's one
 * client, so a sign-in here reaches the game (on Unity, Unreal and Window through the bridge's `signedIn` event) and a
 * sign-in from the game updates the chip. React state changes only on a click, an answer or a client event: there is
 * no timer and no frame loop. It hides on the game's route.
 * @param props The component's props.
 * @returns The button or chip, or nothing on the game's route.
 */
export default function PlayerSignIn({ client }: PlayerSignInProps): ReactElement | null {
  const route: string = useLocation().pathname;
  const [player, setPlayer] = useState<PlayerIdentity | null>(client.player);
  const [isMenuOpen, setMenuOpen] = useState<boolean>(false);
  const [noticeText, setNoticeText] = useState<string | null>(null);
  // `null` while the scores are being read (or the menu has not opened yet).
  const [topScores, setTopScores] = useState<ScoreEntry[] | null>(null);
  const chipRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const stopSignedIn = client.on('signedIn', (event) => {
      setPlayer(event.player);
      setNoticeText(null);
    });
    const stopSignedOut = client.on('signedOut', () => {
      setPlayer(null);
      setMenuOpen(false);
      setTopScores(null);
    });
    return () => {
      stopSignedIn();
      stopSignedOut();
    };
  }, [client]);

  if (route === PLAY_ROUTE) return null;

  /** Signs the player in with Discord, then shows the chip or the client's refusal. */
  const handleSignIn = async (): Promise<void> => {
    setNoticeText(null);
    const answer = await signIn(client).withDiscord();
    if (answer.status === 'ok') {
      setPlayer(answer.value);
      return;
    }
    setNoticeText(answer.message);
  };

  /** Opens the menu and reads the high scores, or closes it. */
  const handleChipClick = async (): Promise<void> => {
    if (isMenuOpen) {
      setMenuOpen(false);
      return;
    }
    setMenuOpen(true);
    setNoticeText(null);
    setTopScores(null);
    const answer: HighScoresAnswer = await readHighScores(client);
    if ('refusal' in answer) {
      setNoticeText(answer.refusal);
      return;
    }
    setTopScores(answer.entries);
  };

  /** Signs the player out, then shows the button again or the client's refusal. */
  const handleSignOut = async (): Promise<void> => {
    const answer = await signIn(client).signOut();
    if (answer.status !== 'ok') {
      setNoticeText(answer.message);
      return;
    }
    setPlayer(null);
    setMenuOpen(false);
    setTopScores(null);
  };

  /**
   * Closes the menu on Escape and gives the focus back to the chip.
   * @param event The key press inside the sign-in chrome.
   */
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Escape' || !isMenuOpen) return;
    event.stopPropagation();
    setMenuOpen(false);
    chipRef.current?.focus();
  };

  return (
    <div className="player-sign-in" onKeyDown={handleKeyDown}>
      {player !== null && (
        <div
          id="player-sign-in-menu"
          className="player-sign-in__menu"
          role="menu"
          aria-label="Player menu"
          aria-hidden={!isMenuOpen}
          inert={!isMenuOpen}
          data-open={isMenuOpen}
        >
          <div className="player-sign-in__scores" role="group" aria-label="High scores">
            <p className="player-sign-in__heading">High scores</p>
            <HighScoresList entries={topScores} isRefused={noticeText !== null} />
          </div>
          <button type="button" className="player-sign-in__menu-item" role="menuitem" onClick={handleSignOut}>
            Sign out
          </button>
        </div>
      )}
      {player === null ? (
        <button type="button" className="player-sign-in__button" onClick={handleSignIn}>
          Sign in with Discord
        </button>
      ) : (
        <button
          ref={chipRef}
          type="button"
          className="player-sign-in__chip"
          aria-label={`Signed in as ${player.displayName} — open the player menu`}
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          aria-controls="player-sign-in-menu"
          onClick={handleChipClick}
        >
          <PlayerAvatar player={player} />
          <span className="player-sign-in__name">{player.displayName}</span>
        </button>
      )}
      {noticeText !== null && (
        <p className="player-sign-in__notice" role="status">
          {noticeText}
        </p>
      )}
    </div>
  );
}

/** Props of the player's avatar. */
interface PlayerAvatarProps {
  /** The signed-in player. */
  player: PlayerIdentity;
}

/**
 * The player's Discord avatar, or the first letter of their name when they have none. Decorative: the chip's own
 * label names the player.
 * @param props The avatar's props.
 * @returns The avatar.
 */
function PlayerAvatar({ player }: PlayerAvatarProps): ReactElement {
  if (player.avatarUrl !== null) {
    return <img className="player-sign-in__avatar" src={player.avatarUrl} alt="" />;
  }
  const initial: string = player.displayName.charAt(0).toUpperCase();
  return (
    <span className="player-sign-in__avatar player-sign-in__avatar--initial" aria-hidden="true">
      {initial}
    </span>
  );
}

/** Props of the high-score list. */
interface HighScoresListProps {
  /** The best scores, first place first, or `null` while they are being read. */
  entries: ScoreEntry[] | null;
  /** Whether reading them was refused (the sentence shows under the chip). */
  isRefused: boolean;
}

/**
 * The first board's best scores, one row per player.
 * @param props The list's props.
 * @returns The list, or a short line while loading or when there is no score.
 */
function HighScoresList({ entries, isRefused }: HighScoresListProps): ReactElement | null {
  if (isRefused) return null;
  if (entries === null) return <p className="player-sign-in__empty">{LOADING_SCORES_TEXT}</p>;
  if (entries.length === 0) return <p className="player-sign-in__empty">{NO_SCORES_TEXT}</p>;

  return (
    <ol className="player-sign-in__score-list">
      {entries.map((entry: ScoreEntry) => (
        <li key={entry.playerId} className="player-sign-in__score-row">
          <span className="player-sign-in__score-player">
            {entry.rank}. {entry.displayName}
          </span>
          <span className="player-sign-in__score-value">{entry.score.toLocaleString()}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Reads the best scores of the game's first board (a new game's is `high-scores`).
 * @param client The game's Discord Game Client.
 * @returns The scores (empty when the game has no board), or the client's refusal sentence.
 */
async function readHighScores(client: GameClient): Promise<HighScoresAnswer> {
  const boards = await leaderboards(client).listBoards();
  if (boards.status !== 'ok') return { refusal: boards.message };

  const firstBoard = boards.value[0];
  if (firstBoard === undefined) return { entries: [] };

  const answer = await leaderboards(client).top(firstBoard.boardId, { limit: HIGH_SCORES_SHOWN });
  if (answer.status !== 'ok') return { refusal: answer.message };
  return { entries: answer.value };
}
