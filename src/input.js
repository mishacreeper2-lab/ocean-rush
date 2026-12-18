// Керування: клавіатура, геймпад, сенсорний джойстик.
export class Input {
  constructor() {
    this.keys = new Set();
    this.touch = { steer: 0, throttle: 0, boost: false, active: false };
    this.pressed = new Set();
    addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  bindTouch(stick, knob, boostBtn, brakeBtn) {
    let id = null, cx = 0, cy = 0;
    const R = 56;
    const move = (x, y) => {
      let dx = x - cx, dy = y - cy;
      const l = Math.hypot(dx, dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.touch.steer = dx / R;
      this.touch.throttle = Math.max(-1, Math.min(1, -dy / R * 1.4 + 0.35));
    };
    stick.addEventListener('pointerdown', (e) => {
      id = e.pointerId; stick.setPointerCapture(id);
      const r = stick.getBoundingClientRect();
      cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      this.touch.active = true;
      move(e.clientX, e.clientY);
    });
    stick.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e.clientX, e.clientY); });
    const end = (e) => { if (e.pointerId !== id) return; id = null; knob.style.transform = ''; this.touch.steer = 0; this.touch.throttle = 0.35; };
    stick.addEventListener('pointerup', end);
    stick.addEventListener('pointercancel', end);
    const hold = (el, key) => {
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); this.touch[key] = true; el.classList.add('on'); this.touch.active = true; });
      const off = () => { this.touch[key] = false; el.classList.remove('on'); };
      el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off);
    };
    hold(boostBtn, 'boost');
    hold(brakeBtn, 'brake');
    this.touch.throttle = 0.35;
  }

  wasPressed(code) { const p = this.pressed.has(code); return p; }
  endFrame() { this.pressed.clear(); }

  read() {
    const k = this.keys;
    let throttle = 0, steer = 0, boost = false;
    if (k.has('KeyW') || k.has('ArrowUp')) throttle += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) throttle -= 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) steer -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) steer += 1;
    if (k.has('ShiftLeft') || k.has('ShiftRight') || k.has('Space')) boost = true;

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      const ax = p.axes[0] || 0;
      if (Math.abs(ax) > 0.12) steer += ax;
      const rt = p.buttons[7] ? p.buttons[7].value : 0;
      const lt = p.buttons[6] ? p.buttons[6].value : 0;
      throttle += rt - lt;
      if ((p.buttons[0] && p.buttons[0].pressed) || (p.buttons[5] && p.buttons[5].pressed)) boost = true;
    }

    if (this.touch.active) {
      steer += this.touch.steer;
      throttle += this.touch.brake ? -1 : this.touch.throttle;
      if (this.touch.boost) { boost = true; throttle = Math.max(throttle, 1); }
    }
    return { throttle: Math.max(-1, Math.min(1, throttle)), steer: Math.max(-1, Math.min(1, steer)), boost };
  }
}
