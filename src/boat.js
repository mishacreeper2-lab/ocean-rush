// Катер Misha's Cola: процедурна модель + фізика (плавучість, глісування, крен у повороті, стрибки з хвиль).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeHullTexture, makeTeakTexture, makeEngineTexture } from './textures.js';

const LEN = 9.0;
const Z0 = -LEN / 2;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function station(t) {
  const hbBase = 1.28 + 0.1 * smooth(0, 0.35, t);
  const hb = t < 0.5 ? hbBase : 1.38 * Math.pow(Math.max(0, 1 - Math.pow((t - 0.5) / 0.5, 2.2)), 0.5);
  const gy = 0.95 + 0.38 * t * t;
  const ky = -0.42 + 1.25 * Math.pow(smooth(0.6, 1.0, t), 1.5);
  const dr = 0.36 + 0.55 * t * t;
  return { hb, gy, ky, dr, z: Z0 + t * LEN };
}

function profile(t) {
  const s = station(t);
  const cw = s.hb * 0.86;
  const cy = Math.min(s.ky + s.dr * cw, s.gy - 0.05);
  const pts = [
    [0, s.ky, 0],
    [0.3 * cw, s.ky + s.dr * 0.3 * cw * 0.88, 0.08],
    [0.65 * cw, s.ky + s.dr * 0.65 * cw * 0.96, 0.18],
    [cw, cy, 0.30],
    [s.hb * 0.9, cy + 0.012, 0.34],
    [s.hb * 0.965, cy + (s.gy - cy) * 0.35, 0.55],
    [s.hb * 0.995, cy + (s.gy - cy) * 0.72, 0.8],
    [s.hb, s.gy, 1.0],
  ];
  return { s, pts };
}

