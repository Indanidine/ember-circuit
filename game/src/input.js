// Input: keyboard (arrows / WASD), mouse clicks on the on-screen buttons,
// and touch (left/right halves steer, bottom pedal zones). One job: turn
// raw events into a clean {throttle, brake, steer} plus menu actions.

import { VIEW_W, VIEW_H } from './config.js';

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.mouse = { x: 0, y: 0, clicked: false };
    this.touch = { steer: 0, throttle: false, brake: false, active: false };
    this.onAction = null; // (action) => void: 'start' | 'restart' | 'pause' | 'mute'
    this.canvas = canvas;
    this.attach();
  }

  attach() {
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
      const k = e.key.toLowerCase();
      if (k === 'enter' || k === ' ') this.emit('start');
      if (k === 'r') this.emit('restart');
      if (k === 'p' || k === 'escape') this.emit('pause');
      if (k === 'm') this.emit('mute');
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    });
    window.addEventListener('blur', () => this.keys.clear());

    this.canvas.addEventListener('pointerdown', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = (e.clientX - rect.left) * (VIEW_W / rect.width);
      this.mouse.y = (e.clientY - rect.top) * (VIEW_H / rect.height);
      this.mouse.clicked = true;
      if (e.pointerType === 'touch') {
        this.touch.active = true;
        const w = this.canvas.width;
        const h = this.canvas.height;
        if (this.mouse.y > h * 0.72) {
          if (this.mouse.x < w * 0.5) this.touch.brake = true;
          else this.touch.throttle = true;
        } else if (this.mouse.x < w * 0.5) {
          this.touch.steer = -1;
        } else {
          this.touch.steer = 1;
        }
      }
    });
    window.addEventListener('pointerup', () => {
      this.touch = { steer: 0, throttle: false, brake: false, active: false };
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = (e.clientX - rect.left) * (VIEW_W / rect.width);
      this.mouse.y = (e.clientY - rect.top) * (VIEW_H / rect.height);
    });
  }

  emit(action) {
    if (this.onAction) this.onAction(action);
  }

  // Consume a click: returns its position once, then clears it.
  takeClick() {
    if (!this.mouse.clicked) return null;
    this.mouse.clicked = false;
    return { x: this.mouse.x, y: this.mouse.y };
  }

  drive() {
    const k = this.keys;
    const up = k.has('ArrowUp') || k.has('w') || this.touch.throttle;
    const down = k.has('ArrowDown') || k.has('s') || this.touch.brake;
    const left = k.has('ArrowLeft') || k.has('a');
    const right = k.has('ArrowRight') || k.has('d');
    let steer = 0;
    if (left) steer -= 1;
    if (right) steer += 1;
    if (this.touch.steer !== 0) steer = this.touch.steer;
    // Down is brake while moving forward, reverse only when nearly stopped.
    return { throttle: up ? 1 : 0, brake: down ? 1 : 0, steer };
  }
}
