import platformLogo from '../assets/platform-logo.svg';
import spinnerLogo from '../assets/spinner.png';
import './splash.css';

/** The game platform's name, shown on Home and in the logo's alternative text. */
export const PLATFORM_NAME: string = 'Phaser';

/**
 * The preloader: the `Suspense` fallback shown while the /play route's code downloads. It is the splash without its
 * spinner and progress bar. The logo uses the splash's own class, so it stays exactly in place when the splash takes over.
 */
export function DefaultPreloader() {
  return (
    <div className="splash splash-preloader">
      <img className="splash-logo-image" src={platformLogo} width={180} height={208} decoding="sync" alt={`${PLATFORM_NAME} logo`} />
      <div className="splash-corner">Downloading ...</div>
    </div>
  );
}

export { platformLogo, spinnerLogo };
