import assert from 'node:assert/strict';
import { readGameState } from '../../src/game-state.ts';
import { countdownText } from '../../src/screens/countdown-model.ts';
import { compassAngle } from '../../src/screens/hud/compass-model.ts';
import { formatTime } from '../../src/screens/hud/hud-model.ts';
import { ScreenManager } from '../../src/screens/screen-manager.ts';
import type { Scenario } from './scenarios.ts';

export const hud: Scenario = {
  title: 'Ekranlar ve HUD',
  run() {
    const screens = new ScreenManager();
    screens.onWelcome();
    const self = { x: 20, z: 20, headingDeg: 90 };
    const before = { phase: 'countdown', countdownTicksLeft: 90, remainingSeconds: 45, score: 0, target: null };
    const after = { phase: 'playing', remainingSeconds: 23, score: 10, target: { x: 20, z: 40 } };
    const render = (input: typeof before | typeof after) => {
      const { score, target, ...state } = input;
      const frame = readGameState({
        ...state, scores: [{ team: 0, score }], players: [{ index: 0, team: 0, delivery: { compassTarget: target } }],
      }, 0, 0)!;
      screens.onPhase(frame.phase);
      return {
        ekran: screens.screen,
        sayaç: frame.countdown === undefined ? formatTime(frame.hud.remainingSeconds) : countdownText(frame.countdown),
        puan: frame.hud.scores[0],
        pusulaDerece: frame.target && compassAngle(self, frame.target),
      };
    };
    const first = render(before);
    const second = render(after);
    assert.deepEqual(first, { ekran: 'countdown', sayaç: '3', puan: 0, pusulaDerece: null });
    assert.deepEqual(second, { ekran: 'game', sayaç: '0:23', puan: 10, pusulaDerece: 90 });
    return [
      { label: 'Geri sayım', input: before, output: first },
      { label: 'Sürüş', input: { ...after, sürücü: self }, output: second },
    ];
  },
};
