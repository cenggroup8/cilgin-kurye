import { bindControls, Controls, type Control } from './controls/controls.ts';
import type { GameFrame } from './game-state.ts';
import type { NetClient } from './net/index.ts';
import { BikePredictor, TICK_S, type WorldPlan } from './predict/bike-predictor.ts';
import { CityScene, EngineAudio, STORE_RADIUS_M, FrameRate, SnapshotBuffer, advance, blendCar, blendPlayer, loadScooter, loadTeamLogos, playerColor, type CityPlan, type QualityChoice, type QualityLevel, type ScenePlayer } from './scene/index.ts';
import { createGameView } from './screens/hud/game-view.ts';
import { createPerfView } from './screens/hud/perf-view.ts';
import { QUALITY_LABELS } from './screens/quality-options.ts';
import { createFrameToaster, createToastModel } from './screens/hud/toast-model.ts';
import { TICKS_PER_SECOND } from './screens/placeholder-types.ts';

const NONE: readonly [] = [];

/** The rider is in the depot and a package waits, but the motorcycle still rolls: M1 gives it only after a stop. */
function mustStop(frame: GameFrame, pose: { x: number; z: number } | null, speed: number): boolean {
  const { hasPackage, myTeam } = frame.hud;
  if (hasPackage || myTeam === null || !frame.target || !pose || !(frame.waiting[myTeam]! > 0)) return false;
  return Math.abs(speed) > 0.5 && Math.hypot(pose.x - frame.target.x, pose.z - frame.target.z) < STORE_RADIUS_M;
}

