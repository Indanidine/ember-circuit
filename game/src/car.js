// Cars: one physics model for the player and the AI, one racing-line
// driver for the AI. Steering, grip, drift and wall scrapes live here;
// lap counting and the race itself live in main.js.

import { CAR, KMH_PER_UNIT, TRACK_HALF_WIDTH, TRACK_SHOULDER } from './config.js';
import { clamp, angleLerp, angleDiff } from './random.js';

export class Car {
  constructor(driver, track) {
    this.driver = driver;
    this.track = track;
    this.x = 0; this.y = 0; this.heading = 0;
    this.speed = 0;          // forward speed, units/s
    this.slip = 0;           // sideways drift velocity
    this.steer = 0;          // smoothed steering input -1..1
    this.lap = 0;
    this.sampleIndex = 0;
    this.distance = 0;   // monotonic distance along the loop, in samples
    this.progress = 0;   // distance, the number positions are ranked by
    this.checkpoint = 0;     // next checkpoint index to clear (0..3)
    this.finished = false;
    this.finishTime = null;
    this.bestLap = null;
    this.lapStart = 0;
    this.offTrack = false;
    this.scraping = false;
    this.wrongWay = false;
    this.wrongWayTimer = 0;
    this.aiTarget = 0;       // AI lookahead sample
    this.skid = 0;           // 0..1, how hard the tyres are sliding
  }

  placeOnGrid(slot) {
    const pose = this.track.startPose(slot);
    this.x = pose.x; this.y = pose.y; this.heading = pose.heading;
    this.sampleIndex = pose.index;
    this.distance = pose.index;
    this.progress = pose.index;
    this.speed = 0; this.slip = 0;
    this.lap = 0; this.checkpoint = 0;
    this.finished = false; this.finishTime = null; this.bestLap = null;
    this.lapStart = 0; this.offTrack = false; this.scraping = false;
    this.wrongWay = false; this.wrongWayTimer = 0;
  }

  get kmh() {
    return Math.max(0, Math.round(Math.abs(this.speed) * KMH_PER_UNIT));
  }

  // One physics step. input: {throttle 0..1, brake 0..1, steer -1..1}.
  step(dt, input) {
    const track = this.track;
    const prevIndex = this.sampleIndex;
    const near = track.nearest(this.x, this.y, this.sampleIndex);
    this.sampleIndex = near.index;
    this.offTrack = !near.onTrack;
    const onGrass = Math.abs(near.lateral) > TRACK_HALF_WIDTH + TRACK_SHOULDER;

    // Steering: full lock at low speed, less as speed rises.
    const speedFactor = clamp(1.15 - Math.abs(this.speed) / 95, 0.42, 1);
    const targetSteer = clamp(input.steer, -1, 1);
    this.steer += (targetSteer - this.steer) * Math.min(1, dt * 9);

    const grip = CAR.grip * (this.offTrack ? CAR.offTrackGrip : 1);
    const turn = this.steer * CAR.turnRate * speedFactor * clamp(Math.abs(this.speed) / 14, 0, 1);
    this.heading += turn * dt * (this.speed >= 0 ? 1 : -1);

    // Drift: hard steering at speed bleeds lateral velocity out the back.
    const driftDemand = Math.abs(this.steer) * Math.abs(this.speed);
    const wantSkid = clamp((driftDemand - 34) / 26, 0, 1);
    this.skid += (wantSkid - this.skid) * Math.min(1, dt * 6);
    this.slip = angleLerp(this.slip, this.steer * this.speed * 0.22 * this.skid, Math.min(1, dt * 5));

    // Longitudinal forces.
    let accel = input.throttle * CAR.accel;
    if (input.brake > 0) accel -= input.brake * CAR.brake;
    accel -= CAR.drag * this.speed * Math.abs(this.speed) * 0.055;
    if (onGrass) accel -= CAR.offTrackDrag * this.speed * 0.9;
    accel -= this.skid * Math.abs(this.speed) * 0.55;
    this.speed += accel * dt;
    if (this.speed > CAR.topSpeed) this.speed = CAR.topSpeed;
    if (this.speed < -14) this.speed = -14;
    if (Math.abs(this.speed) < 0.4 && input.throttle === 0 && input.brake === 0) this.speed = 0;

    // Integrate: forward plus the drift slide.
    const fx = Math.cos(this.heading);
    const fy = Math.sin(this.heading);
    const px = -fy;
    const py = fx;
    this.x += (fx * this.speed + px * this.slip) * dt;
    this.y += (fy * this.speed + py * this.slip) * dt;

    // Walls: the runoff ends in a barrier. Scrape along it, keep some speed.
    const after = track.nearest(this.x, this.y, this.sampleIndex);
    const limit = TRACK_HALF_WIDTH + TRACK_SHOULDER + 14;
    this.scraping = false;
    if (Math.abs(after.lateral) > limit) {
      const s = after.index;
      const pt = track.pointAt(s);
      const nx = -Math.sin(pt.heading);
      const ny = Math.cos(pt.heading);
      const over = Math.abs(after.lateral) - limit;
      const sign = after.lateral > 0 ? 1 : -1;
      this.x -= nx * sign * over;
      this.y -= ny * sign * over;
      this.speed *= (1 - CAR.wallBounce * 0.35);
      this.slip *= 0.4;
      this.scraping = Math.abs(this.speed) > 8;
    }

    // Progress + wrong way: sample index must keep increasing.
    this.updateProgress(near.index, prevIndex);
  }

