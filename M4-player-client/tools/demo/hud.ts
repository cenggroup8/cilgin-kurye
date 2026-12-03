import assert from 'node:assert/strict';
import { readGameState } from '../../src/game-state.ts';
import { countdownText } from '../../src/screens/countdown-model.ts';
import { compassAngle } from '../../src/screens/hud/compass-model.ts';
import { formatTime } from '../../src/screens/hud/hud-model.ts';
import { ScreenManager } from '../../src/screens/screen-manager.ts';
import type { Example, Scenario } from './scenarios.ts';

export const hud: Scenario = {
  title: 'Ekranlar ve HUD',
  run(ticks?: number): Example[] {
    const screens = new ScreenManager();
    screens.onWelcome();
    const self = { x: 20, z: 20, headingDeg: 90 };
    const before = { phase: 'countdown', countdownTicksLeft: ticks ?? 90, remainingSeconds: 45, score: 0, target: null };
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
    if (ticks === undefined) assert.deepEqual(first, { ekran: 'countdown', sayaç: '3', puan: 0, pusulaDerece: null });
    assert.deepEqual(second, { ekran: 'game', sayaç: '0:23', puan: 10, pusulaDerece: 90 });
    const measurement = (result: ReturnType<typeof render>) => ({
      'Açılan ekran': result.ekran, 'Sayaç': result.sayaç, 'Takım puanı': result.puan,
      'Pusula açısı': result.pusulaDerece === null ? 'Hedef yok' : `${result.pusulaDerece}°`,
    });
    return [
      { label: 'Geri sayım',
        input: { 'Sunucu aşaması': before.phase, 'Geri sayım': `${before.countdownTicksLeft} tik`, 'Takım puanı': before.score },
        steps: ['readGameState(durum, 0, 0)', `ScreenManager.onPhase("${before.phase}")`,
          `countdownText(${before.countdownTicksLeft})`], output: measurement(first) },
      { label: 'Sürüş',
        input: { 'Sunucu aşaması': after.phase, 'Kalan süre': `${after.remainingSeconds} sn`, 'Takım puanı': after.score,
          'Sürücü konumu': `x ${self.x} m · z ${self.z} m · yön ${self.headingDeg}°`,
          'Teslimat hedefi': `x ${after.target.x} m · z ${after.target.z} m` },
        steps: ['readGameState(durum, 0, 0)', `ScreenManager.onPhase("${after.phase}")`,
          `formatTime(${after.remainingSeconds})`, 'compassAngle(sürücü, hedef)'], output: measurement(second) },
    ];
  },
};