export function mountGame(
  root: HTMLElement, client: NetClient, soundButton: HTMLButtonElement, { presentation, quality, onQuality }: {
    replay?: boolean; presentation: boolean;
    /** The graphics level that the player picked, and what to show when the drawn level changes. */
    quality: QualityChoice; onQuality: (choice: QualityChoice, level: QualityLevel) => void;
  },
) {
  const canvas = root.querySelector<HTMLCanvasElement>('canvas')!;
  const loadStatus = root.querySelector<HTMLElement>('.scene-status')!;
  const hud = createGameView(root, { onFindMe: () => client.findMe() });
  const perf = createPerfView(root);
  let predictor: BikePredictor | null = null;
  let selfId = -1;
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
  let tickTime = 0;
  const controls = new Controls((control) => {
    input = ready && predictor ? predictor.allowed(control) : control;
    if (client.sendControl(input) && ready) predictor?.track(input);
  }, { ownClock: false });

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
      const plan: CityPlan & WorldPlan = await response.json();
      predictor = new BikePredictor(plan, presentation);
      ready = false;
      // The scene can draw its built-in scooter, and signs and boxes without a logo.
      await Promise.all([loadScooter().catch(() => undefined), loadTeamLogos().catch(() => undefined)]);
      scene = new CityScene(canvas, plan, matchMedia('(pointer: coarse)').matches);
      scene.onQuality = onQuality;
      scene.setQuality(quality);
      scene.onShift = (kind) => audio.shift(kind);
      scene.onCrash = (strength) => audio.crash(strength);
      scene.onSplash = (strength) => audio.splash(strength);
      resize();
      scene.warmUp();
      loadStatus.hidden = true;
    } catch {
      loadStatus.textContent = '3D sahne açılamadı.';
    } finally {
      loading = false;
    }
  }

  /** What the last frame drew, for the frame meter. */
  const drawnNow = () => ({
    calls: scene?.renderer.info.render.calls ?? 0, triangles: scene?.renderer.info.render.triangles ?? 0,
    width: canvas.width, height: canvas.height, level: QUALITY_LABELS[scene?.quality.level ?? 'medium'],
  });

  function draw(now: number) {
    request = requestAnimationFrame(draw);
    const started = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    frameRate.limit = client.fpsLimit;
    if (scene) {
      scene.fpsLimit = frameRate.limit;
      scene.topSpeed = predictor?.ownTopSpeed ?? 35;
    }
    const drawDt = frameRate.frame(now, dt);
    if (!frame || drawDt === null) return;
    if (ready && frame.phase === 'playing' && client.connection === 'connected') {
      tickTime += drawDt;
      let ticks = 0;
      while (tickTime >= TICK_S && ticks < 4) {
        controls.step(TICK_S);
        tickTime -= TICK_S;
        ticks++;
      }
      tickTime = Math.min(tickTime, TICK_S);
      predictor?.advance(ticks > 0 ? tickTime : drawDt);
    }
    const pose = self && ready ? predictor?.pose() ?? null : null;
    const worldPose = pose && { x: pose.x, z: pose.z, headingDeg: pose.heading };
    const drawn = pose && self ? { ...self, ...pose } : null;
    if (scene) {
      // Drawn where they are now, like the own motorcycle: see `advance`.
      const players = advance(rivals.sample(now / 1000));
      if (drawn) players.unshift(drawn);
      scene.update({ self: self?.id ?? null, players, cars: advance(cars.sample(now / 1000)), obstacles: frame.obstacles, quake: frame.quake, orders: frame.phase === 'playing' || frame.phase === 'paused' ? frame.orders : NONE, waiting: frame.waiting }, drawDt);
      // The light colour of the team: the marker adds its light to the road, a dark one would not show.
      scene.setTarget(frame.phase === 'playing' ? frame.target : null, frame.hud.hasPackage, frame.hud.myTeam === null ? undefined : playerColor(frame.hud.myTeam, 0));
      scene.render();
      client.setFps(frameRate.fps);
      const live = frame.phase === 'playing' && !!drawn;
      audio.update(live ? scene.gearbox.rpm : 0.1, live ? scene.gearbox.load : 0, drawDt);
      audio.skid(live ? scene.skid : 0, drawn?.speed ?? 0);
      audio.quake(scene.quakeLevel);
    }
    hud.update({
      frame: frame.hud, selfPose: worldPose, target: frame.target, compass: frame.compass, toast: toast.pull(),
      connection: client.connection === 'connected' ? 'connected' : 'reconnecting',
      stopForPackage: frame.phase === 'playing' && mustStop(frame, worldPose, drawn?.speed ?? 0),
      viewport: { width: innerWidth, height: innerHeight }, dt: drawDt,
      ...(drawn ? { speed: Math.abs(drawn.speed), topSpeed: predictor?.ownTopSpeed } : {}),
    });
    perf.frame(now, performance.now() - started, drawnNow, frameRate.limit);
  }

  return {
    /** Loads the city while the player waits in the lobby, so the match does not start with a frozen picture. */
    prepare() {
      if (!scene && !loading) void loadScene();
    },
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
      scene?.clearOrders();
      frame = null;
      toast = createToastModel(performance, { durationMs: 1800 });
      toaster = createFrameToaster(toast);
      cancelAnimationFrame(request);
      client.setFps(0);
      audio.update(0, 0, 0);
      audio.skid(0, 0);
      audio.quake(0);
    },
    showFps(on: boolean) { perf.show(on); },
    setQuality(choice: QualityChoice) {
      quality = choice;
      scene?.setQuality(choice);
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
      if (self && predictor) {
        const lastSeq = client.toLocalSeq(next.lastControl);
        if (!ready || selfId !== self.id) predictor.reset(self.id, self, lastSeq);
        else predictor.onServerState(self, lastSeq, next.orders.find(({ id }) => id === player)?.loadTicks ?? 0);
        predictor.setTeam(self.team);
        if (next.physics) predictor.setPhysics(next.physics.params, next.physics.speedFactor);
        predictor.setScene({ obstacles: next.obstacles, cars: next.cars, quake: next.quake && { centerX: next.quake.x, centerZ: next.quake.z, radius: next.quake.radius, magnitude: next.quake.magnitude } });
        selfId = self.id;
        ready = true;
      } else {
        ready = false;
      }
      setDriving(next.phase === 'playing' && !!self && !self.fallen && client.connection === 'connected');
    },
  };
}
