import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import type { GameClient, GameClientResult, PlayerIdentity, SaveSlot } from '@codewrx/discord-game-client';
import { leaderboards } from '@codewrx/discord-game-client/leaderboards';
import { multiplayer } from '@codewrx/discord-game-client/multiplayer';
import { saves } from '@codewrx/discord-game-client/saves';
import { shop } from '@codewrx/discord-game-client/shop';
import { signIn } from '@codewrx/discord-game-client/sign-in';
import { gameClient } from '../config/gameClient';
import { useUnifiedNavigation } from '../phaser/system/platform';

/** The save slot the sample writes. */
const SAMPLE_SAVE_SLOT = 'sample';

/**
 * The room the networked sample joins: `NETWORK_SAMPLE_SESSION` in `phaser/classes/NetworkSampleConfig.ts`, repeated
 * here because that file imports Phaser, which stays out of the page's first chunk.
 */
const SAMPLE_ROOM_NAME = 'phaser-template-sample';

/** The score the sample posts: a lap time in milliseconds. */
const SAMPLE_SCORE = 61_250;

/**
 * A sample online menu over the game: sign in with Discord, save, post a score, buy a test item and join a room, all
 * through the Discord Game Client. Joining opens the networked sample (`NetworkGameMode`), which takes the game server's
 * address and the player's token from the client. React state changes only on a click or a client event — there is
 * no frame loop. Lazy-loaded by `app.tsx` only when the project has a Game Backend; replace it with the game's own menu.
 */
export default function SampleOnlineMenu() {
  return gameClient === null ? null : <OnlineMenuPanel client={gameClient} />;
}

/** Props of the menu's panel. */
interface OnlineMenuPanelProps {
  /** The game's one Discord Game Client (`src/config/gameClient.ts`). */
  client: GameClient;
}

/**
 * The menu's panel: the player line, one button per online service and the last action's sentence.
 * @param props The panel's props.
 */
function OnlineMenuPanel({ client }: OnlineMenuPanelProps) {
  const [player, setPlayer] = useState<PlayerIdentity | null>(client.player);
  const [statusText, setStatusText] = useState<string>('Sign in to try the online services.');
  const [isBusy, setBusy] = useState<boolean>(false);
  const [isOpen, setOpen] = useState<boolean>(true);
  const { navigate } = useUnifiedNavigation();

  /**
   * Checks the sample room, then opens the networked sample, which joins it with the client's connection.
   * @returns The sentence to show.
   */
  const joinSampleRoom = async (): Promise<string> => {
    const joinCheck = await multiplayer(client).checkJoin(SAMPLE_ROOM_NAME);
    // `roomClosed` means nobody is in the room yet, so this player opens it.
    if (joinCheck.status === 'refused' && joinCheck.reason !== 'roomClosed') return joinCheck.message;
    if (joinCheck.status === 'notSent') return joinCheck.message;
    navigate('/play', { gameMode: 'NetworkGameMode' });
    return `Joining ${SAMPLE_ROOM_NAME}…`;
  };

  useEffect(() => {
    const stopSignedIn = client.on('signedIn', (event) => setPlayer(event.player));
    const stopSignedOut = client.on('signedOut', () => setPlayer(null));
    void signIn(client).current().then((answer) => {
      if (answer.status === 'ok') setPlayer(answer.value);
    });
    return () => {
      stopSignedIn();
      stopSignedOut();
    };
  }, [client]);

  /**
   * Runs one menu action with the buttons disabled, then shows its sentence.
   * @param action The action; it answers the sentence to show.
   */
  const runAction = async (action: () => Promise<string>): Promise<void> => {
    setBusy(true);
    setStatusText('Working…');
    setStatusText(await action());
    setBusy(false);
  };

  if (!isOpen) {
    return (
      <button type="button" style={styles.reopenButton} onClick={() => setOpen(true)}>
        Online
      </button>
    );
  }

  return (
    <aside style={styles.panel} aria-label="Sample online menu">
      <header style={styles.header}>
        <strong>Online sample</strong>
        <button type="button" style={styles.closeButton} aria-label="Hide the online menu" onClick={() => setOpen(false)}>
          ×
        </button>
      </header>
      <p style={styles.playerLine}>{player === null ? 'Not signed in' : `Signed in as ${player.displayName}`}</p>
      {player === null ? (
        <button type="button" style={styles.button} disabled={isBusy} onClick={() => void runAction(() => signInWithDiscord(client))}>
          Sign in with Discord
        </button>
      ) : (
        <div style={styles.buttonGrid}>
          <button type="button" style={styles.button} disabled={isBusy} onClick={() => void runAction(() => saveSampleGame(client))}>
            Save
          </button>
          <button type="button" style={styles.button} disabled={isBusy} onClick={() => void runAction(() => postSampleScore(client))}>
            Post a score
          </button>
          <button type="button" style={styles.button} disabled={isBusy} onClick={() => void runAction(() => buyTestItem(client))}>
            Buy a test item
          </button>
          <button type="button" style={styles.button} disabled={isBusy} onClick={() => void runAction(joinSampleRoom)}>
            Join a room
          </button>
          <button type="button" style={styles.secondaryButton} disabled={isBusy} onClick={() => void runAction(() => signOutPlayer(client))}>
            Sign out
          </button>
        </div>
      )}
      <p style={styles.statusLine} role="status">{statusText}</p>
    </aside>
  );
}

