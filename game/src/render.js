// Rendering: everything the eye sees — the circuit, the cars, the
// particles and the HUD. It reads game state and draws it; it never
// moves a car or counts a lap.

import { VIEW_W, VIEW_H, TRACK_HALF_WIDTH, PALETTE, RACE_LAPS, CAR } from './config.js';
import { mulberry32 } from './random.js';

const TAU = Math.PI * 2;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = canvas.width / VIEW_W;
    this.decor = this.buildDecor();
  }

  // Deterministic scenery: trees, a pond and two grandstands, placed once
  // from a fixed seed so every run paints the same circuit.
  buildDecor() {
    const rng = mulberry32(20261202);
    const trees = [];
    for (let i = 0; i < 90; i++) {
      trees.push({ x: 30 + rng() * 1450, y: 60 + rng() * 800, r: 6 + rng() * 8 });
    }
    return { trees };
  }

  // --- frame ------------------------------------------------------------
  render(game) {
    const ctx = this.ctx;
    const cam = game.camera;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = PALETTE.grassA;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    ctx.save();
    ctx.translate(VIEW_W / 2, VIEW_H / 2);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);
    this.drawGrass(ctx, cam);
    this.drawDecor(ctx, game.track);
    this.drawTrack(ctx, game.track);
    this.drawSkids(ctx, game.skids);
    this.drawParticles(ctx, game.particles);
    for (const car of game.cars) this.drawCar(ctx, car);
    ctx.restore();

    this.drawHUD(ctx, game);
    if (game.state === 'title') this.drawTitle(ctx, game);
    if (game.state === 'countdown') this.drawCountdown(ctx, game);
    if (game.state === 'paused') this.drawPaused(ctx, game);
    if (game.state === 'finished') this.drawResults(ctx, game);
    if (game.message) this.drawBanner(ctx, game.message);
  }

  drawGrass(ctx, cam) {
    // Mowing stripes across the whole world, cheap and readable.
    const stripe = 130;
    const left = Math.floor((cam.x - VIEW_W / 2 / cam.zoom) / stripe) * stripe;
    const right = cam.x + VIEW_W / 2 / cam.zoom;
    const top = Math.floor((cam.y - VIEW_H / 2 / cam.zoom) / stripe) * stripe;
    const bottom = cam.y + VIEW_H / 2 / cam.zoom;
    ctx.fillStyle = PALETTE.grassB;
    for (let x = left; x < right; x += stripe * 2) {
      for (let y = top; y < bottom; y += stripe) {
        ctx.fillRect(x, y, stripe, stripe);
      }
    }
    ctx.fillStyle = PALETTE.grassA;
    for (let x = left + stripe; x < right; x += stripe * 2) {
      for (let y = top; y < bottom; y += stripe) {
        ctx.fillRect(x, y, stripe, stripe);
      }
    }
  }

  drawDecor(ctx, track) {
    // Pond inside the infield, east of the chicane.
    ctx.fillStyle = PALETTE.water;
    ctx.beginPath();
    ctx.ellipse(1025, 475, 95, 55, 0.4, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = PALETTE.sand;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.ellipse(1025, 475, 95, 55, 0.4, 0, TAU);
    ctx.stroke();

    // Grandstands along the main straight (south side).
    for (const [gx, gy, gw] of [[350, 850, 210], [750, 850, 210]]) {
      ctx.fillStyle = PALETTE.stand;
      ctx.fillRect(gx, gy, gw, 64);
      ctx.fillStyle = PALETTE.standRoof;
      ctx.fillRect(gx - 8, gy - 14, gw + 16, 18);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      for (let i = 0; i < 8; i++) ctx.fillRect(gx + 14 + i * 52, gy + 10, 34, 44);
    }

    // Trees, skipping any that would sit on the asphalt.
    for (const t of this.decor.trees) {
      const near = track.nearest(t.x, t.y, 0);
      if (near.dist < TRACK_HALF_WIDTH + 90) continue;
      ctx.fillStyle = PALETTE.treeDark;
      ctx.beginPath();
      ctx.arc(t.x + 3, t.y + 4, t.r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = PALETTE.tree;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, TAU);
      ctx.fill();
    }
  }

  drawTrack(ctx, track) {
    const pts = track.samples;
    const n = pts.length;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i <= n; i++) ctx.lineTo(pts[i % n].x, pts[i % n].y);
      ctx.closePath();
    };

    // Runoff shoulder, then asphalt.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = PALETTE.sand;
    ctx.lineWidth = (TRACK_HALF_WIDTH + 26) * 2;
    path(); ctx.stroke();
    ctx.strokeStyle = PALETTE.asphalt;
    ctx.lineWidth = TRACK_HALF_WIDTH * 2;
    path(); ctx.stroke();
    // Edge lines.
    ctx.strokeStyle = PALETTE.lineWhite;
    ctx.lineWidth = 3;
    ctx.setLineDash([]);
    this.strokeOffset(ctx, track, TRACK_HALF_WIDTH - 4, 1);
    this.strokeOffset(ctx, track, -(TRACK_HALF_WIDTH - 4), 1);
    // Centre dashes.
    ctx.strokeStyle = PALETTE.lineYellow;
    ctx.lineWidth = 4;
    ctx.setLineDash([26, 34]);
    path(); ctx.stroke();
    ctx.setLineDash([]);
    // Red/white curbs on the outside of the hairpin.
    this.drawCurb(ctx, track, 0.30, 0.42);
    // Start / finish: checkered band across the line at sample 0.
    this.drawStartLine(ctx, track);
  }

  strokeOffset(ctx, track, offset, side) {
    const pts = track.samples;
    const n = pts.length;
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const s = pts[i % n];
      const x = s.x - Math.sin(s.heading) * offset * side;
      const y = s.y + Math.cos(s.heading) * offset * side;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  drawCurb(ctx, track, fromF, toF) {
    const n = track.length;
    const from = Math.floor(fromF * n);
    const to = Math.floor(toF * n);
    for (let i = from; i < to; i += 2) {
      const s = track.samples[i % n];
      const s2 = track.samples[(i + 2) % n];
      const off = TRACK_HALF_WIDTH + 8;
      ctx.strokeStyle = (Math.floor(i / 2) % 2 === 0) ? PALETTE.curbRed : PALETTE.curbWhite;
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.moveTo(s.x - Math.sin(s.heading) * off, s.y + Math.cos(s.heading) * off);
      ctx.lineTo(s2.x - Math.sin(s2.heading) * off, s2.y + Math.cos(s2.heading) * off);
      ctx.stroke();
    }
  }

  drawStartLine(ctx, track) {
    const s = track.samples[0];
    const nx = -Math.sin(s.heading);
    const ny = Math.cos(s.heading);
    const fx = Math.cos(s.heading);
    const fy = Math.sin(s.heading);
    const rows = 2;
    const cols = 10;
    const cell = (TRACK_HALF_WIDTH * 2) / cols;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const white = (r + c) % 2 === 0;
        ctx.fillStyle = white ? '#f2f2f2' : '#151515';
        const cx = s.x + nx * (-TRACK_HALF_WIDTH + c * cell) + fx * (r * 11 - 11);
        const cy = s.y + ny * (-TRACK_HALF_WIDTH + c * cell) + fy * (r * 11 - 11);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(s.heading);
        ctx.fillRect(0, -cell / 2, 11, cell);
        ctx.restore();
      }
    }
  }

  drawSkids(ctx, skids) {
    ctx.lineCap = 'round';
    for (const mark of skids) {
      ctx.strokeStyle = `rgba(20, 20, 22, ${mark.alpha})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(mark.x1, mark.y1);
      ctx.lineTo(mark.x2, mark.y2);
      ctx.stroke();
    }
  }

  drawParticles(ctx, particles) {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawCar(ctx, car) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.heading);
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(2, 4, 20, 12, 0, 0, TAU);
    ctx.fill();
    // Body: a wedge nose, a cabin, a rear wing — one silhouette per driver.
    ctx.fillStyle = car.driver.dark;
    ctx.fillRect(-17, -9, 34, 18);
    ctx.fillStyle = car.driver.color;
    ctx.beginPath();
    ctx.moveTo(18, -8);
    ctx.lineTo(10, -9);
    ctx.lineTo(-14, -9);
    ctx.lineTo(-18, -6);
    ctx.lineTo(-18, 6);
    ctx.lineTo(-14, 9);
    ctx.lineTo(10, 9);
    ctx.lineTo(18, 8);
    ctx.closePath();
    ctx.fill();
    // Cabin + windshield.
    ctx.fillStyle = '#20262e';
    ctx.beginPath();
    ctx.moveTo(6, -6);
    ctx.lineTo(-4, -6);
    ctx.lineTo(-7, -4);
    ctx.lineTo(-7, 4);
    ctx.lineTo(-4, 6);
    ctx.lineTo(6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#9fd8ff';
    ctx.fillRect(2, -5, 4, 10);
    // Rear wing and nose stripe.
    ctx.fillStyle = car.driver.dark;
    ctx.fillRect(-19, -10, 4, 20);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(10, -2, 7, 4);
    // Headlights.
    ctx.fillStyle = '#fff6c9';
    ctx.fillRect(17, -7, 2, 3);
    ctx.fillRect(17, 4, 2, 3);
    // Driver number on the roof, readable from above.
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(car.slot + 1), -1, 0);
    ctx.restore();

    // Name tag above the car, so the field reads at a glance.
    ctx.save();
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    const w = ctx.measureText(car.driver.name).width + 12;
    ctx.fillRect(car.x - w / 2, car.y - 42, w, 18);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(car.driver.name, car.x, car.y - 33);
    ctx.restore();
  }

  // --- HUD --------------------------------------------------------------
  panel(ctx, x, y, w, h) {
    ctx.fillStyle = PALETTE.hudBg;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
  }

  drawHUD(ctx, game) {
    const me = game.cars[0];
    ctx.textBaseline = 'alphabetic';

    // LAP — top left, big.
    this.panel(ctx, 18, 16, 210, 86);
    ctx.fillStyle = PALETTE.hudDim;
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('LAP', 34, 42);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText(`${Math.min(me.lap + 1, RACE_LAPS)} / ${RACE_LAPS}`, 32, 86);

    // Position + race time — top right.
    const pos = game.positionOf(me);
    this.panel(ctx, VIEW_W - 228, 16, 210, 86);
    ctx.fillStyle = PALETTE.hudDim;
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('POSITION', VIEW_W - 34, 42);
    ctx.fillStyle = me.lap >= RACE_LAPS ? PALETTE.accent : PALETTE.hudText;
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText(`${pos}${ordinal(pos)} / ${game.cars.length}`, VIEW_W - 32, 86);

    // Race clock — top centre, on its own pill so it reads over the road.
    this.panel(ctx, VIEW_W / 2 - 120, 16, 240, 86);
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.hudDim;
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText('TIME', VIEW_W / 2, 42);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = 'bold 34px monospace';
    ctx.fillText(formatTime(game.raceTime), VIEW_W / 2, 78);

    // Speed — bottom right, the biggest number on screen.
    this.panel(ctx, VIEW_W - 258, VIEW_H - 118, 240, 100);
    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.accent;
    ctx.font = 'bold 62px sans-serif';
    ctx.fillText(String(me.kmh), VIEW_W - 96, VIEW_H - 44);
    ctx.fillStyle = PALETTE.hudDim;
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('km/h', VIEW_W - 34, VIEW_H - 44);
    // Speed bar.
    const frac = Math.abs(me.speed) / CAR.topSpeed;
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(VIEW_W - 240, VIEW_H - 30, 204, 8);
    ctx.fillStyle = me.skid > 0.4 ? '#ff7a3f' : PALETTE.accent;
    ctx.fillRect(VIEW_W - 240, VIEW_H - 30, 204 * frac, 8);

    // Best lap — just above the speed panel.
    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.hudDim;
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(`BEST LAP  ${me.bestLap ? formatTime(me.bestLap) : '--:--.---'}`, VIEW_W - 18, VIEW_H - 134);

    this.drawMinimap(ctx, game);

    if (me.wrongWay) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff5a4d';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('⚠ WRONG WAY', VIEW_W / 2, 150);
    }
    if (me.scraping) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffb03f';
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText('WALL SCRAPE', VIEW_W / 2, 186);
    }

    // Touch pedals hint.
    if (game.touchMode) {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText('◀ ▶ steer · left pedal brake · right pedal gas', VIEW_W / 2, VIEW_H - 8);
    }
  }

  drawMinimap(ctx, game) {
    const b = game.track.bounds();
    const w = 190;
    const h = 130;
    const x0 = 18;
    const y0 = VIEW_H - h - 18;
    this.panel(ctx, x0, y0, w, h);
    const sx = w / (b.maxX - b.minX);
    const sy = h / (b.maxY - b.minY);
    const s = Math.min(sx, sy) * 0.92;
    const ox = x0 + (w - (b.maxX - b.minX) * s) / 2 - b.minX * s;
    const oy = y0 + (h - (b.maxY - b.minY) * s) / 2 - b.minY * s;
    ctx.strokeStyle = '#8a97a8';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    game.track.samples.forEach((pt, i) => {
      const x = ox + pt.x * s;
      const y = oy + pt.y * s;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.stroke();
    for (const car of game.cars) {
      ctx.fillStyle = car.driver.color;
      ctx.beginPath();
      ctx.arc(ox + car.x * s, oy + car.y * s, car === game.cars[0] ? 6 : 4.5, 0, TAU);
      ctx.fill();
      if (car === game.cars[0]) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  drawBanner(ctx, text) {
    ctx.textAlign = 'center';
    ctx.font = 'bold 46px sans-serif';
    const w = ctx.measureText(text).width + 60;
    this.panel(ctx, VIEW_W / 2 - w / 2, 210, w, 72);
    ctx.fillStyle = PALETTE.accent;
    ctx.fillText(text, VIEW_W / 2, 260);
  }

  drawTitle(ctx, game) {
    ctx.fillStyle = 'rgba(8, 12, 18, 0.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.accent;
    ctx.font = 'bold 84px sans-serif';
    ctx.fillText('EMBER CIRCUIT', VIEW_W / 2, 250);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText('3 laps · 4 cars · one checkered line', VIEW_W / 2, 310);
    ctx.fillStyle = PALETTE.hudDim;
    ctx.font = '22px sans-serif';
    ctx.fillText('↑ accelerate · ↓ brake / reverse · ← → steer · R restart · P pause', VIEW_W / 2, 360);
    ctx.fillText('Brake early for the hairpin. The grass is slow. The wall is slower.', VIEW_W / 2, 396);
    const pulse = 0.65 + 0.35 * Math.sin(game.now * 4);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText('CLICK OR PRESS ENTER TO RACE', VIEW_W / 2, 480);
    ctx.globalAlpha = 1;
    game.startButton = { x: VIEW_W / 2 - 190, y: 440, w: 380, h: 64 };
  }

  drawCountdown(ctx, game) {
    // Start lights above the road, like a real gantry.
    const cx = VIEW_W / 2;
    const cy = 150;
    this.panel(ctx, cx - 150, cy - 46, 300, 92);
    const lit = game.countdownLit;
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < lit ? '#ff3b30' : 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.arc(cx - 90 + i * 90, cy, 30, 0, TAU);
      ctx.fill();
    }
    if (game.countdownGo) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#7ee081';
      ctx.font = 'bold 72px sans-serif';
      ctx.fillText('GO!', cx, 320);
    }
  }

  drawPaused(ctx) {
    ctx.fillStyle = 'rgba(8, 12, 18, 0.6)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 56px sans-serif';
    ctx.fillText('PAUSED', VIEW_W / 2, 380);
    ctx.fillStyle = PALETTE.hudDim;
    ctx.font = '22px sans-serif';
    ctx.fillText('Press P or Esc to keep racing', VIEW_W / 2, 430);
  }

  drawResults(ctx, game) {
    ctx.fillStyle = 'rgba(8, 12, 18, 0.62)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const me = game.cars[0];
    const pos = game.positionOf(me);
    const w = 620;
    const h = 430;
    const x = VIEW_W / 2 - w / 2;
    const y = 170;
    this.panel(ctx, x, y, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = pos === 1 ? PALETTE.accent : '#ffffff';
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText(pos === 1 ? '🏆 YOU WIN!' : `FINISHED ${pos}${ordinal(pos)}`, VIEW_W / 2, y + 90);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(`TOTAL TIME   ${formatTime(me.finishTime ?? game.raceTime)}`, VIEW_W / 2, y + 160);
    ctx.fillText(`BEST LAP   ${me.bestLap ? formatTime(me.bestLap) : '--:--.---'}`, VIEW_W / 2, y + 205);
    ctx.fillStyle = PALETTE.hudDim;
    ctx.font = '22px sans-serif';
    const order = [...game.cars].sort((a, b) => b.progress - a.progress);
    order.forEach((car, i) => {
      ctx.fillStyle = car.driver.color;
      ctx.fillText(`${i + 1}. ${car.driver.name}${car === me ? '  ★' : ''} — ${car.finished ? formatTime(car.finishTime) : 'racing'}`, VIEW_W / 2, y + 250 + i * 32);
    });
    const pulse = 0.65 + 0.35 * Math.sin(game.now * 4);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('Press R or click to race again', VIEW_W / 2, y + 392);
    ctx.globalAlpha = 1;
    game.restartButton = { x: VIEW_W / 2 - 190, y: y + 340, w: 380, h: 56 };
  }
}

export function ordinal(n) {
  if (n === 1) return 'st';
  if (n === 2) return 'nd';
  if (n === 3) return 'rd';
  return 'th';
}

export function formatTime(t) {
  if (t === null || t === undefined || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(3).padStart(6, '0')}`;
}
