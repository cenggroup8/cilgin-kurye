import { bindControls, Controls, type Control } from './controls/controls.ts';
import type { GameFrame } from './game-state.ts';
import type { NetClient } from './net/index.ts';
import { Predictor } from './predict/predictor.ts';
import { MAX_SPEED } from './predict/stub-bike.ts';
import { CityScene, EngineAudio, FrameRate, SnapshotBuffer, blendCar, blendPlayer, loadScooter, type CityPlan, type ScenePlayer } from './scene/index.ts';
import { fromPredictorPose } from './screens/hud/compass-source.ts';
import { createGameView } from './screens/hud/game-view.ts';
import { createFrameToaster, createToastModel } from './screens/hud/toast-model.ts';
import { TICKS_PER_SECOND } from './screens/placeholder-types.ts';

export function mountGame(root: HTMLElement, client: NetClient, soundButton: HTMLButtonElement, replay: boolean) {
  const canvas = root.querySelector<HTMLCanvasElement>('canvas')!;
  const loadStatus = root.querySelector<HTMLElement>('.scene-status')!;
  const hud = createGameView(root, { onFindMe: () => client.findMe() });
  const predictor = new Predictor();
  const frameRate = new FrameRate();
  const audio = new EngineAudio();
  audio.useGameSounds();
  audio.setMuted(true);
  const audioSession = (navigator as Navigator & { audioSession?: { type: 'auto' | 'playback' } }).audioSession;
  let soundEnabled = false;

  function setAudioPlaying(playing: boolean) {
    if (audioSession) audioSession.type = playing ? 'playback' : 'auto';
    audio.setMuted(!playing);
  }

  soundButton.addEventListener('click', async () => {
    if (soundEnabled) {
      soundEnabled = false;
      soundButton.textContent = 'Sesi aç';
    } else {
      // Select media playback even when the iPhone's ringer is silenced.
      if (audioSession) audioSession.type = 'playback';
      soundEnabled = await audio.start();
      soundButton.textContent = soundEnabled ? 'Sesi kapat' : 'Sesi yeniden aç';
    }
    setAudioPlaying(!root.hidden && soundEnabled);
  });
  const cars = new SnapshotBuffer(blendCar);
  const rivals = new SnapshotBuffer(blendPlayer);
  let toast = createToastModel(performance, { durationMs: 1800 });
  let toaster = createFrameToaster(toast);
  let frame: GameFrame | null = null;
  let self: ScenePlayer | undefined;
  let scene: CityScene | undefined;
  let loading = false;
  let ready = false;
  let request = 0;
  let last = 0;
  let unbind: (() => void) | undefined;
  const idle: Control = { seq: 0, throttle: 0, brake: 0, steer: 0 };
  let input = idle;

  const buttons = root.querySelectorAll<HTMLButtonElement>('button[data-control]');
  buttons.forEach((button) => { button.disabled = true; });
  const controls = new Controls((control) => {
    input = control;
    if (client.sendControl(control) && ready) predictor.track(input);
  });

  function setDriving(enabled: boolean) {
    if (enabled === Boolean(unbind)) return;
    buttons.forEach((button) => { button.disabled = !enabled; });
    if (enabled) {
      unbind = bindControls(root, controls);
      controls.start();
    } else {
      unbind?.();
      unbind = undefined;
      controls.stop();
    }
  }

  function reset() {
    setDriving(false);
    ready = false;
    cars.clear();
    rivals.clear();
  }

  function resize() {
    scene?.resize(canvas.clientWidth, canvas.clientHeight);
  }
  new ResizeObserver(resize).observe(canvas);

  async function loadScene() {
    loading = true;
    loadStatus.textContent = '3D şehir yükleniyor…';
    loadStatus.hidden = false;
    try {
      const response = await fetch('./city_plan.json');
      if (!response.ok) throw new Error('City plan could not be loaded');
      const plan: CityPlan = await response.json();
      await loadScooter().catch(() => undefined); // The scene can draw its built-in scooter.
      scene = new CityScene(canvas, plan, matchMedia('(pointer: coarse)').matches);
      scene.onShift = () => audio.shift();
      scene.onCrash = (strength) => audio.crash(strength);
      scene.onSplash = (strength) => audio.splash(strength);
      resize();
      loadStatus.hidden = true;
    } catch {
      loadStatus.textContent = '3D sahne açılamadı.';
    } finally {
      loading = false;
    }
  }

  function draw(now: number) {
    request = requestAnimationFrame(draw);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    frameRate.limit = client.fpsLimit;
    if (scene) {
      scene.targetFps = frameRate.limit ?? 60;
      scene.topSpeed = MAX_SPEED;
    }
    const drawDt = frameRate.frame(now, dt);
    if (!frame || drawDt === null) return;
    if (ready && frame.phase === 'playing' && client.connection === 'connected') {
      predictor.advance(drawDt, input);
    }
    const pose = self ? predictor.getDisplayState() : null;
    const worldPose = pose && fromPredictorPose(pose);
    const drawn = pose && worldPose && self
      ? { ...self, x: worldPose.x, z: worldPose.z, heading: worldPose.headingDeg, speed: pose.speed }
      : null;
    if (scene) {
      const players = rivals.sample(now / 1000);
      if (drawn) players.unshift(drawn);
      scene.update({ self: self?.id ?? null, players, cars: cars.sample(now / 1000), obstacles: frame.obstacles, quake: frame.quake }, drawDt);
      if (replay) scene.setDemoDeliveryTarget(frame.hud.hasPackage ? frame.target : null);
      scene.render();
      client.setFps(frameRate.fps);
      const live = frame.phase === 'playing' && !!drawn;
      audio.update(live ? scene.gearbox.rpm : 0.1, live ? scene.gearbox.load : 0, drawDt);
      audio.skid(live ? scene.skid : 0, drawn?.speed ?? 0);
      audio.quake(scene.quakeLevel);
    }
    hud.update({
      frame: frame.hud, selfPose: worldPose, target: frame.target, toast: toast.pull(),
      connection: client.connection === 'connected' ? 'connected' : 'reconnecting',
      viewport: { width: innerWidth, height: innerHeight }, dt: drawDt,
    });
  }

  return {
    show() {
      root.hidden = false;
      soundButton.hidden = false;
      setAudioPlaying(soundEnabled);
      if (!scene && !loading) void loadScene();
      resize();
      last = performance.now();
      request = requestAnimationFrame(draw);
    },
    hide() {
      root.hidden = true;
      soundButton.hidden = true;
      setAudioPlaying(false);
      reset();
      frame = null;
      toast = createToastModel(performance, { durationMs: 1800 });
      toaster = createFrameToaster(toast);
      cancelAnimationFrame(request);
      client.setFps(0);
      audio.update(0, 0, 0);
      audio.skid(0, 0);
      audio.quake(0);
    },
    disconnected: reset,
    update(next: GameFrame, player: number, tick: number) {
      // The server sends no pickup or delivery event: the messages come from the changes of
      // `hasPackage` and of the score of the own team (`frameToast`).
      toaster.update({ phase: next.phase, ...next.hud });
      frame = next;
      self = next.players.find(({ id }) => id === player);
      const now = performance.now() / 1000;
      cars.push(tick / TICKS_PER_SECOND, next.cars, now);
      rivals.push(tick / TICKS_PER_SECOND, next.players.filter(({ id }) => id !== player), now);
      if (self) {
        const authority = {
          x: self.x, z: self.z, angle: (180 - self.heading) * Math.PI / 180, speed: self.speed,
          fallen: self.fallen, paused: next.phase === 'paused', lastSeq: client.toLocalSeq(next.lastControl),
        };
        if (!ready) predictor.reset(authority);
        else predictor.onServerState(authority);
        ready = true;
      } else {
        ready = false;
      }
      setDriving(next.phase === 'playing' && !!self && !self.fallen && client.connection === 'connected');
    },
  };
}
