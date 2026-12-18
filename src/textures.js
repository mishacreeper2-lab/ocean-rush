// Процедурні текстури: нормалі брижів, піна, етикетки Misha's Cola, тик, борт катера.
import * as THREE from 'three';

export const BRAND_RED = '#E8000F';
export const BRAND_DARK = '#B5000E';

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// Безшовна карта нормалей дрібних брижів (сума синусоїд з цілими частотами).
export function makeRippleNormalMap(renderer, size = 256) {
  const r = rng(7);
  const waves = [];
  for (let i = 0; i < 48; i++) {
    const ang = (r() - 0.5) * 2.4 + (r() < 0.2 ? Math.PI * 0.5 : 0);
    const f = 2 + Math.floor(Math.pow(r(), 1.7) * 26);
    const kx = Math.round(Math.cos(ang) * f), ky = Math.round(Math.sin(ang) * f);
    if (kx === 0 && ky === 0) continue;
    const kl = Math.hypot(kx, ky);
    waves.push([kx, ky, 1 / Math.pow(kl, 1.35), r() * Math.PI * 2]);
  }
  const data = new Uint8Array(size * size * 4);
  const TAU = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dx = 0, dy = 0;
      const u = x / size, v = y / size;
      for (const [kx, ky, a, ph] of waves) {
        const c = Math.cos(TAU * (kx * u + ky * v) + ph) * a * TAU;
        dx += c * kx; dy += c * ky;
      }
      const s = 0.012;
      let nx = -dx * s, ny = -dy * s, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * size + x) * 4;
      data[i] = (nx * 0.5 + 0.5) * 255;
      data[i + 1] = (ny * 0.5 + 0.5) * 255;
      data[i + 2] = (nz * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.needsUpdate = true;
  return tex;
}

