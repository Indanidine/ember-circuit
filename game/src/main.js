// Ember Circuit — the race itself. States: title → countdown → racing →
// finished, plus paused. Owns the clock, the lap rule (all three
// checkpoints before the line counts), the camera and the particles.

import { VIEW_W, VIEW_H, RACE_LAPS, FIELD_SIZE, DRIVERS, TRACK_HALF_WIDTH, CAR } from './config.js';
import { Track } from './track.js';
import { Car, driveAI, resolveCarCollisions } from './car.js';
import { Input } from './input.js';
import { Renderer, formatTime } from './render.js';
import { Sound } from './audio.js';
import { applyShot } from './shots.js';
import { mulberry32, clamp } from './random.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');

export class Game {
  constructor() {
    this.track = new Track();
    this.cars = DRIVERS.slice(0, FIELD_SIZE).map((d, i) => {
      const car = new Car(d, this.track);
      car.slot = i;
      return car;
    });
    this.renderer = new Renderer(canvas);
    this.input = new Input(canvas);
    this.sound = new Sound();
    this.particles = [];
    this.skids = [];
    this.camera = { x: 0, y: 0, zoom: 0.8 };
    this.state = 'title';
    this.raceTime = 0;
    this.now = 0;
    this.countdownLit = 0;
    this.countdownGo = false;
    this.countdownT = 0;
    this.message = null;
    this.messageUntil = 0;
    this.touchMode = false;
    this.startButton = null;
    this.restartButton = null;
    this.rng = mulberry32(20261202);
    this.shotMode = null;
    this.input.onAction = (a) => this.handleAction(a);
    this.resetRace();
    this.state = 'title';
  }

  resetRace() {
    // Grid order: rivals ahead, the player at the back — a race to win.
    const order = [1, 2, 3, 0];
    order.forEach((carIndex, slot) => {
      this.cars[carIndex].placeOnGrid(slot);
      this.cars[carIndex].prevSample = this.cars[carIndex].sampleIndex;
    });
    this.finalLapSaid = false;
    this.raceTime = 0;
    this.countdownLit = 0;
    this.countdownGo = false;
    this.countdownT = 0;
    this.message = null;
    this.messageUntil = 0;
    this.particles = [];
    this.skids = [];
    const me = this.cars[0];
    this.camera.x = me.x + 200;
    this.camera.y = me.y;
    this.camera.zoom = 0.8;
  }

  positionOf(car) {
    const order = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    return order.indexOf(car) + 1;
  }

  handleAction(action) {
    this.sound.ensure();
    if (action === 'start' && this.state === 'title') this.beginCountdown();
    if (action === 'restart' && (this.state === 'finished' || this.state === 'racing' || this.state === 'paused')) {
      this.resetRace();
      this.beginCountdown();
    }
    if (action === 'pause') {
      if (this.state === 'racing') this.state = 'paused';
      else if (this.state === 'paused') this.state = 'racing';
    }
    if (action === 'mute') {
      this.sound.setMuted(!this.sound.muted);
      this.say(this.sound.muted ? 'SOUND OFF' : 'SOUND ON');
    }
    if (action === 'start' && this.state === 'finished') {
      this.resetRace();
      this.beginCountdown();
    }
  }

  beginCountdown() {
    this.state = 'countdown';
    this.countdownT = 0;
    this.countdownLit = 0;
    this.countdownGo = false;
    this.raceTime = 0;
    for (const car of this.cars) {
      car.lapStart = 0;
      car.speed = 0;
    }
    this.sound.beep(880, 0.12);
  }

  say(text, seconds = 2.5) {
    this.message = text;
    this.messageUntil = this.now + seconds;
  }

  // --- per-frame ----------------------------------------------------------
  frame(dt) {
    this.now += dt;
    if (this.message && this.now > this.messageUntil && this.messageUntil !== Infinity) this.message = null;

    const click = this.input.takeClick();
    if (click) {
      this.sound.ensure();
      if (this.state === 'title' && this.startButton && inside(click, this.startButton)) this.beginCountdown();
      else if (this.state === 'title') this.beginCountdown();
      else if (this.state === 'finished' && this.restartButton && inside(click, this.restartButton)) {
        this.resetRace();
        this.beginCountdown();
      } else if (this.state === 'finished') {
        this.resetRace();
        this.beginCountdown();
      }
    }
    if (this.input.touch.active) this.touchMode = true;

    if (this.state === 'countdown') this.updateCountdown(dt);
    if (this.state === 'racing') this.updateRace(dt);

    this.updateCamera(dt);
    this.updateParticles(dt);
    this.renderer.render(this);
    this.announce();
  }

