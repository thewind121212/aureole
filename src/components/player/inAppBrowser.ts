import { isIPhone } from "./iphone";

/**
 * Zalo's iPhone browser, where room links get opened from chats, plays every video in the
 * phone's own full-screen player, locked upright: the room and its chat are gone the moment
 * anything plays. Safari plays the video inside the page.
 */
export const fullScreenOnlyBrowser = isIPhone && /\bZalo\b/i.test(navigator.userAgent);

const STAY_KEY = "aureole.watchInApp";

/** The viewer chose to watch inside Zalo anyway, for this visit. */
export function stayedInApp(): boolean {
  try {
    return sessionStorage.getItem(STAY_KEY) === "1";
  } catch {
    return false;
  }
}

export function stayInApp(): void {
  try {
    sessionStorage.setItem(STAY_KEY, "1");
  } catch {
    // Private mode: the choice lasts until the page reloads.
  }
}

/**
 * The same address in the form iOS 17+ hands to Safari when an app passes it on to the system.
 * Undocumented, so the page also offers to copy the link.
 */
export function safariHref(href: string): string {
  return href.replace(/^(https?):\/\//i, "x-safari-$1://");
}
