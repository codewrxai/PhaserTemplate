import platformLogo from '../assets/logo.svg';
import spinnerLogo from '../assets/spinner.svg';

/** The preloader shown while the `/play` route's engine chunk downloads, before the splash screen takes over. */
export function DefaultPreloader() {
  return (
    <div style={{ position: 'fixed', inset: 0, backgroundColor: '#121721', display: 'grid', placeItems: 'center', zIndex: 10001 }}>
      <div style={{ position: 'absolute', right: '18px', bottom: '12px', fontFamily: 'Arial', fontSize: '12px', color: 'white', opacity: 0.9, letterSpacing: '0.3px' }}>
        Downloading ...
      </div>
      <img src={platformLogo} alt="Loading" style={{ position: 'absolute', width: '150px' }} />
    </div>
  );
}

export { platformLogo, spinnerLogo };
