// Staged screenshot states: put the race at a chosen moment, frozen,
// so a screenshot is a real render of the game's own code at its best.
// The game never moves while a shot is staged; the loop renders one frame.

import { mulberry32 } from './random.js';

function placeAt(game, car, lap, frac, lateral, speed) {
  const track = game.track;
  const index = Math.floor(frac * track.length) % track.length;
  const s = track.pointAt(index);
  const nx = -Math.sin(s.heading);
  const ny = Math.cos(s.heading);
  car.x = s.x + nx * lateral;
  car.y = s.y + ny * lateral;
  car.heading = s.heading;
  car.sampleIndex = index;
  car.lap = lap;
  car.distance = lap * track.length + index;
  car.progress = car.distance;
  car.speed = speed;
  car.slip = 0;
  car.skid = 0;
  car.finished = false;
  car.finishTime = null;
  car.checkpoint = 3;
}

export function applyShot(game, name, seed) {
  const rng = mulberry32(seed || 1);
  const cars = game.cars;
  const track = game.track;

  if (name === 'start') {
    game.resetRace();
    game.state = 'countdown';
    game.countdownLit = 2;
    game.countdownGo = false;
    game.raceTime = 0;
    return;
  }

  if (name === 'play') {
    game.resetRace();
    game.state = 'racing';
    game.raceTime = 58.412;
    // Lap 2, mid-pack fight through the fast eastern sweepers.
    placeAt(game, cars[1], 1, 0.44, -18, 54);
    placeAt(game, cars[0], 1, 0.435, 16, 52);
    placeAt(game, cars[2], 1, 0.428, -30, 50);
    placeAt(game, cars[3], 1, 0.415, 24, 49);
    cars[0].bestLap = 61.204;
    cars[0].lapStart = 58.412 - 24.5;
    cars[0].skid = 0.55;
    cars[0].slip = 6;
    game.message = null;
    // A few skid marks and dust behind the field.
    for (let i = 0; i < 8; i++) {
      const s = track.pointAt(cars[0].sampleIndex - 12 - i * 2);
      game.skids.push({ x1: s.x - 8, y1: s.y - 8, x2: s.x - 4, y2: s.y - 4, alpha: 0.5 });
    }
    game.particles.push({ x: cars[0].x - 30, y: cars[0].y + 14, size: 7, color: '#c9b18a', life: 0.6, maxLife: 1 });
    game.particles.push({ x: cars[0].x - 40, y: cars[0].y - 10, size: 9, color: '#c9b18a', life: 0.4, maxLife: 1 });
    return;
  }

  if (name === 'duel') {
    game.resetRace();
    game.state = 'racing';
    game.raceTime = 172.085;
    // Final lap, side by side down the main straight, leader just ahead.
    placeAt(game, cars[1], 2, 0.965, -20, 63);
    placeAt(game, cars[0], 2, 0.962, 22, 64);
    placeAt(game, cars[2], 2, 0.94, -28, 58);
    placeAt(game, cars[3], 2, 0.925, 26, 57);
    cars[0].bestLap = 58.731;
    cars[0].lapStart = 172.085 - 31.2;
    game.message = 'FINAL LAP';
    game.messageUntil = Infinity;
    return;
  }

  if (name === 'end') {
    game.resetRace();
    game.state = 'finished';
    game.raceTime = 184.632;
    const results = [
      { car: cars[0], time: 184.632, best: 58.731 },
      { car: cars[1], time: 186.104, best: 59.402 },
      { car: cars[2], time: 189.877, best: 60.918 },
      { car: cars[3], time: 193.551, best: 61.730 },
    ];
    for (const r of results) {
      r.car.finished = true;
      r.car.finishTime = r.time;
      r.car.bestLap = r.best;
      r.car.lap = 3;
      r.car.progress = 3 * track.length + 10;
    }
    // Park the field past the line for the backdrop.
    cars.forEach((car, i) => placeAt(game, car, 3, 0.02 + i * 0.008, i % 2 === 0 ? -24 : 24, 0));
    const finishes = [
      { time: 184.632, best: 58.731, progress: 3 * track.length + 40 },
      { time: 186.104, best: 59.402, progress: 3 * track.length + 30 },
      { time: 189.877, best: 60.918, progress: 3 * track.length + 20 },
      { time: 193.551, best: 61.73, progress: 3 * track.length + 10 },
    ];
    cars.forEach((car, i) => {
      car.finished = true;
      car.finishTime = finishes[i].time;
      car.bestLap = finishes[i].best;
      car.distance = finishes[i].progress;
      car.progress = finishes[i].progress;
    });
    return;
  }

  void rng;
}
