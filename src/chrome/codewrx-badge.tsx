import { ReactElement } from 'react';
import { useLocation } from 'react-router-dom';
import { REMIX_REPOSITORY_URL, SHOW_CODEWRX_BADGES } from '../config/codewrx';
import { BadgeLink, describeBadge } from './codewrx-badge-link';
import './codewrx-badge.css';

/**
 * The codewrx badge: a small link fixed at the bottom left of every page except the game route.
 * It reads its settings from `src/config/codewrx.ts` and opens the App Builder (or its remix page) in a new tab.
 * It is static chrome, so it keeps no state, starts no timer and runs no frame loop; it renders again only when
 * the route changes. Render it inside the router.
 * @returns The badge link, or nothing when the badge is turned off or the player is in the game.
 */
export function CodewrxBadge(): ReactElement | null {
  const route: string = useLocation().pathname;
  const badge: BadgeLink | null = describeBadge({
    isEnabled: SHOW_CODEWRX_BADGES,
    repositoryUrl: REMIX_REPOSITORY_URL,
    route,
  });
  if (badge === null) return null;

  return (
    <a className="codewrx-badge" href={badge.address} target="_blank" rel="noopener">
      {badge.label}
    </a>
  );
}