/**
 * Signs the player in with Discord (the page goes to Discord and comes back signed in).
 * @param client The game's client.
 * @returns The sentence to show.
 */
async function signInWithDiscord(client: GameClient): Promise<string> {
  const answer = await signIn(client).withDiscord();
  return answer.status === 'ok' ? `Welcome, ${answer.value.displayName}.` : answer.message;
}

/**
 * Signs the player out.
 * @param client The game's client.
 * @returns The sentence to show.
 */
async function signOutPlayer(client: GameClient): Promise<string> {
  const answer = await signIn(client).signOut();
  return answer.status === 'ok' ? 'Signed out.' : answer.message;
}

/**
 * Saves the sample slot, passing the revision last read so a save from another device is never overwritten.
 * @param client The game's client.
 * @returns The sentence to show.
 */
async function saveSampleGame(client: GameClient): Promise<string> {
  const stored: GameClientResult<SaveSlot> = await saves(client).read(SAMPLE_SAVE_SLOT);
  const isNewSlot = stored.status === 'refused' && stored.reason === 'notFound';
  if (stored.status !== 'ok' && !isNewSlot) return stored.message;
  const expectedRevision: number | null = stored.status === 'ok' ? stored.value.revision : null;
  const answer = await saves(client).write(SAMPLE_SAVE_SLOT, { savedAt: new Date().toISOString() }, expectedRevision);
  return answer.status === 'ok' ? `Saved (revision ${answer.value.revision}).` : answer.message;
}

/**
 * Posts the sample lap time to the game's first Casual board.
 * @param client The game's client.
 * @returns The sentence to show.
 */
async function postSampleScore(client: GameClient): Promise<string> {
  const boards = await leaderboards(client).listBoards();
  if (boards.status !== 'ok') return boards.message;
  const casualBoard = boards.value.find((board) => board.kind === 'casual');
  if (casualBoard === undefined) return 'The game has no Casual board yet — add one in the App Builder.';
  const answer = await leaderboards(client).post(casualBoard.boardId, SAMPLE_SCORE);
  if (answer.status !== 'ok') return answer.message;
  if (answer.value.queued) return `Score kept on this device; it is sent to ${casualBoard.name} once online.`;
  return `Score posted to ${casualBoard.name}${answer.value.rank === null ? '' : ` — rank ${answer.value.rank}`}.`;
}

/**
 * Buys the game's first product on sale; in test mode the Pay Station takes Xsolla's test cards.
 * @param client The game's client.
 * @returns The sentence to show.
 */
async function buyTestItem(client: GameClient): Promise<string> {
  const products = await shop(client).listProducts();
  if (products.status !== 'ok') return products.message;
  const testItem = products.value.find((product) => product.isForSale && product.kind === 'item');
  if (testItem === undefined) return 'The shop has no item on sale yet — add one in the App Builder.';
  const answer = await shop(client).buy(testItem.productId);
  if (answer.status !== 'ok') return answer.message;
  return answer.value.outcome === 'success' ? `${testItem.name} bought.` : `The Pay Station closed (${answer.value.outcome}).`;
}

/** The menu's look, kept in this file so the template's own styles stay untouched. */
const styles: Record<string, CSSProperties> = {
  panel: {
    position: 'fixed',
    top: 'calc(env(safe-area-inset-top, 0px) + 12px)',
    right: 'calc(env(safe-area-inset-right, 0px) + 12px)',
    zIndex: 1000,
    width: 260,
    padding: '12px 14px',
    border: '1px solid rgba(255, 255, 255, 0.16)',
    borderRadius: 14,
    color: '#ffffff',
    background: 'rgba(21, 19, 28, 0.92)',
    boxShadow: '0 10px 28px rgba(0, 0, 0, 0.3)',
    font: '500 13px/1.4 system-ui, "Segoe UI", Roboto, sans-serif',
  },
  header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  closeButton: { border: 0, background: 'transparent', color: 'inherit', fontSize: 18, lineHeight: 1, cursor: 'pointer' },
  playerLine: { margin: '0 0 10px', opacity: 0.8 },
  buttonGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 },
  button: {
    minHeight: 36,
    padding: '0 10px',
    border: 0,
    borderRadius: 8,
    color: '#ffffff',
    background: '#5865f2',
    font: 'inherit',
    fontWeight: 600,
    cursor: 'pointer',
  },
  secondaryButton: {
    minHeight: 36,
    padding: '0 10px',
    border: '1px solid rgba(255, 255, 255, 0.24)',
    borderRadius: 8,
    color: '#ffffff',
    background: 'transparent',
    font: 'inherit',
    cursor: 'pointer',
  },
  statusLine: { margin: '10px 0 0', minHeight: 18, fontSize: 12, opacity: 0.85 },
  reopenButton: {
    position: 'fixed',
    top: 'calc(env(safe-area-inset-top, 0px) + 12px)',
    right: 'calc(env(safe-area-inset-right, 0px) + 12px)',
    zIndex: 1000,
    minHeight: 36,
    padding: '0 14px',
    border: '1px solid rgba(255, 255, 255, 0.16)',
    borderRadius: 999,
    color: '#ffffff',
    background: '#15131c',
    font: '600 13px/1 system-ui, "Segoe UI", Roboto, sans-serif',
    cursor: 'pointer',
  },
};