function buildHull(hullMat, transomMat) {
  const NS = 64;
  const pos = [], uv = [], idx = [];
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= NS; i++) {
      const t = i / NS;
      const { s, pts } = profile(t);
      for (const [x, y, v] of pts) {
        pos.push(x * side, y, s.z);
        uv.push(side > 0 ? 1 - t : t, v);
      }
    }
    const P = 8;
    for (let i = 0; i < NS; i++) for (let j = 0; j < P - 1; j++) {
      const a = base + i * P + j, b = a + 1, c = a + P, d = c + 1;
      if (side > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const hull = new THREE.Mesh(g, hullMat);

  // транец
  const { s, pts } = profile(0);
  const tp = [], ti = [];
  const cy = (s.ky + s.gy) / 2;
  tp.push(0, cy, s.z);
  const ring = [];
  for (let j = pts.length - 1; j >= 0; j--) ring.push([pts[j][0], pts[j][1]]);
  for (let j = 1; j < pts.length; j++) ring.push([-pts[j][0], pts[j][1]]);
  for (const [x, y] of ring) tp.push(x, y, s.z);
  for (let j = 0; j < ring.length; j++) {
    const a = 1 + j, b = 1 + ((j + 1) % ring.length);
    ti.push(0, b, a);
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
  tg.setIndex(ti);
  tg.computeVertexNormals();
  const transom = new THREE.Mesh(tg, transomMat);
  return [hull, transom];
}

// Смуга-поверхня між двома бортами на станціях t0..t1 з функцією висоти
function deckStrip(t0, t1, inset, yFn, mat, nx = 12, ns = 30, uvScale = 1) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= ns; i++) {
    const t = t0 + (t1 - t0) * (i / ns);
    const s = station(t);
    const w = Math.max(0, s.hb - inset);
    for (let j = 0; j <= nx; j++) {
      const u = (j / nx) * 2 - 1;
      const x = u * w;
      pos.push(x, yFn(s, u, t), s.z);
      uv.push(x * uvScale * 0.4 + 0.5, s.z * uvScale * 0.15);
    }
  }
  for (let i = 0; i < ns; i++) for (let j = 0; j < nx; j++) {
    const a = i * (nx + 1) + j, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

// Вертикальна стінка вздовж борту (внутрішня стінка кокпіту)
function sideWall(t0, t1, inset, yTop, yBot, side, mat, ns = 24) {
  const pos = [], idx = [];
  for (let i = 0; i <= ns; i++) {
    const t = t0 + (t1 - t0) * (i / ns);
    const s = station(t);
    const x = (s.hb - inset) * side;
    pos.push(x, yTop(s), s.z, x * 0.985, yBot, s.z);
  }
  for (let i = 0; i < ns; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    if (side > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

export function buildBoat(renderer) {
  const root = new THREE.Group();
  const model = new THREE.Group();
  root.add(model);

  const hullTex = makeHullTexture(renderer);
  const teakTex = makeTeakTexture(renderer);
  const engTex = makeEngineTexture(renderer);

  const M = {
    hull: new THREE.MeshPhysicalMaterial({ map: hullTex, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.06, side: THREE.DoubleSide }),
    gel: new THREE.MeshPhysicalMaterial({ color: 0xf3f1ec, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide }),
    teak: new THREE.MeshStandardMaterial({ map: teakTex, roughness: 0.62, side: THREE.DoubleSide }),
    leather: new THREE.MeshPhysicalMaterial({ color: 0xf6f3ee, roughness: 0.48, sheen: 0.4, sheenColor: new THREE.Color(0xffffff) }),
    redLeather: new THREE.MeshPhysicalMaterial({ color: 0xb5000e, roughness: 0.42, sheen: 0.5, sheenColor: new THREE.Color(0xff6060) }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.07 }),
    black: new THREE.MeshPhysicalMaterial({ color: 0x0b0b0d, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 }),
    engine: new THREE.MeshPhysicalMaterial({ map: engTex, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.04 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0e1a1c, metalness: 0.1, roughness: 0.02, transparent: true, opacity: 0.38, envMapIntensity: 2.5, side: THREE.DoubleSide, depthWrite: false }),
    dash: new THREE.MeshStandardMaterial({ color: 0x151517, roughness: 0.7 }),
    screen: new THREE.MeshStandardMaterial({ color: 0x0a1820, emissive: 0x2a9fd0, emissiveIntensity: 1.5, roughness: 0.2 }),
    red: new THREE.MeshPhysicalMaterial({ color: 0xe8000f, roughness: 0.3, clearcoat: 1 }),
  };

  const [hull, transom] = buildHull(M.hull, M.gel);
  model.add(hull, transom);

  // носова палуба з «горбом»
  const fore = deckStrip(0.5, 1.0, 0.0, (s, u) => s.gy + 0.11 * (1 - u * u) * smooth(1.0, 0.85, (s.z - Z0) / LEN + 0.0), M.gel, 14, 30);
  model.add(fore);
  // бічні палуби (планширі)
  const COCK0 = 0.08, COCK1 = 0.5, SIDE = 0.24;
  for (const side of [1, -1]) {
    const pos = [], idx = [];
    const ns = 24;
    for (let i = 0; i <= ns; i++) {
      const t = COCK0 + (COCK1 - COCK0) * (i / ns);
      const s = station(t);
      pos.push(s.hb * side, s.gy, s.z, (s.hb - SIDE) * side, s.gy, s.z);
    }
    for (let i = 0; i < ns; i++) { const a = i * 2; if (side > 0) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    model.add(new THREE.Mesh(g, M.teak));
    model.add(sideWall(COCK0, COCK1, SIDE, (s) => s.gy, 0.3, side, M.gel));
  }
  // підлога кокпіту
  const floor = deckStrip(COCK0, COCK1, SIDE, () => 0.3, M.teak, 8, 16, 2.5);
  model.add(floor);
  // передня перегородка кокпіту
  {
    const s = station(COCK1);
    const w = (s.hb - SIDE) * 2;
    const g = new THREE.PlaneGeometry(w, s.gy + 0.05 - 0.3);
    const m = new THREE.Mesh(g, M.gel);
    m.position.set(0, (s.gy + 0.05 + 0.3) / 2, s.z);
    m.rotation.y = Math.PI;
    model.add(m);
  }
  // кормова палуба / сонячний майданчик
  model.add(deckStrip(0.0, COCK0, 0.0, (s) => s.gy - 0.02, M.gel, 10, 4));
  {
    const s = station(COCK0);
    const g = new THREE.PlaneGeometry((s.hb - SIDE) * 2, s.gy - 0.3);
    const m = new THREE.Mesh(g, M.gel);
    m.position.set(0, (s.gy + 0.3) / 2, s.z);
    model.add(m);
  }
  // платформа для плавання
  {
    const g = new RoundedBoxGeometry(2.5, 0.09, 0.6, 2, 0.03);
    const m = new THREE.Mesh(g, M.teak);
    m.position.set(0, 0.22, Z0 - 0.28);
    model.add(m);
  }

  // лобове скло
  {
    const t = 0.535;
    const s = station(t);
    const pos = [], idx = [];
    const n = 24;
    const baseY = s.gy + 0.08, h = 0.5;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * 2 - 1;
      const ang = a * Math.PI * 0.42;
      const x = Math.sin(ang) * (s.hb - 0.05);
      const z = s.z + Math.cos(ang) * 0.75 - 0.75 + 0.1;
      pos.push(x, baseY, z, x * 0.93, baseY + h, z - 0.32);
    }
    for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const glass = new THREE.Mesh(g, M.glass);
    glass.renderOrder = 5;
    model.add(glass);
    const topPts = [];
    for (let i = 0; i <= n; i++) topPts.push(new THREE.Vector3(pos[i * 6 + 3], pos[i * 6 + 4], pos[i * 6 + 5]));
    const frame = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(topPts), 40, 0.025, 8), M.chrome);
    model.add(frame);
    const botPts = [];
    for (let i = 0; i <= n; i++) botPts.push(new THREE.Vector3(pos[i * 6], pos[i * 6 + 1], pos[i * 6 + 2]));
    model.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(botPts), 40, 0.03, 8), M.black));
  }

  // носові релінги
  for (const side of [1, -1]) {
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const t = 0.6 + 0.37 * (i / 12);
      const s = station(t);
      pts.push(new THREE.Vector3((s.hb - 0.1) * side, s.gy + 0.38, s.z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    model.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.022, 8), M.chrome));
    for (let i = 0; i <= 4; i++) {
      const p = curve.getPoint(i / 4);
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.38, 8), M.chrome);
      st.position.set(p.x, p.y - 0.19, p.z);
      model.add(st);
    }
  }

  // пульт керування
  const helm = new THREE.Group();
  {
    const s = station(0.45);
    const cons = new THREE.Mesh(new RoundedBoxGeometry(0.85, 0.85, 0.55, 3, 0.08), M.gel);
    cons.position.set(-0.55, 0.3 + 0.42, s.z);
    helm.add(cons);
    const dash = new THREE.Mesh(new RoundedBoxGeometry(0.8, 0.06, 0.42, 2, 0.02), M.dash);
    dash.position.set(-0.55, 0.3 + 0.86, s.z - 0.02);
    dash.rotation.x = -0.35;
    helm.add(dash);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.18), M.screen);
    scr.position.set(-0.42, 0.3 + 0.895, s.z - 0.04);
    scr.rotation.x = -Math.PI / 2 + 0.75;
    scr.rotation.order = 'YXZ';
    scr.rotation.y = Math.PI;
    helm.add(scr);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.022, 10, 32), M.black);
    wheel.position.set(-0.7, 0.3 + 0.98, s.z - 0.24);
    wheel.rotation.x = -0.5;
    helm.add(wheel);
    helm.userData.wheel = wheel;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.05, 12), M.chrome);
    hub.position.copy(wheel.position); hub.rotation.x = Math.PI / 2 - 0.5;
    helm.add(hub);
    const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 8), M.chrome);
    lever.position.set(-0.3, 0.3 + 1.0, s.z - 0.05); lever.rotation.x = 0.4;
    helm.add(lever);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), M.red);
    knob.position.set(-0.3, 0.3 + 1.1, s.z - 0.0);
    helm.add(knob);
  }
  model.add(helm);

  // сидіння
  function seat(x, z, w) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new RoundedBoxGeometry(w, 0.2, 0.62, 3, 0.07), M.redLeather);
    base.position.set(0, 0.62, 0);
    const back = new THREE.Mesh(new RoundedBoxGeometry(w, 0.55, 0.16, 3, 0.07), M.leather);
    back.position.set(0, 0.95, -0.3); back.rotation.x = -0.18;
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 0.32, 12), M.chrome);
    ped.position.set(0, 0.45, 0);
    g.add(base, back, ped);
    g.position.set(x, 0, z);
    return g;
  }
  {
    const s = station(0.34);
    model.add(seat(-0.55, s.z, 0.62), seat(0.55, s.z, 0.62));
    const s2 = station(0.13);
    const bench = new THREE.Group();
    const bb = new THREE.Mesh(new RoundedBoxGeometry(2.1, 0.38, 0.62, 3, 0.08), M.gel);
    bb.position.set(0, 0.49, 0);
    const cush = new THREE.Mesh(new RoundedBoxGeometry(2.0, 0.14, 0.58, 3, 0.06), M.redLeather);
    cush.position.set(0, 0.74, 0.02);
    const back = new THREE.Mesh(new RoundedBoxGeometry(2.0, 0.42, 0.16, 3, 0.07), M.leather);
    back.position.set(0, 0.98, -0.26); back.rotation.x = -0.2;
    bench.add(bb, cush, back);
    bench.position.z = s2.z;
    model.add(bench);
  }

  // двигуни
  const engines = [];
  for (const x of [0.48, -0.48]) {
    const e = new THREE.Group();
    const cowl = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.42, 8, 24), M.engine);
    cowl.scale.set(1, 1, 1.35);
    cowl.position.set(0, 1.28, -0.1);
    const mid = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.5, 0.42, 2, 0.06), M.black);
    mid.position.set(0, 0.78, -0.05);
    const leg = new THREE.Mesh(new RoundedBoxGeometry(0.16, 1.2, 0.34, 2, 0.05), M.black);
    leg.position.set(0, 0.0, -0.05);
    const plate = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.03, 0.5, 1, 0.01), M.black);
    plate.position.set(0, 0.25, -0.1);
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.012, 6, 32), M.red);
    stripe.rotation.x = Math.PI / 2; stripe.scale.set(1, 1.35, 1); stripe.position.set(0, 1.08, -0.1);
    e.add(cowl, mid, leg, plate, stripe);
    e.position.set(x * 0.92, 0.12, Z0 - 0.05);
    e.scale.setScalar(0.82);
    model.add(e);
    engines.push(e);
  }

  // ходові вогні
  const navMat = (c) => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: c, emissiveIntensity: 0.3 });
  const lights = {};
  {
    const s = station(0.86);
    const red = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), navMat(0xff1010));
    red.position.set(s.hb - 0.06, s.gy + 0.08, s.z);
    const green = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), navMat(0x10ff40));
    green.position.set(-(s.hb - 0.06), s.gy + 0.08, s.z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 8), M.chrome);
    const s0 = station(0.03);
    pole.position.set(0, s0.gy + 0.55, s0.z);
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), navMat(0xfff2d8));
    white.position.set(0, s0.gy + 1.12, s0.z);
    model.add(red, green, pole, white);
    lights.red = red; lights.green = green; lights.white = white;
  }

  // прожектор
  const spot = new THREE.SpotLight(0xfff1dc, 0, 140, 0.42, 0.45, 1.4);
  {
    const s = station(0.985);
    spot.position.set(0, s.gy + 0.16, s.z + 0.12);
    spot.target.position.set(0, -2.2, s.z + 20);
    model.add(spot, spot.target);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.14, 12), M.chrome);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.copy(spot.position);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.07, 16), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff1dc, emissiveIntensity: 0 }));
    lens.position.copy(spot.position).add(new THREE.Vector3(0, 0, 0.075));
    model.add(lamp, lens);
    lights.lens = lens;
  }

  // маска води: не дає поверхні моря «залитися» у кокпіт
  {
    const ns = 40;
    const pos = [], idx = [];
    for (let i = 0; i <= ns; i++) {
      const t = i / ns;
      const s = station(t);
      pos.push(s.hb - 0.02, s.gy - 0.04, s.z, -(s.hb - 0.02), s.gy - 0.04, s.z);
    }
    for (let i = 0; i < ns; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const mask = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
    mask.renderOrder = 1;
    model.add(mask);
  }

  model.traverse((o) => {
    if (o.isMesh && o.material !== M.glass && o.renderOrder !== 1) { o.castShadow = true; o.receiveShadow = true; }
  });

  return { root, model, engines, helm, lights, spot, materials: M };
}