  updateProgress(index, prevIndex) {
    const track = this.track;
    // Forward motion along the loop; a jump backwards flags wrong way.
    let d = index - prevIndex;
    if (d > track.length / 2) d -= track.length;
    if (d < -track.length / 2) d += track.length;
    if (d < -2 && Math.abs(this.speed) > 6) {
      this.wrongWayTimer += 1;
    } else if (d > 0) {
      this.wrongWayTimer = 0;
    }
    this.wrongWay = this.wrongWayTimer > 24;
    this.sampleIndex = index;
    // Monotonic distance: crossing the line must not drop the car back to
    // zero, or the positions would flip every time the leader crosses it.
    this.distance += d;
    this.progress = this.distance;
  }

  // Called by the race when the car crosses the start line legally.
  completeLap(now) {
    const lapTime = now - this.lapStart;
    if (this.bestLap === null || lapTime < this.bestLap) this.bestLap = lapTime;
    this.lap += 1;
    this.lapStart = now;
    this.checkpoint = 0;
  }
}

// --- AI -----------------------------------------------------------------

// Steer the car toward a point ahead on the racing line, braking for bends.
export function driveAI(car, dt, rng, raceTime) {
  const track = car.track;
  const lookAhead = 26 + Math.abs(car.speed) * 0.9;
  const aheadIndex = car.sampleIndex + Math.round(lookAhead / 8);
  const target = track.pointAt(aheadIndex);
  const cornerSpeed = track.targetSpeed(aheadIndex + 14, car.driver.skill);

  // Racing line: cut toward the inside of the bend ahead.
  const bendAhead = track.curvature[((aheadIndex + 10) % track.length + track.length) % track.length];
  const inside = bendAhead > 0.002 ? sideOfBend(track, aheadIndex) : 0;
  const lineOffset = inside * Math.min(30, bendAhead * 4000);
  const tx = target.x - Math.sin(target.heading) * lineOffset;
  const ty = target.y + Math.cos(target.heading) * lineOffset;

  const dx = tx - car.x;
  const dy = ty - car.y;
  const wantHeading = Math.atan2(dy, dx);
  const diff = angleDiff(car.heading, wantHeading);
  const steer = clamp(diff * 2.1, -1, 1);

  // Brake early for the corner, ease off when the nose is already in.
  const wantSpeed = Math.min(cornerSpeed, track.targetSpeed(car.sampleIndex + 40, car.driver.skill));
  let throttle = 1;
  let brake = 0;
  if (car.speed > wantSpeed) {
    throttle = 0;
    brake = clamp((car.speed - wantSpeed) / 14, 0.25, 1);
  }
  // A wobble of personality so the three rivals never drive identically.
  const wobble = Math.sin(raceTime * 0.7 + car.driver.aggression * 9) * 0.05;
  return { throttle, brake, steer: clamp(steer + wobble, -1, 1) };
}

function sideOfBend(track, index) {
  const m = track.length;
  const h0 = track.samples[((index - 8 + m) % m)].heading;
  const h1 = track.samples[((index + 8) % m)].heading;
  let d = h1 - h0;
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d > 0 ? 1 : -1;
}

// Simple circle push-apart so cars cannot drive through each other.
// The push is positional; the rear car just matches the front car's speed
// instead of both losing speed, so a bumper-to-bumper train never locks
// the whole field to a crawl.
export function resolveCarCollisions(cars) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = 30;
      if (d > 0.01 && d < min) {
        const push = (min - d) / 2;
        const nx = dx / d;
        const ny = dy / d;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        // The car behind cannot push through the car ahead.
        const front = a.progress >= b.progress ? a : b;
        const rear = front === a ? b : a;
        if (rear.speed > front.speed) rear.speed = front.speed;
      }
    }
  }
}
