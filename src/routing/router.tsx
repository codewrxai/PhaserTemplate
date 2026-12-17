'use client';

import PhaserSceneViewer from '../phaser/system/phaser';
import { useSceneLoadRequests } from '../phaser/system/sceneload';

/**
 * The /play route: mounts the Phaser scene viewer and remounts it (new key) for every `SceneLoad` request,
 * so a game mode change starts the destination without a page reload.
 */
export default function PlayRoute() {
  const generation = useSceneLoadRequests();
  return (
      <PhaserSceneViewer
        key={generation}
        fullPage={true}
        allowQueryParams={true}
        enableCustomOverlay={true}
      />
  );
}
