import type { CSSProperties, ReactElement } from 'react';
import { useLocation } from 'react-router-dom';
import { REMIX_REPOSITORY_URL, SHOW_CODEWRX_BADGES } from '../config/codewrx';
import { BADGE_BRAND, BadgeLink, describeBadge } from './codewrx-badge-link';
import { PLATFORM_COLOR } from './loading';
import './codewrx-badge.css';

/** Hands the platform's color to codewrx-badge.css, which is the same file in every starter. */
const BADGE_STYLE = { '--platform-color': PLATFORM_COLOR } as CSSProperties;

/**
 * The codewrx badge: a slim label fixed at the bottom center of every page except the game route.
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
    <a className="codewrx-badge" style={BADGE_STYLE} href={badge.address} target="_blank" rel="noopener" aria-label={`${badge.action} ${BADGE_BRAND}`}>
      <span className="codewrx-badge-action">{badge.action}</span>
      <span className="codewrx-badge-brand">{BADGE_BRAND}</span>
    </a>
  );
}
