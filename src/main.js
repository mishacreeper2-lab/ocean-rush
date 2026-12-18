// Misha's Cola — Ocean Rush. Головний цикл, правила гри, камера, інтерфейс.
import * as THREE from 'three';
import { Environment, PRESETS, STAGE_ORDER } from './env.js';
import { createSkyDome } from './sky.js';
import { Waves, Ocean, Wake, MAX_PLIGHTS } from './ocean.js';
import { buildBoat, BoatPhysics } from './boat.js';
import { World } from './world.js';
import { Spray, Rain, Lightning } from './fx.js';
import { Post } from './post.js';
import { Audio } from './audio.js';
import { Input } from './input.js';
import { makeRippleNormalMap, makeFoamTexture } from './textures.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('mc-ocean-' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('mc-ocean-' + k, JSON.stringify(v)); } catch { /* немає сховища */ } },
};
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const fmt = (n) => Math.round(n).toLocaleString('uk-UA');

function boot(hotData = {}) {
  start(hotData).catch((e) => {
    console.error(e);
    $('loadText').textContent = 'Не вдалося запустити 3D: ' + (e && e.message ? e.message : e);
  });
}
if (window.claude?.hot?.ready) window.claude.hot.ready(boot); else boot(window.claude?.hot?.data ?? {});

