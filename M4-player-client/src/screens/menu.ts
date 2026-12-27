// The one menu (the ☰ button) of the phone page. Before it, the game screen had three buttons
// (full screen, sound, leave) in the top right corner, over the compass; the demo of
// `replay-options.ts` had its own ☰ next to them. Now there is one ☰ per screen:
//   - on the game screen the three buttons are in the menu (so they are not over the game),
//   - on the other screens they stay where they were, and the menu is only shown for the demo options
//     of `--replay`,
//   - on the join screen there is no menu.
// The menu is always closed when the screen changes, and it closes when the player touches
// anything outside of it.

export type PageScreen = 'join' | 'moved' | 'lobby' | 'countdown' | 'game' | 'end';

export interface MenuPlan {
  /** The ☰ button is shown. */
  visible: boolean;
  /** The buttons of the session (full screen, sound, leave) are in the menu. */
  actionsInside: boolean;
}

export function menuPlan(screen: PageScreen, replay: boolean): MenuPlan {
  return {
    visible: screen === 'game' || (replay && screen !== 'join' && screen !== 'moved'),
    actionsInside: screen === 'game',
  };
}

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
  replay: boolean;
}

/** Returns the function to call on every screen change. */
export function bindMenu(parts: MenuParts): (screen: PageScreen) => void {
  const { menu } = parts;
  parts.document.addEventListener('pointerdown', (event) => {
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  });
  return (screen) => {
    const plan = menuPlan(screen, parts.replay);
    menu.open = false;
    menu.hidden = !plan.visible;
    if (plan.actionsInside) {
      parts.inside.append(...parts.beforeMenu, ...parts.afterMenu);
    } else {
      menu.before(...parts.beforeMenu);
      menu.after(...parts.afterMenu);
    }
  };
}
