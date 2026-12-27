import './app.css';
import '../../assets/branding/teams/teams.css';
import './screens/screens.css';
import './screens/hud/hud.css';
import './screens/town.css';
import './screens/join.css';
import './screens/moved.css';
import './screens/lobby.css';
import './screens/end.css';
import './game.css';
import { mountGame } from './game.ts';
import { lockGameTouches, lockPageGestures } from './page-gestures.ts';
import { whenVisible } from './page-visible.ts';
import { readGameState, teamId } from './game-state.ts';
import { qualityChoice } from './scene/quality.ts';
import { browserStore, NetClient } from './net/index.ts';
import { createCountdownView, type CountdownView } from './screens/countdown-view.ts';
import { createEndView, type EndView } from './screens/end-view.ts';
import { bindFullscreen, homeScreenHelp } from './screens/fullscreen.ts';
import { codeFromSearch, initialJoinValues } from './screens/join-form.ts';
import { createJoinView, type JoinView } from './screens/join-view.ts';
import { createLobbyView, type LobbyView } from './screens/lobby-view.ts';
import { bindMenu } from './screens/menu.ts';
import { createMovedView, type MovedView } from './screens/moved-view.ts';
import { bindQualityOptions } from './screens/quality-options.ts';
import { bindReplayOptions } from './screens/replay-options.ts';
import { ScreenManager } from './screens/screen-manager.ts';

lockPageGestures();
lockGameTouches(document.querySelector<HTMLElement>('#game')!);
const storage = browserStore();
const client = new NetClient({ store: storage, visible: () => !document.hidden });
const screens = new ScreenManager();
const replayMode = document.documentElement.getAttribute('data-replay');
const replay = replayMode !== null;
const presentation = replayMode === 'presentation';
const app = document.querySelector<HTMLElement>('#app')!;
const soundButton = document.querySelector<HTMLButtonElement>('#game-sound')!;
const quality = qualityChoice(storage.getItem('ck.quality'));
const showQuality = bindQualityOptions(document.querySelector<HTMLElement>('#quality-options')!, (choice) => {
  storage.setItem('ck.quality', choice);
  game.setQuality(choice);
});
showQuality(quality, quality === 'auto' ? 'medium' : quality);
const showFps = document.querySelector<HTMLInputElement>('#show-fps')!;
showFps.checked = storage.getItem('ck.fps') === '1';
const game = mountGame(document.querySelector<HTMLElement>('#game')!, client, soundButton, { replay, presentation, quality, onQuality: showQuality });
game.showFps(showFps.checked);
showFps.addEventListener('change', () => {
  storage.setItem('ck.fps', showFps.checked ? '1' : '0');
  game.showFps(showFps.checked);
});
const status = document.querySelector<HTMLElement>('#phone-status')!;
const actions = document.querySelector<HTMLElement>('#session-actions')!;
const fullscreenButton = document.querySelector<HTMLButtonElement>('#fullscreen')!;
const fullscreenHelp = document.querySelector<HTMLElement>('#fullscreen-help')!;
const closeFullscreenHelp = bindFullscreen(fullscreenButton, fullscreenHelp);
const leaveButton = document.querySelector<HTMLButtonElement>('#leave-game')!;
const menu = document.querySelector<HTMLDetailsElement>('#game-menu')!;
const replayForm = menu.querySelector<HTMLFormElement>('#replay-form')!;
replayForm.hidden = !replay;
if (replay) bindReplayOptions(menu, client, !presentation);
// One ☰ for the whole page: it holds the buttons of the session on the game screen (see `screens/menu.ts`).
const showMenu = bindMenu({
  menu, replay, document,
  inside: menu.querySelector<HTMLElement>('.menu-actions')!,
  beforeMenu: [fullscreenButton, soundButton],
  afterMenu: [leaveButton, fullscreenHelp],
});
const installHelp = homeScreenHelp();
const joinValues = initialJoinValues(location.search, { name: storage.getItem('ck.name'), code: storage.getItem('ck.code') });
let join: JoinView | undefined;
let moved: MovedView | undefined;
let lobby: LobbyView | undefined;
let countdown: CountdownView | undefined;
let end: EndView | undefined;

