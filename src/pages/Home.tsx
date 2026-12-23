import { platformLogo, PLATFORM_NAME } from '../chrome/loading';
import { useUnifiedNavigation } from '../phaser/system/platform';
import './Home.css'

function Home() {

  const { navigate } = useUnifiedNavigation();

  /** Opens the starter scene. */
  const handleButtonClick = (): void => {
    navigate('/play', { gameMode: 'UnderConstruction' });
  };

  return (
    <div id="splash">
      <main className="splash-center">
        <a href="https://phaser.io" target="_blank" rel="noreferrer">
          <img src={platformLogo} className="splash-logo" alt={`${PLATFORM_NAME} logo`} />
        </a>
      </main>
      <footer className="splash-footer">
        <small><a href="" onClick={(e) => { e.preventDefault(); handleButtonClick(); }} >Under Construction</a></small>
      </footer>
    </div>
  )
}

export default Home;