// ---------------------- Фізика ----------------------
const _v = new THREE.Vector3();

export class BoatPhysics {
  constructor(waves) {
    this.waves = waves;
    this.pos = new THREE.Vector3(0, 0, 0);
    this.vel = new THREE.Vector3();
    this.vy = 0;
    this.yaw = 0; this.yawRate = 0;
    this.pitch = 0; this.pitchVel = 0;
    this.roll = 0; this.rollVel = 0;
    this.inWater = true;
    this.airTime = 0;
    this.lastAir = 0;
    this.speed = 0;
    this.fwdSpeed = 0;
    this.prevH = 0;
    this.surfVy = 0;
    this.submersion = 0;
    this.steerVis = 0;
    this.boosting = false;
    this.events = [];
    this.throttle = 0;
    this.slip = 0;
    this.boostMul = 1;
  }

  reset(x = 0, z = 0, yaw = 0) {
    this.pos.set(x, this.waves.height(x, z), z);
    this.vel.set(0, 0, 0); this.vy = 0;
    this.yaw = yaw; this.yawRate = 0;
    this.pitch = 0; this.pitchVel = 0; this.roll = 0; this.rollVel = 0;
    this.inWater = true; this.airTime = 0;
    this.prevH = this.pos.y;
  }

  forward(out = new THREE.Vector3()) { return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  right(out = new THREE.Vector3()) { return out.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw)); }

  sampleWater() {
    const w = this.waves, c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const px = this.pos.x, pz = this.pos.z;
    const at = (lx, lz) => w.height(px + lx * c + lz * s, pz - lx * s + lz * c);
    const hb = at(0, 3.4), hs = at(0, -3.4), hp = at(1.25, 0), hr = at(-1.25, 0), hc = at(0, 0);
    return { hb, hs, hp, hr, hc: (hb + hs + hp + hr + hc * 2) / 6 };
  }

  step(dt, input) {
    const g = 9.81;
    const fwd = this.forward(_v);
    const fx = fwd.x, fz = fwd.z;
    let vF = this.vel.x * fx + this.vel.z * fz;
    let vL = this.vel.x * fz - this.vel.z * fx;

    const W = this.sampleWater();
    const surfVy = (W.hc - this.prevH) / dt;
    this.prevH = W.hc;
    this.surfVy = this.surfVy + (surfVy - this.surfVy) * Math.min(1, dt * 20);
    const planing = Math.min(1, Math.max(0, (Math.abs(vF) - 6) / 14));
    const sub = W.hc + 0.1 * planing - this.pos.y;
    this.submersion = sub;
    const contact = sub > -0.18;
    const wasIn = this.inWater;
    this.inWater = contact;

    // тяга
    this.throttle = input.throttle;
    const boost = input.boost && contact && input.throttle > 0;
    this.boosting = !!input.boost && input.throttle > 0;
    const thrustMul = boost ? 1.55 : 1;
    let ax = 0;
    if (contact) {
      if (input.throttle > 0) ax += input.throttle * 11 * thrustMul;
      else if (input.throttle < 0) ax += vF > 1 ? input.throttle * 12 : input.throttle * 5;
      ax -= 0.0072 * vF * Math.abs(vF) + 0.16 * vF;
      ax += (input.throttle === 0 ? -0.25 * vF : 0);
    } else {
      ax -= 0.002 * vF * Math.abs(vF);
    }
    vF += ax * dt;
    if (vF < -7) vF = -7;

    // бокове зчеплення та дрейф
    const grip = contact ? 3.4 - 1.6 * Math.abs(input.steer) * Math.min(1, Math.abs(vF) / 25) : 0.05;
    vL *= Math.exp(-grip * dt);
    this.slip = vL;

    // поворот
    const sp = Math.abs(vF);
    const turnF = Math.min(1, sp / 7) * (1 - 0.3 * Math.min(1, Math.max(0, (sp - 18) / 20)));
    const dir = vF >= -0.5 ? 1 : -1;
    const targetYawRate = -input.steer * 1.25 * turnF * dir * (contact ? 1 : 0.25);
    this.yawRate += (targetYawRate - this.yawRate) * Math.min(1, dt * (contact ? 4.5 : 1.0));
    this.yaw += this.yawRate * dt;
    this.steerVis += (input.steer - this.steerVis) * Math.min(1, dt * 8);

    // назад у світові координати
    const nf = this.forward(_v);
    this.vel.x = nf.x * vF + nf.z * vL;
    this.vel.z = nf.z * vF - nf.x * vL;

    // схил хвилі штовхає катер
    if (contact) {
      const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
      const dhF = (W.hb - W.hs) / 6.8, dhR = (W.hp - W.hr) / 2.5;
      const slx = dhF * s + dhR * c, slz = dhF * c - dhR * s;
      this.vel.x -= slx * g * 0.35 * dt;
      this.vel.z -= slz * g * 0.35 * dt;
    }

    // вертикаль: плавучість
    let ay = -g;
    if (contact) {
      const k = 62;
      ay += Math.max(0, g + k * sub) - 7.5 * (this.vy - this.surfVy);
    }
    this.vy += ay * dt;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.pos.y += this.vy * dt;

    // приземлення / політ
    if (!contact) this.airTime += dt;
    if (contact && !wasIn) {
      const impact = this.surfVy - this.vy;
      if (this.airTime > 0.25) this.events.push({ type: 'land', air: this.airTime, impact, pitchErr: Math.abs(this.pitch - Math.atan2(W.hb - W.hs, 6.8)) });
      else if (impact > 3) this.events.push({ type: 'slam', impact });
      this.lastAir = this.airTime;
      this.airTime = 0;
      if (impact > 4) {
        const loss = Math.min(0.25, (impact - 4) * 0.02);
        this.vel.multiplyScalar(1 - loss);
      }
    }
    if (contact) this.airTime = 0;

    // тангаж і крен
    if (contact) {
      const pT = Math.atan2(W.hb - W.hs, 6.8) + 0.055 * planing * (1 - 0.4 * Math.min(1, sp / 32)) + (boost ? 0.02 : 0);
      const rT = Math.atan2(W.hp - W.hr, 2.5) + input.steer * 0.2 * turnF * dir;
      this.pitchVel += (45 * (pT - this.pitch) - 8.5 * this.pitchVel) * dt;
      this.rollVel += (38 * (rT - this.roll) - 7 * this.rollVel) * dt;
    } else {
      this.pitchVel += (-0.55 - 0.35 * this.pitchVel) * dt;
      this.rollVel += (-0.6 * this.roll - 0.5 * this.rollVel) * dt;
    }
    this.pitch += this.pitchVel * dt;
    this.roll += this.rollVel * dt;
    this.pitch = Math.max(-0.7, Math.min(0.7, this.pitch));
    this.roll = Math.max(-0.6, Math.min(0.6, this.roll));

    this.speed = Math.hypot(this.vel.x, this.vel.z);
    this.fwdSpeed = vF;
  }

  apply(obj) {
    obj.position.copy(this.pos);
    obj.rotation.order = 'YXZ';
    obj.rotation.set(-this.pitch, this.yaw, this.roll);
  }
}
