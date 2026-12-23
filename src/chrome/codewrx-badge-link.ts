/**
 * Decides what the codewrx badge says and where it leads. Pure, so it can be tested without a page.
 * The badge looks and behaves the same on every host: codewrx.games, Netlify, Vercel or the developer's own.
 */

/** What the badge needs to know about the page it is on. */
export interface BadgeSituation {
  isEnabled: boolean;
  repositoryUrl: string;
  /** The route inside the app, without the base path, for example `/` or `/play`. */
  route: string;
}

/** The badge's text and the address it opens. */
export interface BadgeLink {
  /** The words before the brand name. */
  action: string;
  address: string;
}

/** The App Builder's home page, opened by a badge with no repository to remix. */
const APP_BUILDER_ADDRESS: string = "https://codewrx.ai/";

/** The App Builder's page that asks before copying a public repository into a new project. */
const REPOSITORY_IMPORT_ADDRESS: string = "https://codewrx.ai/git?url=";

/** The brand name, the second part of the badge. */
export const BADGE_BRAND: string = "codewrx";

/** The badge's first part when there is nothing to remix. */
const MADE_WITH_ACTION: string = "Made with";

/** The badge's first part when the game has a public repository to remix. */
const REMIX_WITH_ACTION: string = "Remix with";

/** The route of the game itself, where the badge would cover the game and its controls. */
const GAME_ROUTE: string = "/play";

/** The hosts whose public repositories the App Builder can copy. */
const REMIXABLE_HOSTS: readonly string[] = ["github.com", "gitlab.com"];

/** A repository page names at least an owner and a repository (GitLab may add subgroups in between). */
const MINIMUM_REPOSITORY_PATH_SEGMENTS: number = 2;

/**
 * The badge to show, or `null` when there is none.
 * There is none when the badge is turned off or the player is on the game route. A valid public repository makes it
 * a remix badge; anything else (empty, not https, another host, no repository name) makes it a plain one.
 * @param situation - The settings of the game and the route the player is on.
 * @returns The text and address of the badge, or `null` to show nothing.
 */
export function describeBadge(situation: BadgeSituation): BadgeLink | null {
  if (!situation.isEnabled) return null;
  if (isGameRoute(situation.route)) return null;

  const repositoryUrl: string = situation.repositoryUrl.trim();
  if (!isRemixableRepository(repositoryUrl)) {
    return { action: MADE_WITH_ACTION, address: APP_BUILDER_ADDRESS };
  }
  return { action: REMIX_WITH_ACTION, address: REPOSITORY_IMPORT_ADDRESS + encodeURIComponent(repositoryUrl) };
}

/**
 * Tells whether a route is the game itself, with or without a trailing slash.
 * @param route - The route inside the app, without the base path.
 * @returns `true` on the game route.
 */
function isGameRoute(route: string): boolean {
  const routeWithoutTrailingSlash: string = route.length > 1 ? route.replace(/\/+$/, "") : route;
  return routeWithoutTrailingSlash === GAME_ROUTE;
}

/**
 * Tells whether an address is a public repository page the App Builder can remix:
 * an `https` address on GitHub or GitLab, with no credentials, that names an owner and a repository.
 * @param repositoryUrl - The address to check, already trimmed.
 * @returns `true` when the badge may offer a remix of it.
 */
function isRemixableRepository(repositoryUrl: string): boolean {
  const parsedUrl: URL | null = parseAddress(repositoryUrl);
  if (parsedUrl === null) return false;
  if (parsedUrl.protocol !== "https:") return false;
  if (!REMIXABLE_HOSTS.includes(parsedUrl.hostname)) return false;
  if (parsedUrl.username !== "" || parsedUrl.password !== "") return false;

  const pathSegments: string[] = parsedUrl.pathname.split("/").filter((segment: string) => segment !== "");
  return pathSegments.length >= MINIMUM_REPOSITORY_PATH_SEGMENTS;
}

/**
 * Parses an absolute address.
 * @param address - The text to parse.
 * @returns The parsed address, or `null` when the text is not an absolute address.
 */
function parseAddress(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}