  updateCountdown(dt) {
    this.countdownT += dt;
    const lit = Math.min(3, Math.floor(this.countdownT / 0.7) + 1);
    if (lit !== this.countdownLit) {
      this.countdownLit = lit;
      if (lit <= 3) this.sound.beep(880, 0.12);
    }
    if (this.countdownT >= 2.1 && !this.countdownGo) {
      this.countdownGo = true;
      this.state = 'racing';
      this.raceTime = 0;
      for (const car of this.cars) car.lapStart = 0;
      this.sound.beep(1320, 0.3);
      this.say('GO!', 1);
    }
  }

  updateRace(dt) {
    this.raceTime += dt;
    const drive = this.input.drive();
    const me = this.cars[0];

    // The player drives; the rivals drive themselves.
    me.step(dt, drive);
    for (let i = 1; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (car.finished) {
        car.step(dt, { throttle: 0.25, brake: 0, steer: 0 });
        continue;
      }
      car.step(dt, driveAI(car, dt, this.rng, this.raceTime));
    }
    resolveCarCollisions(this.cars);

    // Lap rule: cross the line only after clearing all three checkpoints.
    for (const car of this.cars) this.checkLap(car);

    // Skid marks, dust and sparks, from what the cars are doing.
    for (const car of this.cars) this.spawnEffects(car, dt);

    // Engine note follows the player's speed.
    this.sound.setEngine(Math.abs(me.speed) / CAR.topSpeed, drive.throttle);

    // Banners: final lap, and the win.
    if (me.lap === RACE_LAPS - 1 && !me.finished && !this.finalLapSaid) {
      this.finalLapSaid = true;
      this.say('FINAL LAP', 2.5);
    }
    if (me.finished && this.state === 'racing') {
      this.state = 'finished';
      this.sound.fanfare();
    }
    if (this.state === 'racing' && this.cars.every((c) => c.finished)) {
      this.state = 'finished';
    }
  }

  checkLap(car) {
    if (car.finished) return;
    const track = this.track;
    const L = track.length;
    const prev = car.prevSample ?? car.sampleIndex;
    const cur = car.sampleIndex;
    const forward = (a, b) => ((b - a) % L + L) % L;
    const step = forward(prev, cur);
    // Checkpoint: did the car pass the next checkpoint moving forward?
    if (car.checkpoint < 3 && step > 0) {
      const cp = track.checkpoints[car.checkpoint];
      if (forward(prev, cp) <= step) car.checkpoint += 1;
    }
    // Start line: index wrapped from near the end to near the start.
    if (prev > L - 60 && cur < 60 && car.checkpoint >= 3 && this.raceTime > 1) {
      car.completeLap(this.raceTime);
      if (car === this.cars[0]) {
        if (car.lap >= RACE_LAPS) {
          car.finished = true;
          car.finishTime = this.raceTime;
        } else {
          this.say(car.lap === RACE_LAPS - 1 ? 'FINAL LAP' : `LAP ${car.lap + 1}`, 2);
        }
      } else if (car.lap >= RACE_LAPS) {
        car.finished = true;
        car.finishTime = this.raceTime;
      }
    }
    car.prevSample = cur;
  }

