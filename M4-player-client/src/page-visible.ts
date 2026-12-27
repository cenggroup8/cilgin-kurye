// The phone can open the page without the player: an old tab that loads again, a page the browser
// prepares in advance. Such a page is hidden. It must not say hello, because the same player may be
// driving on another page of this phone and would lose the place.

export type VisiblePage = Pick<Document, "hidden" | "addEventListener" | "removeEventListener">;

/** Runs `run` once: now when the page is on the screen, else as soon as it comes on the screen. */
export function whenVisible(page: VisiblePage, run: () => void): void {
  if (!page.hidden) {
    run();
    return;
  }
  const check = () => {
    if (page.hidden) return;
    page.removeEventListener("visibilitychange", check);
    run();
  };
  page.addEventListener("visibilitychange", check);
}
