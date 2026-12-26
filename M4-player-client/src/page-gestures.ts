// Stops the browser from treating the game like a web page: pinch zoom on iPhone
// (gesture events, which Safari sends besides touches), double click zoom, the
// long-press menu and text selection. Outside the game screen touch and pointer events
// are not touched, so ordinary buttons and fields keep working.
const typing = (target: EventTarget | null) =>
  target instanceof Element && target.closest('input, textarea, select, [contenteditable]') !== null;

export function lockPageGestures(doc: Document = document): void {
  const stop = (event: Event) => event.preventDefault();
  for (const type of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) {
    doc.addEventListener(type, stop, { passive: false });
  }
  for (const type of ['contextmenu', 'selectstart']) {
    doc.addEventListener(type, (event) => {
      if (!typing(event.target)) event.preventDefault();
    });
  }
}

/**
 * Turns off what an iPhone does with a finger that stays on the game screen: the magnifier
 * (it opens on a tap and hold even where text cannot be selected) and the focus. Only stopping
 * the touch itself does that. The driving buttons listen to pointer events, which still come.
 * A stopped touch makes no click, so a button that waits for one (Find me) gets it here.
 */
export function lockGameTouches(root: HTMLElement): void {
  root.addEventListener('touchstart', (event) => event.preventDefault(), { passive: false });
  root.addEventListener('touchend', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button:not([data-control])');
    const touch = event.changedTouches[0];
    if (button && touch && button.contains(root.ownerDocument.elementFromPoint(touch.clientX, touch.clientY))) button.click();
  });
}
