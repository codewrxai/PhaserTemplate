import type { CSSProperties } from 'react';
import { platformLogo, PLATFORM_COLOR, PLATFORM_NAME } from '../chrome/loading';
import { useUnifiedNavigation } from '../phaser/system/platform';
import './Home.css'

/** Hands the platform's color to Home.css, which is the same file in every starter. */
const PLAY_BUTTON_STYLE = { '--platform-color': PLATFORM_COLOR } as CSSProperties;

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
        <button type="button" className="splash-play" style={PLAY_BUTTON_STYLE} onClick={handleButtonClick}>
          <span className="splash-play-icon" aria-hidden="true">
            <svg viewBox="0 0 18 20"><path d="M1.5 1.2v17.6L17 10z" /></svg>
          </span>
          PLAY
        </button>
      </main>
    </div>
  )
}

export default Home;
