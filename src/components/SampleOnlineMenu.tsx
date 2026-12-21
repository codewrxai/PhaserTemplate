import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import type {
  BackendServiceName,
  BackendServiceState,
  BoardView,
  GameClient,
  GameClientResult,
  PlayerIdentity,
  SaveSlot,
  ScoreEntry,
} from '@codewrx/discord-game-client';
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

/** How many of the board's top scores the menu lists after a post. */
const TOP_SCORE_COUNT = 3;

/** The services only a Game Backend gives: the menu shows their buttons only while they are ready. */
const GAME_BACKEND_SERVICES: readonly BackendServiceName[] = ['saves', 'shop', 'multiplayer'];

/** What the menu says under its title while the game has none of the Game Backend's services. */
const OUT_OF_THE_BOX_TEXT = 'Sign-in and a leaderboard work out of the box. Add a Game Backend for saves, a shop and multiplayer.';

/** What the status line says before the first action while nobody is signed in. */
const SIGNED_OUT_IDLE_TEXT = 'Sign in to try the online services.';

/** The ready services before `client.services()` has answered: none. */
const NO_READY_SERVICES: ReadonlySet<BackendServiceName> = new Set<BackendServiceName>();

/** A board's top scores, as the menu lists them after a post. */
interface TopScoresView {
  /** The board's name to show. */
  boardName: string;
  /** The best scores, first place first. */
  entries: ScoreEntry[];
}

/** What posting the sample score answers. */
interface SampleScoreOutcome {
  /** The sentence to show. */
  sentence: string;
  /** The board's top scores after the post, or `null` when the score was not posted or the list could not be read. */
  topScores: TopScoresView | null;
}

/**
 * A sample online menu over the game: sign in with Discord, save, post a score, buy a test item and join a room, all
 * through the Discord Game Client. Joining opens the networked sample (`NetworkGameMode`), which takes the game server's
 * address and the player's token from the client. React state changes only on a click or a client event — there is
 * no frame loop. Lazy-loaded by `app.tsx` when the game has a client; replace it with the game's own menu.
 *
 * Sign-in and scores work out of the box, through CODEWRX Player Services. The save, shop and room buttons show only
 * while the Game Backend service behind each one is ready.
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
 * The menu's panel: the player line, one button per online service that is ready, the last action's sentence and the
 * top scores after a post.
 * @param props The panel's props.
 */
function OnlineMenuPanel({ client }: OnlineMenuPanelProps) {
  const [player, setPlayer] = useState<PlayerIdentity | null>(client.player);
  const [readyServices, setReadyServices] = useState<ReadonlySet<BackendServiceName>>(NO_READY_SERVICES);
  const [hasServicesAnswer, setHasServicesAnswer] = useState<boolean>(false);
  const [topScores, setTopScores] = useState<TopScoresView | null>(null);
  // The last action's sentence; `null` until the first action, while the line greets the player instead.
  const [statusText, setStatusText] = useState<string | null>(null);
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
    let isMounted = true;

    /** Reads which services are ready. It runs when the menu mounts and again after a sign-in; nothing polls. */
    const readReadyServices = async (): Promise<void> => {
      const answer = await client.services();
      if (!isMounted) return;
      if (answer.status === 'ok') setReadyServices(readyServiceNames(answer.value));
      setHasServicesAnswer(true);
    };

    const stopSignedIn = client.on('signedIn', (event) => {
      setPlayer(event.player);
      void readReadyServices();
    });
    const stopSignedOut = client.on('signedOut', () => {
      setPlayer(null);
      setTopScores(null);
    });
    void signIn(client).current().then((answer) => {
      if (isMounted && answer.status === 'ok') setPlayer(answer.value);
    });
    void readReadyServices();
    return () => {
      isMounted = false;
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

  /**
   * Posts the sample score, then lists the board's top scores under the buttons.
   * @returns The sentence to show.
   */
  const postScoreAndListTop = async (): Promise<string> => {
    const outcome: SampleScoreOutcome = await postSampleScore(client);
    setTopScores(outcome.topScores);
    return outcome.sentence;
  };

  const hasGameBackendService: boolean = GAME_BACKEND_SERVICES.some((serviceName) => readyServices.has(serviceName));
  // The out-of-the-box sentence waits for the first answer, so a game with a Game Backend never flashes it.
  const isOutOfTheBox: boolean = hasServicesAnswer && !hasGameBackendService;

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
      {isOutOfTheBox && <p style={styles.outOfTheBoxLine}>{OUT_OF_THE_BOX_TEXT}</p>}
      <p style={styles.playerLine}>{player === null ? 'Not signed in' : `Signed in as ${player.displayName}`}</p>
      {player === null ? (
        <button type="button" style={styles.button} disabled={isBusy} onClick={() => void runAction(() => signInWithDiscord(client))}>
          Sign in with Discord
        </button>
      ) : (
        <div style={styles.buttonGrid}>
          {readyServices.has('saves') && (
            <button type="button" style={styles.button} disabled={isBusy} onClick={() => void runAction(() => saveSampleGame(client))}>
              Save
            </button>
          )}
          <button type="button" style={styles.button} disabled={isBusy} onClick={() => void runAction(postScoreAndListTop)}>
            Post a score
          </button>
          {readyServices.has('shop') && (
            <button type="button" style={styles.button} disabled={isBusy} onClick={() => void runAction(() => buyTestItem(client))}>
              Buy a test item
            </button>
          )}
          {readyServices.has('multiplayer') && (
            <button type="button" style={styles.button} disabled={isBusy} onClick={() => void runAction(joinSampleRoom)}>
              Join a room
            </button>
          )}
          <button type="button" style={styles.secondaryButton} disabled={isBusy} onClick={() => void runAction(() => signOutPlayer(client))}>
            Sign out
          </button>
        </div>
      )}
      <p style={styles.statusLine} role="status">{statusText ?? idleStatusText(player)}</p>
      {topScores !== null && <TopScoresList topScores={topScores} />}
    </aside>
  );
}