// Безшовна мереживна піна (клітинний шум Ворлі).
export function makeFoamTexture(renderer, size = 256) {
  const r = rng(11);
  const cells = 10;
  const pts = [];
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) pts.push([(i + r()) / cells, (j + r()) / cells]);
  const pts2 = [];
  const c2 = 23;
  for (let j = 0; j < c2; j++) for (let i = 0; i < c2; i++) pts2.push([(i + r()) / c2, (j + r()) / c2]);
  const data = new Uint8Array(size * size * 4);
  function worley(u, v, P, n) {
    const ci = Math.floor(u * n), cj = Math.floor(v * n);
    let f1 = 9, f2 = 9;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      let ii = ci + di, jj = cj + dj, ox = 0, oy = 0;
      if (ii < 0) { ii += n; ox = -1; } else if (ii >= n) { ii -= n; ox = 1; }
      if (jj < 0) { jj += n; oy = -1; } else if (jj >= n) { jj -= n; oy = 1; }
      const p = P[jj * n + ii];
      const d = Math.hypot(p[0] + ox - u, p[1] + oy - v) * n;
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    return [f1, f2];
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size, v = (y + 0.5) / size;
    const [a1, a2] = worley(u, v, pts, cells);
    const [b1, b2] = worley(u, v, pts2, c2);
    const edgeA = 1 - Math.min(1, (a2 - a1) * 2.6);
    const edgeB = 1 - Math.min(1, (b2 - b1) * 2.2);
    let f = Math.pow(edgeA, 2.2) * 0.75 + Math.pow(edgeB, 2.5) * 0.45 + (1 - Math.min(1, b1)) * 0.25;
    f = Math.min(1, Math.max(0, f));
    const i = (y * size + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = f * 255; data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.needsUpdate = true;
  return tex;
}

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function toTex(c, renderer, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

function drawStar(ctx, x, y, r, color) {
  ctx.save(); ctx.fillStyle = color; ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.42 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill(); ctx.restore();
}

function drawLogo(ctx, cx, cy, size, color, sub = 'COLA') {
  ctx.save();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `${size}px "Great Vibes", "Brush Script MT", cursive`;
  ctx.fillText("Misha's", cx, cy);
  if (sub) {
    ctx.font = `600 ${size * 0.26}px Manrope, Arial, sans-serif`;
    ctx.letterSpacing = `${size * 0.09}px`;
    ctx.fillText(sub, cx + size * 0.04, cy + size * 0.42);
    ctx.fillRect(cx - size * 1.05, cy + size * 0.31, size * 0.55, size * 0.022);
    ctx.fillRect(cx + size * 0.52, cy + size * 0.31, size * 0.55, size * 0.022);
  }
  ctx.restore();
}

// Етикетка банки (розгортка циліндра): u — навколо, v — висота.
export function makeCanLabel(renderer, gold = false) {
  const [c, ctx] = canvas(1024, 512);
  const base = gold ? '#c9952b' : BRAND_RED;
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  if (gold) { g.addColorStop(0, '#f6d77a'); g.addColorStop(0.5, '#c58f22'); g.addColorStop(1, '#8a5d12'); }
  else { g.addColorStop(0, '#ff1a26'); g.addColorStop(0.55, base); g.addColorStop(1, '#a3000c'); }
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 512);
  ctx.fillStyle = gold ? '#fff6d8' : '#ffffff';
  ctx.fillRect(0, 34, 1024, 6); ctx.fillRect(0, 48, 1024, 2);
  ctx.fillRect(0, 472, 1024, 6); ctx.fillRect(0, 462, 1024, 2);
  for (const ox of [256, 768]) {
    drawStar(ctx, ox, 130, 18, ctx.fillStyle);
    drawLogo(ctx, ox, 285, 150, gold ? '#fff8e6' : '#ffffff', 'COLA');
    ctx.font = '700 30px Manrope, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(gold ? 'GOLDEN' : 'CLASSIC', ox, 420);
  }
  // крапельки конденсату
  const r = rng(3);
  for (let i = 0; i < 380; i++) {
    const x = r() * 1024, y = r() * 512, s = 1 + r() * r() * 7;
    ctx.fillStyle = `rgba(255,255,255,${0.10 + r() * 0.2})`;
    ctx.beginPath(); ctx.ellipse(x, y, s * 0.8, s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(60,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(x + s * 0.2, y + s * 0.3, s * 0.5, s * 0.6, 0, 0, Math.PI * 2); ctx.fill();
  }
  return toTex(c, renderer);
}

// Борт катера: розгортка по довжині (u) і висоті від кіля до планширя (v).
export function makeHullTexture(renderer) {
  const W = 2048, H = 512;
  const [c, ctx] = canvas(W, H);
  // v: 0 (низ, кіль) — 1 (верх, планшир). У канві y=0 — верх.
  const y = (v) => (1 - v) * H;
  ctx.fillStyle = '#f4f2ee'; ctx.fillRect(0, 0, W, H);
  // днище — глибокий червоний
  ctx.fillStyle = '#7e0009'; ctx.fillRect(0, y(0.40), W, H);
  // ватерлінія
  ctx.fillStyle = '#1a1a1a'; ctx.fillRect(0, y(0.43), W, y(0.40) - y(0.43));
  // гоночна смуга
  ctx.fillStyle = BRAND_RED; ctx.fillRect(0, y(0.62), W, y(0.52) - y(0.62));
  ctx.fillStyle = BRAND_DARK; ctx.fillRect(0, y(0.66), W, y(0.645) - y(0.66));
  // логотип (по центру, щоб читався з обох бортів)
  drawLogo(ctx, W * 0.5, y(0.71), 120, BRAND_RED, null);
  ctx.font = '800 34px Manrope, Arial, sans-serif';
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
  ctx.letterSpacing = '8px';
  ctx.fillText('OCEAN RUSH', W * 0.5, y(0.535));
  // привальний брус
  ctx.fillStyle = '#d9d6cf'; ctx.fillRect(0, 0, W, y(0.965));
  const t = toTex(c, renderer);
  return t;
}

// Тикова палуба
export function makeTeakTexture(renderer) {
  const [c, ctx] = canvas(512, 512);
  const r = rng(21);
  const planks = 10;
  for (let i = 0; i < planks; i++) {
    const x = (i * 512) / planks;
    const base = 120 + r() * 30;
    ctx.fillStyle = `rgb(${base + 40},${base * 0.62},${base * 0.36})`;
    ctx.fillRect(x, 0, 512 / planks, 512);
    for (let k = 0; k < 40; k++) {
      ctx.strokeStyle = `rgba(60,30,10,${0.05 + r() * 0.12})`;
      ctx.lineWidth = 0.5 + r() * 1.5;
      ctx.beginPath();
      const xx = x + r() * (512 / planks);
      ctx.moveTo(xx, 0);
      ctx.bezierCurveTo(xx + (r() - 0.5) * 8, 170, xx + (r() - 0.5) * 8, 340, xx + (r() - 0.5) * 6, 512);
      ctx.stroke();
    }
    ctx.fillStyle = '#1b130c';
    ctx.fillRect(x, 0, 3, 512);
  }
  const t = toTex(c, renderer);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Перегоновий буй
export function makeBuoyTexture(renderer) {
  const [c, ctx] = canvas(512, 512);
  ctx.fillStyle = BRAND_RED; ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 150, 512, 70);
  ctx.fillRect(0, 380, 512, 24);
  ctx.fillStyle = BRAND_RED;
  ctx.font = '78px "Great Vibes", cursive';
  ctx.textAlign = 'center';
  ctx.fillText("Misha's", 128, 205); ctx.fillText("Misha's", 384, 205);
  const t = toTex(c, renderer);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// Логотип для капоту двигуна
export function makeEngineTexture(renderer) {
  const [c, ctx] = canvas(512, 256);
  ctx.fillStyle = '#0d0d0f'; ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = BRAND_RED; ctx.fillRect(0, 170, 512, 16);
  ctx.font = '70px "Great Vibes", cursive'; ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.fillText("Misha's", 128, 130); ctx.fillText("Misha's", 384, 130);
  ctx.font = '700 22px Manrope, Arial, sans-serif';
  ctx.fillStyle = '#bbbbbb';
  ctx.fillText('450 HP', 128, 220); ctx.fillText('450 HP', 384, 220);
  return toTex(c, renderer);
}
