// The circuit itself: smooths the control points into a centreline,
// samples it densely, and answers "where on the track is this point?"
// Every lap, position and wrong-way check in the game goes through here.

import { TRACK_POINTS, TRACK_SAMPLE_STEP, TRACK_HALF_WIDTH, CORNER_LAT_ACCEL, CAR } from './config.js';
import { clamp } from './random.js';

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export class Track {
  constructor() {
    this.samples = this.buildSamples();
    this.length = this.samples.length;
    this.totalLength = this.length * TRACK_SAMPLE_STEP;
    // Curvature per sample, smoothed, so the AI knows where to brake.
    this.curvature = this.buildCurvature();
    this.checkpoints = [0.25, 0.5, 0.75].map((f) => Math.floor(f * this.length));
  }

  buildSamples() {
    const pts = TRACK_POINTS;
    const n = pts.length;
    const raw = [];
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];
      const p3 = pts[(i + 2) % n];
      const steps = 24;
      for (let s = 0; s < steps; s++) raw.push(catmullRom(p0, p1, p2, p3, s / steps));
    }
    // Resample to an even step so progress is measured in equal units.
    const samples = [];
    let acc = 0;
    let prev = raw[0];
    for (let i = 1; i <= raw.length; i++) {
      const cur = raw[i % raw.length];
      let dx = cur[0] - prev[0];
      let dy = cur[1] - prev[1];
      let d = Math.hypot(dx, dy);
      if (d < 1e-9) {
        prev = cur;
        continue;
      }
      acc += d;
      while (acc >= TRACK_SAMPLE_STEP) {
        // Distance from prev to the next emit point: one step past the
        // last emitted point, measured along this segment.
        const need = TRACK_SAMPLE_STEP - (acc - d);
        const f = need / d;
        const x = prev[0] + dx * f;
        const y = prev[1] + dy * f;
        samples.push([x, y]);
        // Advance to the emitted point; the segment to cur shrinks.
        dx = cur[0] - x;
        dy = cur[1] - y;
        d = Math.hypot(dx, dy);
        prev = [x, y];
        acc -= TRACK_SAMPLE_STEP;
      }
      prev = cur;
    }
    // Heading per sample, from its neighbours (read the raw arrays first,
    // then build the objects — never convert in place while reading).
    const m = samples.length;
    const out = new Array(m);
    for (let i = 0; i < m; i++) {
      const a = samples[(i - 1 + m) % m];
      const b = samples[(i + 1) % m];
      out[i] = { x: samples[i][0], y: samples[i][1], heading: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    }
    return out;
  }

  buildCurvature() {
    const m = this.length;
    // True curvature κ = dθ/ds: the heading change over ±6 samples divided
    // by the arc between them (12 steps). A straight reads ~0.001, the
    // hairpin ~0.009; targetSpeed turns that into a corner speed.
    const arc = 12 * TRACK_SAMPLE_STEP;
    const raw = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      const h0 = this.samples[(i - 6 + m) % m].heading;
      const h1 = this.samples[(i + 6) % m].heading;
      let d = h1 - h0;
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      raw[i] = Math.abs(d) / arc;
    }
    // Smooth over a window so a single kink never slams the brakes.
    const out = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      let s = 0;
      for (let k = -10; k <= 10; k++) s += raw[(i + k + m) % m];
      out[i] = s / 21;
    }
    return out;
  }

  // Nearest centreline sample to (x, y), searching near a hint index first.
  nearest(x, y, hint = 0) {
    const m = this.length;
    let best = hint % m;
    let bestD = Infinity;
    // Local search around the hint: the car cannot teleport far in one frame.
    for (let k = -40; k <= 40; k++) {
      const i = (hint + k + m * 2) % m;
      const s = this.samples[i];
      const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
      if (d < bestD) { bestD = d; best = i; }
    }
    // If the local window found nothing close, fall back to a full scan.
    if (bestD > 120 * 120) {
      for (let i = 0; i < m; i++) {
        const s = this.samples[i];
        const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    const s = this.samples[best];
    const nx = x - s.x;
    const ny = y - s.y;
    const side = -Math.sin(s.heading) * nx + Math.cos(s.heading) * ny;
    return { index: best, dist: Math.sqrt(bestD), lateral: side, onTrack: Math.abs(side) < TRACK_HALF_WIDTH };
  }

  pointAt(index) {
    return this.samples[((index % this.length) + this.length) % this.length];
  }

  // Target speed for a racing line at this sample: slow for tight bends.
  // v = sqrt(a_lat / κ): a straight takes full speed, the hairpin makes
  // the driver brake early — the cornering the race is about.
  targetSpeed(index, skill) {
    const kappa = this.curvature[((index % this.length) + this.length) % this.length];
    const v = Math.sqrt(CORNER_LAT_ACCEL / Math.max(kappa, 0.0004));
    return Math.min(CAR.topSpeed, Math.max(16, v)) * skill;
  }

  startPose(slot) {
    // Grid slots behind the line: two rows, staggered, facing the straight.
    // Each slot sits a little further back, so no two cars share a progress —
    // and far enough apart (48) that the field is never touching at the gun.
    const back = 46 + slot * 48;
    const across = slot % 2 === 0 ? -30 : 30;
    const i = (this.length - Math.round(back / TRACK_SAMPLE_STEP)) % this.length;
    const s = this.samples[i];
    const nx = -Math.sin(s.heading);
    const ny = Math.cos(s.heading);
    return { x: s.x + nx * across, y: s.y + ny * across, heading: s.heading, index: i };
  }

  // World bounds for the camera and the minimap.
  bounds() {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const s of this.samples) {
      minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
      minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
    }
    return { minX: minX - 260, minY: minY - 260, maxX: maxX + 260, maxY: maxY + 260 };
  }
}

export function progressOf(track, lap, sampleIndex) {
  return lap * track.length + sampleIndex;
}

// Signed forward step between two sample indices on the loop.
export function indexStep(from, to, length) {
  let d = to - from;
  if (d > length / 2) d -= length;
  if (d < -length / 2) d += length;
  return d;
}

export { clamp };
