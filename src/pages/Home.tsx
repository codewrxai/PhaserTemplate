import { platformLogo } from '../chrome/loading';
import { useUnifiedNavigation } from '../phaser/system/platform';
import './Home.css'

/** The landing page: the platform logo and a button that starts the default game mode on `/play`. */
function Home() {
  const { navigate } = useUnifiedNavigation();

  /** Starts the sample game with the default game mode. */
  const handleDefaultButtonClick = (): void => {
    navigate('/play', { gameMode: 'DefaultGameMode' });
  };
  /** Starts sample game in the "Under Construction" state. */
  const handleStarterButtonClick = (): void => {
    navigate('/play', { gameMode: 'UnderConstruction' });
  };

  return (
    <div id="splash">
      <main className="splash-center">
        <a href="https://phaser.io" target="_blank" rel="noreferrer">
          <img src={platformLogo} className="splash-logo" alt="Phaser logo" />
        </a>
      </main>
      <section className="splash-demo" aria-label="Sample game">
        <button type="button" className="splash-demo-button" onClick={handleStarterButtonClick}>Under Construction</button>
      </section>
    </div>
  )
}

export default Home;