  spawnEffects(car, dt) {
    void dt;
    if (car.skid > 0.45 && Math.abs(car.speed) > 20) {
      const back = car.heading + Math.PI;
      const bx = car.x + Math.cos(back) * 16;
      const by = car.y + Math.sin(back) * 16;
      this.skids.push({
        x1: bx + (this.rng() - 0.5) * 4,
        y1: by + (this.rng() - 0.5) * 4,
        x2: bx - Math.cos(car.heading) * 6,
        y2: by - Math.sin(car.heading) * 6,
        alpha: 0.55,
      });
      if (this.skids.length > 420) this.skids.splice(0, this.skids.length - 420);
      if (this.rng() < 0.5) {
        this.particles.push({ x: bx, y: by, size: 5 + this.rng() * 5, color: '#e8e8e8', life: 0.5, maxLife: 0.5, vx: (this.rng() - 0.5) * 20, vy: (this.rng() - 0.5) * 20 });
      }
    }
    if (car.offTrack && Math.abs(car.speed) > 14 && this.rng() < 0.6) {
      this.particles.push({ x: car.x + (this.rng() - 0.5) * 24, y: car.y + (this.rng() - 0.5) * 24, size: 4 + this.rng() * 6, color: '#c9b18a', life: 0.7, maxLife: 0.7, vx: (this.rng() - 0.5) * 30, vy: (this.rng() - 0.5) * 30 });
    }
    if (car.scraping && this.rng() < 0.7) {
      this.particles.push({ x: car.x + (this.rng() - 0.5) * 30, y: car.y + (this.rng() - 0.5) * 30, size: 2 + this.rng() * 2, color: '#ffd23f', life: 0.35, maxLife: 0.35, vx: (this.rng() - 0.5) * 60, vy: (this.rng() - 0.5) * 60 });
    }
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      p.life -= dt;
      p.x += (p.vx || 0) * dt;
      p.y += (p.vy || 0) * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const s of this.skids) s.alpha *= 1 - dt * 0.02;
  }

  updateCamera(dt) {
    const me = this.cars[0];
    const look = 0.35;
    const tx = me.x + Math.cos(me.heading) * Math.abs(me.speed) * look;
    const ty = me.y + Math.sin(me.heading) * Math.abs(me.speed) * look;
    const k = Math.min(1, dt * 3.2);
    this.camera.x += (tx - this.camera.x) * k;
    this.camera.y += (ty - this.camera.y) * k;
    // Zoom out slightly with speed so fast straights still read.
    const targetZoom = 0.8 - Math.min(0.14, Math.abs(me.speed) * 0.002);
    this.camera.zoom += (targetZoom - this.camera.zoom) * Math.min(1, dt * 2);
  }

  announce() {
    if (this.state === 'title') statusEl.textContent = 'Ember Circuit. Press Enter or click to race. 3 laps, 4 cars.';
    else if (this.state === 'countdown') statusEl.textContent = 'Get ready. Lights out in a moment.';
    else if (this.state === 'racing') {
      const me = this.cars[0];
      statusEl.textContent = `Lap ${Math.min(me.lap + 1, RACE_LAPS)} of ${RACE_LAPS}, position ${this.positionOf(me)} of ${this.cars.length}, ${me.kmh} km/h, ${formatTime(this.raceTime)}.`;
    } else if (this.state === 'finished') {
      const me = this.cars[0];
      statusEl.textContent = `Finished ${this.positionOf(me)} of ${this.cars.length} in ${formatTime(me.finishTime ?? this.raceTime)}. Press R to race again.`;
    } else if (this.state === 'paused') statusEl.textContent = 'Paused. Press P to keep racing.';
  }
}

function inside(click, rect) {
  return click.x >= rect.x && click.x <= rect.x + rect.w && click.y >= rect.y && click.y <= rect.y + rect.h;
}

// --- boot -----------------------------------------------------------------

function fitCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = VIEW_W * dpr;
  canvas.height = VIEW_H * dpr;
  const scale = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H);
  canvas.style.width = `${Math.floor(VIEW_W * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW_H * scale)}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function boot() {
  fitCanvas();
  const game = new Game();
  window.__game = game;
  const params = new URLSearchParams(location.search);
  const shot = params.get('shot');
  const seed = Number(params.get('seed') || '1');

  if (shot) {
    // Screenshot mode: stage the moment, render once, hold the frame.
    game.shotMode = shot;
    applyShot(game, shot, seed);
    game.updateCamera(10);
    game.renderer.render(game);
    return;
  }

  let last = performance.now();
  function tick(now) {
    const dt = clamp((now - last) / 1000, 0.001, 0.05);
    last = now;
    game.frame(dt);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
