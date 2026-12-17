import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { DefaultPreloader } from './chrome/loading';
import { ReactRouterNavAdapter } from './routing/adapter';
import { CodewrxBadge } from './chrome/codewrx-badge';
import Home from './pages/Home';
import backendSettings from './config/game-backend.json';
import './app.css'

// Note: All Phaser imports stay inside the PlayRoute lazy load chunk
const PlayRoute = lazy(() => import('./routing/router'));
// The sample online menu and the Discord Game Client load only when the project has a Game Backend.
const SampleOnlineMenu = lazy(() => import('./components/SampleOnlineMenu'));

/**
 * The router's basename. The app must boot under ANY serving prefix: "/" in dev, but "/play/<shareId>/" when a
 * published build is served by the platform. With a relative vite base (base: "./"), import.meta.env.BASE_URL is "./";
 * resolving it against the document's URL yields the real mount point at runtime. Passing BASE_URL straight to the
 * router gives basename "/./", which matches nothing.
 * @returns The basename path.
 */
function appBasename(): string {
  return new URL(import.meta.env.BASE_URL, window.location.href).pathname;
}

/** The app shell: the landing page on "/" and the Phaser game on "/play". */
function App() {
  return (
    <BrowserRouter basename={appBasename()}>
      <ReactRouterNavAdapter>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/play" element={
            <Suspense fallback={<DefaultPreloader />}>
              <PlayRoute />
            </Suspense>
          } />
        </Routes>
        <CodewrxBadge />
        {backendSettings.gameId && <Suspense fallback={null}><SampleOnlineMenu /></Suspense>}
      </ReactRouterNavAdapter>
    </BrowserRouter>
  )
}

export default App