async function start(hotData) {
  const settings = Object.assign({ quality: isTouch ? 'medium' : 'high', sound: true, music: true, tod: 'golden' }, store.get('settings', {}), hotData.settings || {});
  let best = Math.max(store.get('best', 0), hotData.best || 0);
  let bestGates = store.get('bestGates', 0);
  window.claude?.hot?.snapshot?.(() => ({ settings, best }));
  const saveSettings = () => store.set('settings', settings);

  const bar = $('loadBar'), ltxt = $('loadText');
  const progress = async (p, t) => { bar.style.width = p + '%'; if (t) ltxt.textContent = t; await nextFrame(); };
  if (isTouch) document.body.classList.add('touch');

  await progress(5, 'Завантажуємо шрифти…');
  try {
    await Promise.race([Promise.all([document.fonts.load('120px "Great Vibes"'), document.fonts.load('700 30px Manrope'), document.fonts.load('600 30px Manrope')]), new Promise((r) => setTimeout(r, 2500))]);
  } catch { /* без шрифтів теж працює */ }

  // ---------- рендерер ----------
  const canvas = $('c');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  } catch (e) {
    throw new Error('ваш браузер не підтримує WebGL2');
  }
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const QUAL = {
    high: { pr: Math.min(devicePixelRatio, 1.6), shadow: 2048, shadows: true, label: 'висока' },
    medium: { pr: Math.min(devicePixelRatio, 1.15), shadow: 1024, shadows: true, label: 'середня' },
    low: { pr: Math.min(devicePixelRatio, 0.85), shadow: 512, shadows: false, label: 'низька' },
  };
  let prScale = 1;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 20000);
  camera.position.set(14, 4, -10);

  await progress(15, 'Малюємо небо…');
  const env = new Environment(renderer, scene);
  env.set(settings.tod in PRESETS ? settings.tod : 'golden', 0);
  const sky = createSkyDome(15000);
  scene.add(sky);

  await progress(28, 'Розганяємо хвилі…');
  const waves = new Waves();
  waves.setSea(env.sea);
  const normalTex = makeRippleNormalMap(renderer);
  await progress(40, 'Збиваємо піну…');
  const foamTex = makeFoamTexture(renderer);

  let wake, ocean, post;
  function buildQuality() {
    const q = settings.quality;
    if (ocean) { scene.remove(ocean.mesh); ocean.mesh.geometry.dispose(); ocean.mesh.material.dispose(); }
    if (wake) { wake.rtA.dispose(); wake.rtB.dispose(); }
    wake = new Wake(renderer, q);
    ocean = new Ocean(renderer, waves, env, normalTex, foamTex, wake, q);
    scene.add(ocean.mesh);
    if (post) post.composer.dispose();
    post = new Post(renderer, scene, camera, q);
    const Qc = QUAL[q];
    renderer.shadowMap.enabled = Qc.shadows;
    env.keyLight.shadow.mapSize.set(Qc.shadow, Qc.shadow);
    if (env.keyLight.shadow.map) { env.keyLight.shadow.map.dispose(); env.keyLight.shadow.map = null; }
    scene.traverse((o) => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { m.needsUpdate = true; }); } });
    prScale = 1;
    resize();
  }

  function resize() {
    const pr = QUAL[settings.quality].pr * prScale;
    renderer.setPixelRatio(pr);
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    if (post) post.setSize(innerWidth, innerHeight, pr);
  }
  addEventListener('resize', resize);

  await progress(52, 'Будуємо катер…');
  const boat = buildBoat(renderer);
  scene.add(boat.root);
  const phys = new BoatPhysics(waves);
  phys.reset(0, 0, 0);

  await progress(64, 'Насипаємо острови…');
  const world = new World(renderer, scene, waves, env);
  world.updateCells(0, 0);

  await progress(76, 'Готуємо ефекти…');
  const spray = new Spray(isTouch ? 2500 : 4500);
  scene.add(spray.points);
  const rain = new Rain(isTouch ? 2500 : 5000);
  scene.add(rain.lines);
  const bolt = new Lightning(scene);
  const audio = new Audio();
  audio.muted = !settings.sound; audio.musicOn = settings.music;
  const input = new Input();
  input.bindTouch($('stick'), $('knob'), $('tBoost'), $('tBrake'));

  env.onLightning = (ang, dist, focus) => {
    bolt.strike(focus || phys.pos, ang, dist);
    audio.thunder(dist / 340 * 0.6 + 0.3, dist);
  };

  buildQuality();
  await progress(88, 'Компілюємо шейдери…');
  try { await renderer.compileAsync(scene, camera); } catch { /* не критично */ }
  post.render();
  await progress(100, 'Поїхали!');

  // ---------- стан гри ----------
  const G = {
    phase: 'menu', mode: 'race',
    time: 0, score: 0, streak: 0, gates: 0, cans: 0, stage: 0, fizz: 0.5,
    maxAir: 0, maxSpeed: 0, countdown: 0, overT: 0, hitCool: 0, lastTick: 0,
    course: null, active: null,
  };
  const camS = { pos: new THREE.Vector3(14, 4, -10), look: new THREE.Vector3(), shake: 0, mode: 0, fov: 60, roll: 0 };
  const wakeParts = [];
  let wakeAcc = 0, sprayAcc = 0, bowAcc = 0, mistAcc = 0;
  let clock = 0;

  const mult = () => 1 + Math.min(4, Math.floor(G.streak / 3));

  // ---------- траса ----------
  function spawnGate() {
    const c = G.course;
    const n = c.count;
    const diff = Math.min(1, n / 40);
    let x, z, ang, dist, ok = false;
    for (let tries = 0; tries < 24 && !ok; tries++) {
      const wide = tries > 12 ? 1.8 : 1;
      const turn = n === 0 ? 0 : (Math.random() * 2 - 1) * (0.32 + 0.55 * diff) * wide;
      ang = c.ang + turn;
      dist = n === 0 ? 150 : 150 + Math.random() * 70 + diff * 35;
      x = c.x + Math.sin(ang) * dist; z = c.z + Math.cos(ang) * dist;
      const mx = (x + c.x) / 2, mz = (z + c.z) / 2;
      ok = world.clearance(x, z) > 45 && world.clearance(mx, mz) > 25;
    }
    const hw = 15 - 5 * diff;
    const g = world.makeGate(x, z, ang, hw);
    g.dist = dist; g.index = n;
    // банки між воротами
    if (n > 0) {
      const k = 5, off = (Math.random() - 0.5) * 2;
      for (let i = 0; i < k; i++) {
        const t = 0.3 + (i / (k - 1)) * 0.4;
        const px = c.x + (x - c.x) * t, pz = c.z + (z - c.z) * t;
        const lat = Math.sin(t * Math.PI * 2 + off) * 8 * off;
        const lx = px + Math.cos(ang) * lat, lz = pz - Math.sin(ang) * lat;
        if (world.clearance(lx, lz) > 6) world.makeCan(lx, lz, false);
      }
      if (Math.random() < 0.22) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const px = (x + c.x) / 2 + Math.cos(ang) * 32 * side, pz = (z + c.z) / 2 - Math.sin(ang) * 32 * side;
        if (world.clearance(px, pz) > 8) world.makeCan(px, pz, true);
      }
    }
    c.x = x; c.z = z; c.ang = ang; c.count++;
    c.list.push(g);
  }

  function setActiveGate() {
    G.active = G.course.list.find((g) => !g.passed) || null;
    for (const g of G.course.list) g.active = g === G.active;
  }

  function clearRun() {
    world.clearGates(); world.clearCans();
    wakeParts.length = 0;
    G.course = null; G.active = null;
  }

  function resetBoatHome() {
    phys.reset(0, 0, 0);
    camS.pos.set(phys.pos.x + 10, 4, phys.pos.z - 14);
  }

  function startRace() {
    audio.start();
    clearRun();
    resetBoatHome();
    env.set('golden', 0);
    env.seaBonus = 0;
    G.mode = 'race'; G.phase = 'countdown';
    G.time = 16; G.score = 0; G.streak = 0; G.gates = 0; G.cans = 0; G.stage = 0; G.fizz = 0.5;
    G.maxAir = 0; G.maxSpeed = 0; G.countdown = 3.2; G.lastCount = 4; G.hitCool = 0;
    G.course = { x: 0, z: 0, ang: 0, count: 0, list: [] };
    for (let i = 0; i < 4; i++) spawnGate();
    setActiveGate();
    showScreen(null);
    $('hud').classList.add('on');
    $('touch').classList.add('on');
    $('hStage').style.display = ''; $('hFree').style.display = 'none';
    $('hTop').style.display = '';
    $('combo').classList.remove('on');
    $('stageNum').textContent = 'Етап 1'; $('stageName').textContent = PRESETS.golden.name;
    $('hint').textContent = isTouch ? 'Джойстик — керування, FIZZ — прискорення' : 'W/↑ — газ · A/D — поворот · Shift — FIZZ · C — камера';
  }

  function startFree() {
    audio.start();
    clearRun();
    G.mode = 'free'; G.phase = 'play';
    G.score = 0; G.cans = 0; G.fizz = 1; G.maxAir = 0; G.maxSpeed = 0; G.streak = 0;
    env.seaBonus = 0;
    env.set(settings.tod, 2.5);
    showScreen(null);
    $('hud').classList.add('on');
    $('touch').classList.add('on');
    $('hStage').style.display = 'none'; $('hFree').style.display = 'flex';
    $('hTop').style.display = 'none';
    renderFreeChips();
    $('hint').textContent = isTouch ? 'Збирай банки, стрибай з хвиль' : 'Клавіші 1–7 — погода · H — фоторежим · C — камера';
  }

  function toMenu() {
    clearRun();
    resetBoatHome();
    G.phase = 'menu';
    env.seaBonus = 0;
    env.set(settings.tod, 2);
    $('hud').classList.remove('on');
    $('touch').classList.remove('on');
    showScreen('menu');
    renderMenu();
  }

  function gameOver() {
    G.phase = 'over'; G.overT = 0;
    audio.gameOver();
    const rec = G.score > best;
    if (rec) { best = G.score; store.set('best', best); }
    if (G.gates > bestGates) { bestGates = G.gates; store.set('bestGates', bestGates); }
    $('record').classList.toggle('on', rec && G.score > 0);
    $('oScore').textContent = fmt(G.score);
    $('oGates').textContent = G.gates;
    $('oCans').textContent = G.cans;
    $('oAir').textContent = G.maxAir.toFixed(1) + ' с';
    $('oSpeed').textContent = Math.round(G.maxSpeed * 3.6) + ' км/год';
    $('overTitle').textContent = 'Час вийшов';
    setTimeout(() => { if (G.phase === 'over') { showScreen('over'); $('touch').classList.remove('on'); } }, 1600);
  }

  function setPaused(p) {
    if (p && (G.phase === 'play' || G.phase === 'countdown')) { G.prevPhase = G.phase; G.phase = 'paused'; showScreen('pause'); }
    else if (!p && G.phase === 'paused') { G.phase = G.prevPhase; showScreen(null); }
  }

  function showScreen(id) {
    for (const s of ['menu', 'pause', 'over']) $(s).classList.toggle('on', s === id);
  }

  // ---------- інтерфейс ----------
  function popup(text, cls = '') {
    const box = $('popups');
    while (box.children.length > 3) box.firstChild.remove();
    const d = document.createElement('div');
    d.className = 'pop ' + cls;
    d.textContent = text;
    box.appendChild(d);
    setTimeout(() => d.remove(), 1650);
  }
  function banner(small, big) {
    const b = $('banner');
    b.innerHTML = '';
    const s = document.createElement('small'); s.textContent = small;
    const t = document.createElement('div'); t.className = 'script'; t.textContent = big;
    b.append(s, t);
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
  }
  function countText(t) {
    const c = $('count');
    c.innerHTML = '';
    const s = document.createElement('span'); s.textContent = t;
    c.appendChild(s);
  }

  const TOD_KEYS = ['golden', 'sunset', 'dusk', 'night', 'storm', 'dawn', 'day'];
  function renderMenu() {
    const box = $('todChips');
    box.querySelectorAll('.chip').forEach((c) => c.remove());
    for (const k of TOD_KEYS) {
      const b = document.createElement('button');
      b.className = 'chip' + (settings.tod === k ? ' on' : '');
      b.textContent = PRESETS[k].name;
      b.onclick = () => { settings.tod = k; saveSettings(); env.set(k, 2.5); renderMenu(); };
      box.appendChild(b);
    }
    $('best').textContent = fmt(best);
    $('bestGates').textContent = bestGates ? `Найбільше воріт: ${bestGates}` : '';
    $('optQuality').textContent = 'Графіка: ' + QUAL[settings.quality].label;
    $('optSound').textContent = 'Звук: ' + (settings.sound ? 'увімк.' : 'вимк.');
    $('optMusic').textContent = 'Музика: ' + (settings.music ? 'увімк.' : 'вимк.');
  }
  function renderFreeChips() {
    const box = $('hFree');
    box.innerHTML = '';
    TOD_KEYS.forEach((k, i) => {
      const b = document.createElement('button');
      b.className = 'chip' + (settings.tod === k ? ' on' : '');
      b.textContent = (isTouch ? '' : (i + 1) + ' · ') + PRESETS[k].name;
      b.onclick = () => setFreeTod(k);
      box.appendChild(b);
    });
  }
  function setFreeTod(k) { settings.tod = k; saveSettings(); env.set(k, 4); renderFreeChips(); }

  $('btnRace').onclick = startRace;
  $('btnFree').onclick = startFree;
  $('btnResume').onclick = () => setPaused(false);
  $('btnRestart').onclick = () => { showScreen(null); G.mode === 'race' ? startRace() : startFree(); };
  $('btnMenu').onclick = toMenu;
  $('btnAgain').onclick = startRace;
  $('btnMenu2').onclick = toMenu;
  $('pauseBtn').onclick = () => setPaused(true);
  $('optQuality').onclick = () => {
    settings.quality = settings.quality === 'high' ? 'medium' : settings.quality === 'medium' ? 'low' : 'high';
    saveSettings(); buildQuality(); renderMenu();
  };
  $('optSound').onclick = () => { settings.sound = !settings.sound; saveSettings(); audio.setMuted(!settings.sound); renderMenu(); };
  $('optMusic').onclick = () => { settings.music = !settings.music; saveSettings(); audio.setMusic(settings.music); renderMenu(); };
  $('optFull').onclick = async () => {
    try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen(); else await document.exitFullscreen(); } catch { $('optFull').textContent = 'Недоступно'; }
  };
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && !document.body.classList.contains('touch')) document.body.classList.add('touch'); });

  // ---------- зіткнення ----------
  const hullPts = [[0, 3.0, 1.0], [0, 0.6, 1.35], [0, -2.2, 1.35], [0.8, -4.0, 0.7], [-0.8, -4.0, 0.7]];
  const nearMiss = new Map();
  function collide(dt) {
    const c = Math.cos(phys.yaw), s = Math.sin(phys.yaw);
    let hit = null;
    const rocks = world.rockList || [];
    for (const [lx, lz, rad] of hullPts) {
      const px = phys.pos.x + lx * c + lz * s, pz = phys.pos.z - lx * s + lz * c;
      for (const r of rocks) {
        const dx = px - r.x, dz = pz - r.z;
        if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
        const d = Math.hypot(dx, dz);
        const R = r.r * 1.1 + rad;
        if (d < R) { resolve(dx / d, dz / d, R - d); hit = hit || { x: px, z: pz }; }
        else if (G.phase === 'play' && d < R + 3.5 && phys.speed > 17 && !nearMiss.has(r)) { nearMiss.set(r, clock + 4); if (G.hitCool <= 0) reward('near'); }
      }
      for (const g of world.gates) for (const b of g.buoys) {
        const dx = px - b.position.x, dz = pz - b.position.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.8 + rad) { resolve(dx / d, dz / d, 0.8 + rad - d); hit = hit || { x: px, z: pz, soft: true }; }
      }
      for (const isl of world.islands.values()) {
        if (!isl.heightAt) continue;
        const lx2 = px - isl.x, lz2 = pz - isl.z;
        if (Math.hypot(lx2, lz2) > isl.R * 1.5 + 10) continue;
        const h = isl.heightAt(lx2, lz2);
        if (h > -0.7) {
          const e = 1.5;
          let nx = -(isl.heightAt(lx2 + e, lz2) - isl.heightAt(lx2 - e, lz2));
          let nz = -(isl.heightAt(lx2, lz2 + e) - isl.heightAt(lx2, lz2 - e));
          const l = Math.hypot(nx, nz) || 1;
          if (l < 1e-3) { nx = lx2; nz = lz2; }
          const L = Math.hypot(nx, nz) || 1;
          resolve(nx / L, nz / L, Math.min(2.5, (h + 0.7) * 0.6 + 0.3));
          hit = hit || { x: px, z: pz };
        }
      }
    }
    for (const [r, t] of nearMiss) if (clock > t) nearMiss.delete(r);
    if (hit) {
      const sev = Math.min(1.5, phys.speed / 20);
      if (G.hitCool <= 0 && phys.speed > 4) {
        G.hitCool = 1.2;
        camS.shake = Math.max(camS.shake, 0.6 + sev);
        audio.crash();
        burst(hit.x, phys.pos.y + 0.5, hit.z, 60, 6);
        post.u.uDamage.value = 1;
        if (G.phase === 'play' && G.mode === 'race' && !hit.soft) {
          G.streak = 0; G.time = Math.max(0, G.time - 2);
          popup('Удар  −2 с', 'red');
          $('combo').classList.remove('on');
        } else if (hit.soft && G.phase === 'play') popup('Обережно з буями!', 'red');
      }
    }
  }
  function resolve(nx, nz, pen) {
    phys.pos.x += nx * pen; phys.pos.z += nz * pen;
    const vn = phys.vel.x * nx + phys.vel.z * nz;
    if (vn < 0) {
      phys.vel.x -= 1.4 * vn * nx; phys.vel.z -= 1.4 * vn * nz;
      phys.vel.multiplyScalar(0.82);
      phys.yawRate += (Math.random() - 0.5) * 1.2;
    }
  }

  function reward(kind, v) {
    if (G.phase !== 'play') return;
    const m = mult();
    if (kind === 'near') { G.score += 200 * m; G.fizz = Math.min(1, G.fizz + 0.08); popup('Впритул!  +' + 200 * m, 'gold'); }
    if (kind === 'air') {
      const pts = Math.round(v * 450) * m;
      G.score += pts; G.fizz = Math.min(1, G.fizz + v * 0.1);
      popup(`Політ ${v.toFixed(1)} с  +${fmt(pts)}`, v > 1.5 ? 'gold' : '');
    }
  }

  // ---------- ефекти навколо катера ----------
  const _p = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3();
  function toW(lx, ly, lz) { return _p.set(lx, ly, lz).applyMatrix4(boat.root.matrixWorld); }
  function burst(x, y, z, n, power) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random();
      spray.emit(x + Math.cos(a) * r * 2, y, z + Math.sin(a) * r * 2, Math.cos(a) * power * (0.3 + r), power * (0.5 + Math.random() * 0.9), Math.sin(a) * power * (0.3 + r), 0.8 + Math.random() * 0.8, 0.35 + Math.random() * 0.5, 0.6, 0);
    }
    for (let i = 0; i < n / 8; i++) spray.emit(x, y + 0.5, z, (Math.random() - 0.5) * 4, 1 + Math.random() * 2, (Math.random() - 0.5) * 4, 1.5 + Math.random(), 1.4 + Math.random() * 1.2, 0.08, 1);
    wake.stamp(x, z, 5, 1.4, 1);
    wake.stamp(x, z, 3, 2.0, 0);
  }

  function boatFx(dt) {
    const sp = phys.speed;
    const fwd = phys.forward(_f), right = phys.right(_r);
    const vx = phys.vel.x, vz = phys.vel.z;
    if (phys.inWater && sp > 0.6) {
      const st = toW(0, 0, -4.75);
      wake.stamp(st.x, st.z, 1.3 + sp * 0.04, dt * (1.2 + sp * 0.14), 0);
      for (const side of [-1, 1]) {
        const b = toW(side * 1.15, 0, 2.2);
        wake.stamp(b.x, b.z, 0.8 + sp * 0.02, dt * sp * 0.05, 0);
        const h = toW(side * 1.4, 0, -1);
        wake.stamp(h.x, h.z, 0.9, dt * sp * 0.04, 0);
      }
      wakeAcc += dt * Math.min(sp, 40) * 0.9;
      while (wakeAcc > 1) {
        wakeAcc -= 1;
        for (const side of [-1, 1]) {
          const p = toW(side * 1.35, 0, -3.6);
          wakeParts.push({ x: p.x, z: p.z, vx: right.x * side * sp * 0.3 * -1 + fwd.x * sp * 0.02, vz: right.z * side * sp * 0.3 * -1 + fwd.z * sp * 0.02, life: 4.5, max: 4.5 });
        }
      }
    }
    for (let i = wakeParts.length - 1; i >= 0; i--) {
      const w = wakeParts[i];
      w.life -= dt;
      if (w.life <= 0) { wakeParts.splice(i, 1); continue; }
      const k = Math.exp(-dt * 0.45);
      w.vx *= k; w.vz *= k;
      w.x += w.vx * dt; w.z += w.vz * dt;
      const l = w.life / w.max;
      wake.stamp(w.x, w.z, 1.0 + (1 - l) * 2.2, dt * 1.1 * l, 0);
    }
    if (wakeParts.length > 600) wakeParts.splice(0, wakeParts.length - 600);

    // «півнячий хвіст» за кормою
    if (phys.inWater && sp > 9) {
      sprayAcc += dt * (sp - 8) * (phys.boosting ? 22 : 14);
      while (sprayAcc > 1) {
        sprayAcc -= 1;
        const p = toW((Math.random() - 0.5) * 0.7, -0.1, -4.85);
        const up = 3.5 + sp * 0.16 * (0.5 + Math.random() * 0.7) + (phys.boosting ? 2.5 : 0);
        spray.emit(p.x, p.y, p.z, vx * 0.8 + (Math.random() - 0.5) * 2.2, up, vz * 0.8 + (Math.random() - 0.5) * 2.2, 0.8 + Math.random() * 0.6, 0.22 + Math.random() * 0.35, 0.45, 0);
      }
      mistAcc += dt * sp * 0.35;
      while (mistAcc > 1) {
        mistAcc -= 1;
        const p = toW((Math.random() - 0.5) * 1.2, 1.2, -5.8);
        spray.emit(p.x, p.y, p.z, vx * 0.75 + (Math.random() - 0.5) * 2, 1 + Math.random() * 1.5, vz * 0.75 + (Math.random() - 0.5) * 2, 1.2 + Math.random() * 0.6, 1.2 + Math.random() * 1.2, 0.06, 1);
      }
    }
    // носові бризки
    if (phys.inWater && sp > 6) {
      const press = Math.max(0, phys.surfVy - phys.vy);
      bowAcc += dt * (sp * 0.6 + press * 30);
      while (bowAcc > 1) {
        bowAcc -= 1;
        const side = Math.random() < 0.5 ? -1 : 1;
        const p = toW(side * 1.05, 0.05, 1.8 + Math.random() * 1.2);
        const out = 2 + sp * 0.12 + press * 1.2;
        spray.emit(p.x, p.y, p.z, vx * 0.85 - right.x * side * out, 1.2 + sp * 0.07 + press * 0.8, vz * 0.85 - right.z * side * out, 0.6 + Math.random() * 0.5, 0.35 + Math.random() * 0.5, 0.65, 0);
      }
    }
  }

  // ---------- кадр ----------
  let last = performance.now();
  let fpsT = 0, fpsN = 0, slowT = 0, fastT = 0;
  const lightsTmp = [];
  const sunTmp = new THREE.Vector3();
  const _gv = new THREE.Vector3(), _spotP = new THREE.Vector3();

  function frame(now) {
    requestAnimationFrame(frame);
    const rawDt = Math.min(0.05, Math.max(0.0001, (now - last) / 1000));
    last = now;

    // адаптивна роздільність
    fpsT += rawDt; fpsN++;
    if (fpsT > 1) {
      const avg = fpsT / fpsN;
      if (avg > 1 / 40) { slowT++; fastT = 0; } else if (avg < 1 / 58) { fastT++; slowT = 0; } else { slowT = 0; fastT = 0; }
      if (slowT >= 2 && prScale > 0.6) { prScale = Math.max(0.6, prScale - 0.12); resize(); slowT = 0; }
      if (fastT >= 5 && prScale < 1) { prScale = Math.min(1, prScale + 0.1); resize(); fastT = 0; }
      fpsT = 0; fpsN = 0;
    }
    step(rawDt, true);
  }

  function step(rawDt, render) {

    // гарячі клавіші
    if (input.wasPressed('KeyP') || input.wasPressed('Escape')) setPaused(G.phase !== 'paused');
    if (input.wasPressed('KeyH')) document.body.classList.toggle('photo');
    if (input.wasPressed('KeyC')) camS.mode = (camS.mode + 1) % 3;
    if (input.wasPressed('KeyM')) { settings.sound = !settings.sound; saveSettings(); audio.setMuted(!settings.sound); }
    if (input.wasPressed('KeyR') && (G.phase === 'play' || G.phase === 'over') && G.mode === 'race') startRace();
    if (G.mode === 'free' && G.phase === 'play') TOD_KEYS.forEach((k, i) => { if (input.wasPressed('Digit' + (i + 1))) setFreeTod(k); });
    if ((G.phase === 'menu') && input.wasPressed('Enter')) startRace();
    input.endFrame();

    const paused = G.phase === 'paused';
    const slow = G.phase === 'over' ? 0.4 : 1;
    const dt = paused ? 0 : rawDt * slow;
    clock += dt;
    waves.time = clock;
    waves.camX = camera.position.x; waves.camZ = camera.position.z;
    waves.setSea(env.sea);

    if (!paused) {
      // керування
      let ctl = { throttle: 0, steer: 0, boost: false };
      if (G.phase === 'play') {
        ctl = input.read();
        if (window.__autopilot) ctl = autopilot();
        if (ctl.boost && G.fizz > 0.01 && ctl.throttle > 0) G.fizz = Math.max(0, G.fizz - dt * 0.24);
        else ctl.boost = false;
        if (G.mode === 'free') G.fizz = Math.min(1, G.fizz + dt * 0.04);
      } else if (G.phase === 'menu') {
        ctl = { throttle: 0.32, steer: 0.28, boost: false };
      } else if (G.phase === 'countdown') {
        const i = input.read();
        ctl = { throttle: 0, steer: 0, boost: false };
        audio.update(0, { speed: 0, throttle: i.throttle, boost: false, active: true, air: false, sea: env.sea, storm: env.cur.storm, rain: env.cur.rain, night: env.cur.night });
      }

      // фізика з підкроками
      const steps = Math.max(1, Math.ceil(dt / (1 / 100)));
      for (let i = 0; i < steps; i++) phys.step(dt / steps, ctl);
      G.hitCool -= dt;
      collide(dt);
      phys.apply(boat.root);
      boat.root.updateMatrixWorld();
      for (const e of boat.engines) e.rotation.y = phys.steerVis * 0.35;
      boat.helm.userData.wheel.rotation.z = -phys.steerVis * 1.6;

      // події катера
      for (const ev of phys.events) {
        if (ev.type === 'land' || ev.type === 'slam') {
          const power = Math.min(2, Math.abs(ev.impact) / 6);
          if (Math.abs(ev.impact) > 2.5) {
            audio.splash(power);
            camS.shake = Math.max(camS.shake, power * 0.5);
            for (const [lx, lz] of [[0, 2], [1.2, -1], [-1.2, -1], [0, -3.5]]) {
              const p = toW(lx, 0, lz);
              burst(p.x, p.y, p.z, Math.round(20 + power * 30), 3 + power * 4);
            }
          }
          if (ev.type === 'land') {
            if (ev.air > G.maxAir) G.maxAir = ev.air;
            if (ev.air > 0.6) reward('air', ev.air);
          }
        }
      }
      phys.events.length = 0;

      if (G.phase === 'play' || G.phase === 'countdown') G.maxSpeed = Math.max(G.maxSpeed, phys.speed);
      boatFx(dt);

      // відлік
      if (G.phase === 'countdown') {
        G.countdown -= dt;
        const n = Math.ceil(G.countdown - 0.2);
        if (n !== G.lastCount && n >= 0) {
          G.lastCount = n;
          if (n > 0) { countText(String(n)); audio.countdown(false); }
          else { countText('Старт!'); audio.countdown(true); G.phase = 'play'; banner('Етап 1', PRESETS.golden.name); }
        }
      }

      // гонка
      if (G.mode === 'race' && G.phase === 'play') {
        G.time -= dt;
        if (G.time < 5.5 && Math.ceil(G.time) !== G.lastTick && G.time > 0) { G.lastTick = Math.ceil(G.time); audio.tick(G.time < 3); }
        const gt = G.active;
        if (gt) {
          const ax = phys.pos.x - gt.x, az = phys.pos.z - gt.z;
          const along = ax * gt.dx + az * gt.dz;
          const lat = ax * Math.cos(gt.ang) - az * Math.sin(gt.ang);
          if (gt.prevAlong !== null && gt.prevAlong < 0 && along >= 0 && Math.abs(lat) < gt.hw - 0.3) passGate(gt);
          gt.prevAlong = along;
        }
        if (G.time <= 0) { G.time = 0; gameOver(); }
      }

      // банки
      if (G.phase === 'play') {
        const c = Math.cos(phys.yaw), s = Math.sin(phys.yaw);
        for (let i = world.cans.length - 1; i >= 0; i--) {
          const can = world.cans[i];
          const dx = can.x - phys.pos.x, dz = can.z - phys.pos.z;
          const lz = dx * s + dz * c, lx = dx * c - dz * s;
          const cz = Math.max(-4.2, Math.min(3.8, lz));
          if (Math.hypot(lx, lz - cz) < 2.6 && Math.abs(can.grp.position.y - phys.pos.y) < 3) collectCan(can);
        }
      }
      // прибирання позаду і банки у вільному режимі
      if (G.mode === 'race' && G.course) {
        for (let i = world.cans.length - 1; i >= 0; i--) {
          const can = world.cans[i];
          if (Math.hypot(can.x - phys.pos.x, can.z - phys.pos.z) > 900) world.removeCan(can);
        }
      } else if (G.mode === 'free' && G.phase === 'play') {
        for (let i = world.cans.length - 1; i >= 0; i--) {
          const can = world.cans[i];
          if (Math.hypot(can.x - phys.pos.x, can.z - phys.pos.z) > 650) world.removeCan(can);
        }
        let tries = 0;
        while (world.cans.length < 26 && tries++ < 10) {
          const a = Math.random() * Math.PI * 2, r = 120 + Math.random() * 450;
          const x = phys.pos.x + Math.sin(a) * r, z = phys.pos.z + Math.cos(a) * r;
          if (world.clearance(x, z) > 10) world.makeCan(x, z, Math.random() < 0.08);
        }
      }
    }

    // середовище
    env.update(dt, clock, phys.pos);
    const night = env.cur.night;
    world.update(dt, clock, phys.pos, wake, night);
    wake.update(dt, phys.pos.x, phys.pos.z);
    ocean.uniforms.uWakeTex.value = wake.texture;

    // вогні на катері
    const navOn = Math.min(1, night * 1.5 + env.cur.storm);
    boat.lights.red.material.emissiveIntensity = 0.3 + navOn * 2.6;
    boat.lights.green.material.emissiveIntensity = 0.3 + navOn * 2.6;
    boat.lights.white.material.emissiveIntensity = 0.3 + navOn * 1.6;
    boat.spot.intensity = navOn * 320;
    boat.lights.lens.material.emissiveIntensity = navOn * 8;
    const spotPos = boat.spot.getWorldPosition(_spotP);
    ocean.uniforms.uSpotPos.value.copy(spotPos);
    boat.spot.target.getWorldPosition(_gv).sub(spotPos).normalize();
    ocean.uniforms.uSpotDir.value.copy(_gv);
    ocean.uniforms.uSpotColor.value.setRGB(1, 0.94, 0.85).multiplyScalar(navOn * 1.6);

    lightsTmp.length = 0;
    if (navOn > 0.05) {
      lightsTmp.push({ pos: toW(1.2, 1.3, 3.2).clone(), range: 4, color: new THREE.Color(1, 0.05, 0.05).multiplyScalar(navOn * 0.14) });
      lightsTmp.push({ pos: toW(-1.2, 1.3, 3.2).clone(), range: 4, color: new THREE.Color(0.05, 1, 0.2).multiplyScalar(navOn * 0.1) });
      lightsTmp.push({ pos: toW(0, 2.1, -4.3).clone(), range: 5, color: new THREE.Color(1, 0.92, 0.8).multiplyScalar(navOn * 0.12) });
    }
    world.collectLights(lightsTmp, phys.pos, night);
    lightsTmp.sort((a, b) => a.pos.distanceToSquared(camera.position) - b.pos.distanceToSquared(camera.position));
    ocean.setLights(lightsTmp.slice(0, MAX_PLIGHTS));

    // частинки
    const wind = { x: Math.sin(waves.windAngle) * env.cur.wind * 0.4, y: Math.cos(waves.windAngle) * env.cur.wind * 0.4 };
    spray.uniforms.uLight.value.copy(env.keyColor).multiplyScalar(0.55);
    spray.uniforms.uAmb.value.copy(env.ambient).multiplyScalar(1.2);
    spray.uniforms.uKeyDir.value.copy(env.keyDir);
    spray.uniforms.uSpot.value.setRGB(0.6, 0.58, 0.55).multiplyScalar(navOn * 0.12).addScalar(env.flash * env.cur.storm * 0.6);
    spray.uniforms.uScale.value = innerHeight * renderer.getPixelRatio() * 0.9 / Math.tan((camera.fov * Math.PI) / 360) / 2;
    spray.update(dt, wind, env.cur.rain);
    rain.update(dt, camera, env.cur.rain, wind, env.flash);
    bolt.update(dt, env.flash);

    updateCamera(dt, rawDt);
    sky.position.copy(camera.position);
    ocean.update(camera, clock, env);

    // пост-ефекти
    const u = post.u;
    u.uTime.value = clock;
    const spN = Math.min(1, phys.speed / 40);
    u.uCA.value = 0.002 + spN * 0.005 + (phys.boosting && G.phase === 'play' ? 0.006 : 0);
    u.uRadial.value += (((phys.boosting && G.phase === 'play') ? 1 : 0) * spN - u.uRadial.value) * Math.min(1, rawDt * 4);
    u.uVignette.value = 0.28 + night * 0.12 + env.cur.storm * 0.1;
    u.uGrain.value = 0.025 + night * 0.035;
    u.uFlash.value = env.flash * 0.18 * env.cur.storm;
    u.uWet.value = env.cur.rain;
    u.uDamage.value = Math.max(0, u.uDamage.value - rawDt * 2);
    u.uSat.value = 1.05 + env.cur.twilight * 0.1 - env.cur.storm * 0.25;
    post.bloom.strength = env.cur.bloom;
    post.bloom.threshold = Math.max(2.2, 1.5 / env.cur.exposure);
    sunTmp.copy(env.sunDir).multiplyScalar(5000).add(camera.position).project(camera);
    const sunOn = sunTmp.z < 1 && env.sunVisible > 0.1 ? (1 - env.cur.storm) * (1 - night) * env.sunVisible : 0;
    u.uSunPos.value.set(sunTmp.x * 0.5 + 0.5, sunTmp.y * 0.5 + 0.5);
    u.uSunOn.value = sunOn;
    u.uFlareCol.value.copy(env.sunColor).multiplyScalar(1.2);

    audio.update(dt, {
      speed: phys.speed, throttle: phys.throttle, boost: phys.boosting && G.phase === 'play', active: G.phase !== 'over' || G.overT < 2,
      air: !phys.inWater, sea: env.sea, storm: env.cur.storm, rain: env.cur.rain, night,
    });
    if (G.phase === 'over') G.overT += rawDt;

    if (render) {
      post.render();
      updateHud();
    }
  }

  function passGate(g) {
    g.passed = true; g.flash = 1; g.active = false;
    G.gates++; G.streak++;
    const m = mult();
    const pts = 500 * m;
    G.score += pts;
    const list = G.course.list;
    // нові ворота
    spawnGate();
    setActiveGate();
    const nxt = G.active;
    const diff = Math.min(1, G.gates / 40);
    const bonus = Math.max(4, Math.min(11, (nxt ? nxt.dist : 180) / (27 + diff * 7) + 0.9 - G.stage * 0.05));
    G.time += bonus;
    audio.gate(G.streak);
    popup(`Ворота  +${fmt(pts)}   +${bonus.toFixed(1)} с`, 'green');
    if (m > 1) { const cb = $('combo'); cb.textContent = '×' + m; cb.classList.remove('on'); void cb.offsetWidth; cb.classList.add('on'); }
    // прибрати старі ворота
    while (list.length && list[0].passed && list[1] && list[1].passed) { world.removeGate(list[0]); list.shift(); }
    // зміна етапу
    if (G.gates % 5 === 0) {
      G.stage++;
      const key = STAGE_ORDER[G.stage % STAGE_ORDER.length];
      env.set(key, 12);
      env.seaBonus = Math.floor(G.stage / STAGE_ORDER.length) * 0.12;
      banner('Етап ' + (G.stage + 1), PRESETS[key].name);
      audio.stage();
      $('stageNum').textContent = 'Етап ' + (G.stage + 1);
      $('stageName').textContent = PRESETS[key].name;
      G.time += 2;
    }
  }

  function collectCan(can) {
    const m = mult();
    G.cans++;
    if (can.gold) {
      G.score += 1000 * m; G.fizz = 1;
      if (G.mode === 'race') { G.time += 3; popup(`Золота банка!  +${fmt(1000 * m)}  +3 с`, 'gold'); }
      else popup(`Золота банка!  +${fmt(1000 * m)}`, 'gold');
    } else {
      G.score += 150 * m; G.fizz = Math.min(1, G.fizz + 0.22);
      if (G.mode === 'race') G.time += 0.25;
      popup(`+${150 * m}  FIZZ`, '');
    }
    audio.can(can.gold);
    const p = can.grp.position;
    for (let i = 0; i < (can.gold ? 70 : 36); i++) {
      spray.emit(p.x + (Math.random() - 0.5) * 1.2, p.y + 0.3, p.z + (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 3 + phys.vel.x * 0.6, 1 + Math.random() * 4, (Math.random() - 0.5) * 3 + phys.vel.z * 0.6, 0.9 + Math.random() * 0.8, 0.18 + Math.random() * 0.25, 0.9, 2);
    }
    world.removeCan(can);
  }

  // тестовий автопілот: кермує до активних воріт
  function autopilot() {
    const g = G.active || world.cans[0];
    if (!g) return { throttle: 1, steer: 0, boost: false };
    const want = Math.atan2(g.x - phys.pos.x, g.z - phys.pos.z);
    let d = want - phys.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return { throttle: 1, steer: Math.max(-1, Math.min(1, -d * 2.5)), boost: G.fizz > 0.5 };
  }

  // ---------- камера ----------
  const _d = new THREE.Vector3(), _l = new THREE.Vector3(), _fw = new THREE.Vector3();
  function updateCamera(dt, rawDt) {
    const fwd = phys.forward(_fw);
    const sp = phys.speed;
    const play = G.phase === 'play' || G.phase === 'paused' || G.phase === 'countdown';
    let kH = 1 - Math.exp(-rawDt * 9), kV = 1 - Math.exp(-rawDt * 3.2), kL = 1 - Math.exp(-rawDt * 10);
    if (!play) {
      const a = clock * 0.06 + 2.4;
      const R = G.phase === 'menu' ? 15.5 : 19;
      _d.set(phys.pos.x + Math.sin(a) * R, phys.pos.y + 3.0 + Math.sin(clock * 0.21) * 1.0, phys.pos.z + Math.cos(a) * R);
      _l.set(phys.pos.x, phys.pos.y + 1.6, phys.pos.z);
      kH = kV = 1 - Math.exp(-rawDt * 1.6); kL = 1 - Math.exp(-rawDt * 4);
    } else if (camS.mode === 2) {
      _d.copy(toW(-0.55, 2.0, -1.05));
      _l.copy(toW(-0.55, 1.5, 12));
      kH = kV = kL = 1;
    } else {
      const far = camS.mode === 1;
      const back = (far ? 19 : 9.2) + Math.min(sp, 45) * (far ? 0.1 : 0.05);
      const up = (far ? 6.8 : 3.0) + Math.min(sp, 45) * 0.02;
      _d.copy(phys.pos).addScaledVector(fwd, -back);
      _d.y = phys.pos.y + up;
      _l.copy(phys.pos).addScaledVector(fwd, 7);
      _l.y = phys.pos.y + 1.5;
      if (G.phase === 'countdown') { kH = kV = 1 - Math.exp(-rawDt * 2.2); }
    }
    camS.pos.x += (_d.x - camS.pos.x) * kH;
    camS.pos.z += (_d.z - camS.pos.z) * kH;
    camS.pos.y += (_d.y - camS.pos.y) * kV;
    camS.look.lerp(_l, kL);
    const wh = waves.height(camS.pos.x, camS.pos.z);
    if (camS.pos.y < wh + 1.1) camS.pos.y = wh + 1.1;
    const ov = window.__camOverride;
    if (ov) { camS.pos.set(ov.p[0], ov.p[1], ov.p[2]); camS.look.set(ov.l[0], ov.l[1], ov.l[2]); }
    camera.position.copy(camS.pos);
    camera.lookAt(camS.look);
    const rollT = play && camS.mode !== 2 ? phys.roll * 0.35 : 0;
    camS.roll += (rollT - camS.roll) * Math.min(1, rawDt * 4);
    camera.rotateZ(camS.roll);
    if (camS.shake > 0.001) {
      const s = camS.shake;
      camera.position.x += (Math.random() - 0.5) * s * 0.5;
      camera.position.y += (Math.random() - 0.5) * s * 0.5;
      camera.rotateZ((Math.random() - 0.5) * s * 0.03);
      camS.shake *= Math.exp(-rawDt * 5);
    }
    if (phys.boosting && G.phase === 'play') {
      camera.position.x += (Math.random() - 0.5) * 0.06;
      camera.position.y += (Math.random() - 0.5) * 0.06;
    }
    const fovT = play ? 58 + Math.min(sp, 45) * 0.28 + (phys.boosting && G.phase === 'play' ? 6 : 0) : 50;
    camS.fov += (fovT - camS.fov) * Math.min(1, rawDt * 3);
    camera.fov = camS.fov;
    camera.updateProjectionMatrix();
  }

  // ---------- HUD ----------
  const el = { timer: $('timer'), score: $('score'), speed: $('speed'), arc: $('arc'), fizz: $('fizzFill'), fizzBox: $('fizz'), gate: $('gateInfo'), marker: $('marker'), mtxt: $('markerTxt') };
  const _m = new THREE.Vector3();
  let hudT = 0;
  function updateHud() {
    if (!$('hud').classList.contains('on')) return;
    el.timer.textContent = G.time.toFixed(1);
    el.timer.classList.toggle('low', G.mode === 'race' && G.time < 5 && G.phase === 'play');
    hudT++;
    if (hudT % 3 === 0) {
      el.score.textContent = fmt(G.score);
      const kmh = phys.speed * 3.6;
      el.speed.textContent = Math.round(kmh);
      el.arc.setAttribute('stroke-dashoffset', String(302 * (1 - Math.min(1, kmh / 150))));
    }
    el.fizz.style.height = (G.fizz * 100).toFixed(1) + '%';
    el.fizzBox.classList.toggle('boost', phys.boosting && G.phase === 'play');

    const g = G.mode === 'race' ? G.active : null;
    if (g && (G.phase === 'play' || G.phase === 'countdown')) {
      const dist = Math.hypot(g.x - phys.pos.x, g.z - phys.pos.z);
      el.gate.textContent = `Ворота ${G.gates + 1} · ${Math.round(dist)} м`;
      _m.set(g.x, waves.height(g.x, g.z) + 6, g.z).project(camera);
      const behind = _m.z > 1;
      let x = _m.x, y = _m.y;
      if (behind) { x = -x; y = -y; }
      const W = innerWidth, H = innerHeight;
      const margin = 0.86;
      const onScreen = !behind && Math.abs(x) < margin && Math.abs(y) < margin;
      el.marker.style.display = 'flex';
      el.mtxt.textContent = Math.round(dist) + ' м';
      if (onScreen) {
        el.marker.classList.remove('edge');
        el.marker.style.transform = `translate(${(x * 0.5 + 0.5) * W}px, ${(-y * 0.5 + 0.5) * H}px) translate(-50%, -50%)`;
        el.marker.firstElementChild.nextElementSibling.style.transform = '';
      } else {
        const ang = Math.atan2(x, y);
        const s = margin / Math.max(Math.abs(Math.sin(ang)), Math.abs(Math.cos(ang)));
        const ex = Math.sin(ang) * s, ey = Math.cos(ang) * s;
        el.marker.classList.add('edge');
        el.marker.style.transform = `translate(${(ex * 0.5 + 0.5) * W}px, ${(-ey * 0.5 + 0.5) * H}px) translate(-50%, -50%)`;
        el.marker.firstElementChild.nextElementSibling.style.transform = `rotate(${ang}rad)`;
      }
    } else {
      el.marker.style.display = 'none';
      if (G.mode === 'free') el.gate.textContent = '';
    }
  }

  // ---------- старт ----------
  renderMenu();
  showScreen('menu');
  $('loading').classList.add('hide');
  setTimeout(() => $('loading').remove(), 1000);
  requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });

  // для автоматичних перевірок
  window.__game = { G, env, phys, camera, scene, spray, boat, startRace, startFree, toMenu, setFreeTod, get post() { return post; }, world, settings, advance(sec) { for (let t = 0; t < sec; t += 1 / 30) step(1 / 30, false); } };
}