/** Props of the top scores list. */
interface TopScoresListProps {
  /** The board's name and its best scores. */
  topScores: TopScoresView;
}

/**
 * The board's best scores, first place first, as the menu lists them after a post.
 * @param props The list's props.
 */
function TopScoresList({ topScores }: TopScoresListProps) {
  return (
    <section style={styles.topScores} aria-label={`Top scores of ${topScores.boardName}`}>
      <strong style={styles.topScoresTitle}>Top scores · {topScores.boardName}</strong>
      <ol style={styles.topScoresList}>
        {topScores.entries.map((entry) => (
          <li key={entry.playerId} style={styles.topScoreRow}>
            <span style={styles.topScoreName}>
              {entry.rank}. {entry.displayName}
            </span>
            <span>{entry.score.toLocaleString()}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * Words the status line before the first action, so a player who comes back from Discord signed in is greeted.
 * @param player The signed-in player, or `null`.
 * @returns The sentence to show.
 */
function idleStatusText(player: PlayerIdentity | null): string {
  return player === null ? SIGNED_OUT_IDLE_TEXT : `Welcome, ${player.displayName}.`;
}

/**
 * Picks the services that can work right now.
 * @param serviceStates Every service's state, as `client.services()` answers it.
 * @returns The names of the services whose state is `ready`.
 */
function readyServiceNames(serviceStates: Record<BackendServiceName, BackendServiceState>): ReadonlySet<BackendServiceName> {
  const serviceNames = Object.keys(serviceStates) as BackendServiceName[];
  return new Set<BackendServiceName>(serviceNames.filter((serviceName) => serviceStates[serviceName] === 'ready'));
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
 * Posts the sample lap time to the game's first Casual board, then reads the board's top scores.
 * @param client The game's client.
 * @returns The sentence to show, and the top scores when the score was posted.
 */
async function postSampleScore(client: GameClient): Promise<SampleScoreOutcome> {
  const boards = await leaderboards(client).listBoards();
  if (boards.status !== 'ok') return { sentence: boards.message, topScores: null };
  const casualBoard = boards.value.find((board) => board.kind === 'casual');
  if (casualBoard === undefined) {
    return { sentence: 'The game has no Casual board yet — add one in the App Builder.', topScores: null };
  }
  const answer = await leaderboards(client).post(casualBoard.boardId, SAMPLE_SCORE);
  if (answer.status !== 'ok') return { sentence: answer.message, topScores: null };
  if (answer.value.queued) {
    return { sentence: `Score kept on this device; it is sent to ${casualBoard.name} once online.`, topScores: null };
  }
  const rankText: string = answer.value.rank === null ? '' : ` — rank ${answer.value.rank}`;
  return { sentence: `Score posted to ${casualBoard.name}${rankText}.`, topScores: await readTopScores(client, casualBoard) };
}

/**
 * Reads a board's best scores for the menu's list.
 * @param client The game's client.
 * @param board The board to read.
 * @returns The board's name and its top scores, or `null` when the list could not be read.
 */
async function readTopScores(client: GameClient, board: BoardView): Promise<TopScoresView | null> {
  const answer = await leaderboards(client).top(board.boardId, { limit: TOP_SCORE_COUNT });
  return answer.status === 'ok' ? { boardName: board.name, entries: answer.value } : null;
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
  outOfTheBoxLine: {
    margin: '0 0 10px',
    padding: '8px 10px',
    borderRadius: 8,
    background: 'rgba(88, 101, 242, 0.2)',
    fontSize: 12,
    fontWeight: 400,
  },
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
  topScores: { marginTop: 10, paddingTop: 10, borderTop: '1px solid rgba(255, 255, 255, 0.16)', fontSize: 12 },
  topScoresTitle: { display: 'block', marginBottom: 6 },
  topScoresList: { display: 'grid', gap: 4, margin: 0, padding: 0, listStyle: 'none' },
  topScoreRow: { display: 'flex', justifyContent: 'space-between', gap: 12, fontVariantNumeric: 'tabular-nums' },
  topScoreName: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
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
