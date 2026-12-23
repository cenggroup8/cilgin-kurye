// Stops the browser from treating the game like a web page: pinch zoom on iPhone
// (gesture events, which Safari sends besides touches), double click zoom, the
// long-press menu and text selection. Touch and pointer events are not touched,
// so several fingers on the driving buttons keep working.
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
