export type PageScreen = 'join' | 'lobby' | 'countdown' | 'game' | 'end';

/** The parts of the page that the menu moves and shows. Only what is used here, so a test can fake it. */
export interface MenuParts {
  menu: { hidden: boolean | string; open: boolean; contains(node: unknown): boolean; before(...nodes: unknown[]): void; after(...nodes: unknown[]): void };
  /** The place in the menu where the buttons go. */
  inside: { append(...nodes: unknown[]): void };
  /** Full screen and sound: before the menu when they are outside. */
  beforeMenu: readonly unknown[];
  /** Leave and the help text of full screen: after the menu when they are outside. */
  afterMenu: readonly unknown[];
  /** For the touch outside of the menu. */
  document: { addEventListener(type: 'pointerdown', listener: (event: { target: unknown }) => void): void };
}

/** Returns the function to call on every screen change. */
export function bindMenu(parts: MenuParts): (screen: PageScreen) => void {
  const { menu } = parts;
  parts.document.addEventListener('pointerdown', (event) => {
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  });
  return (screen) => {
    const playing = screen === 'game';
    menu.open = false;
    menu.hidden = !playing;
    if (playing) {
      parts.inside.append(...parts.beforeMenu, ...parts.afterMenu);
    } else {
      menu.before(...parts.beforeMenu);
      menu.after(...parts.afterMenu);
    }
  };
}