function hello(name: string, code: string) {
  storage.setItem('ck.left', '0');
  storage.setItem('ck.name', name);
  storage.setItem('ck.code', code);
  joinValues.name = name;
  joinValues.code = code;
  status.textContent = '';
  join?.setRefusal(null);
  client.hello(name, code);
}

function showJoin() {
  join = createJoinView(app, { initialName: joinValues.name, initialCode: joinValues.code, onSubmit: hello, installHelp });
  join.setRefusal(screens.joinRefusal);
}
showJoin();

screens.subscribe((screen, previous) => {
  join?.destroy();
  moved?.destroy();
  lobby?.destroy();
  countdown?.destroy();
  end?.destroy();
  join = moved = lobby = countdown = end = undefined;
  if (previous === 'game') game.hide();
  status.hidden = screen === 'game';
  leaveButton.hidden = screen === 'join' || screen === 'moved';
  actions.toggleAttribute('data-playing', screen === 'game');
  showMenu(screen);
  closeFullscreenHelp();
  switch (screen) {
    case 'join': showJoin(); break;
    case 'moved':
      moved = createMovedView(app, {
        onContinue: () => hello(joinValues.name, joinValues.code),
        onOther: () => screens.onSessionLost(),
      });
      break;
    case 'lobby': game.prepare(); lobby = createLobbyView(app, { onPickTeam: (team) => { client.join(team); } }); break;
    case 'countdown': countdown = createCountdownView(app); break;
    case 'game': game.show(); break;
    case 'end':
      end = createEndView(app, replay ? () => {
        const team = client.player?.team;
        if (team != null) client.join(team);
      } : undefined);
      break;
  }
});

client.subscribe((event) => {
  switch (event.t) {
    case 'welcome': {
      if (joinValues.codeFromUrl && codeFromSearch(location.search) !== joinValues.code) {
        const url = new URL(location.href);
        url.searchParams.delete('code');
        history.replaceState(history.state, '', url);
        joinValues.codeFromUrl = false;
      }
      screens.onWelcome();
      break;
    }
    case 'refused':
      screens.onRefused(event.reason);
      join?.setRefusal(event.reason);
      break;
    case 'connection':
      if (event.state !== 'connected') game.disconnected();
      if (event.state === 'replaced') screens.onMoved();
      join?.setBusy(event.state === 'connecting');
      moved?.setBusy(event.state === 'connecting');
      status.textContent = event.state === 'reconnecting' ? 'Bağlantı koptu, yeniden bağlanıyor…' : '';
      break;
    case 'error':
      if (event.ref === 'join' && lobby) status.textContent = 'Takım seçilemedi.';
      break;
    case 'joined':
      status.textContent = '';
      break;
    case 'state': {
      const player = client.player;
      if (!player) break;
      const team = teamId(player.team);
      const frame = readGameState(event.update.state, player.player, team);
      if (!frame) break;
      screens.onPhase(team === null ? 'lobby' : frame.phase);
      lobby?.update(frame.teamCounts, team, frame.teamSize);
      countdown?.update(frame.countdown);
      end?.update(frame.hud.scores, frame.winners, team);
      if (screens.sceneWanted) game.update(frame, player.player, event.update.seq);
      break;
    }
  }
});

leaveButton.addEventListener('click', () => {
  storage.setItem('ck.left', '1');
  screens.onSessionLost();
  client.leave();
});

addEventListener('online', () => client.wake());
document.addEventListener('visibilitychange', () => { if (!document.hidden) client.wake(); });
// A page the phone opened in the background waits: the player may be driving on another page.
whenVisible(document, () => {
  if (storage.getItem('ck.left') !== '1' && joinValues.name && joinValues.code) hello(joinValues.name, joinValues.code);
});
