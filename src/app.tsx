import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { DefaultPreloader } from './chrome/loading';
import { ReactRouterNavAdapter } from './routing/adapter';
import { CodewrxBadge } from './chrome/codewrx-badge';
import Home from './pages/Home';
import { gameClient, usesCodewrxSignIn } from './config/gameClient';
import './app.css'

// Note: All Phaser imports stay inside the PlayRoute lazy load chunk
const PlayRoute = lazy(() => import('./routing/router'));
// The default sign-in button and player chip load only while CODEWRX game services are on (`"enabled"` in
// src/config/game-backend.json), the game has its CODEWRX key and a Discord Game Client.
const PlayerSignIn = lazy(() => import('./components/PlayerSignIn'));
// The sample online menu loads only when the game has a Discord Game Client: with a Game Backend, or with CODEWRX
// Player Services alone (sign-in and a simple leaderboard, out of the box).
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
        {usesCodewrxSignIn && gameClient !== null && (
          <Suspense fallback={null}><PlayerSignIn client={gameClient} /></Suspense>
        )}
        {gameClient !== null && <Suspense fallback={null}><SampleOnlineMenu /></Suspense>}
      </ReactRouterNavAdapter>
    </BrowserRouter>
  )
}

export default App
