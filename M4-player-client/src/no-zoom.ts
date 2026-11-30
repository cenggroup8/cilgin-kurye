export function blockPageZoom(doc: Document = document): void {
  const stop = (event: Event) => event.preventDefault();
  for (const type of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) {
    doc.addEventListener(type, stop, { passive: false });
  }
  doc.addEventListener('touchmove', (event) => {
    if ((event as TouchEvent).touches.length > 1) event.preventDefault();
  }, { passive: false });
  let lastEnd = 0;
  doc.addEventListener('touchend', (event) => {
    const now = event.timeStamp;
    const target = event.target as HTMLElement | null;
    const typing = target?.closest('input, textarea, select');
    if (!typing && now - lastEnd < 350) event.preventDefault();
    lastEnd = now;
  }, { passive: false });
}
