// Світ: острови з пальмами й маяками, скелі, перегонові буї-ворота, банки Misha's Cola, чайки.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCanLabel, makeBuoyTexture } from './textures.js';

// ---------- шум ----------
function hash2(x, z, s = 0) {
  let h = (x * 374761393 + z * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, z, s = 0) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi, s), b = hash2(xi + 1, zi, s), c = hash2(xi, zi + 1, s), d = hash2(xi + 1, zi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, s = 0, oct = 4) { let t = 0, a = 0.5; for (let i = 0; i < oct; i++) { t += a * vnoise(x, z, s + i * 13); x *= 2.02; z *= 2.02; a *= 0.5; } return t; }
function mulberry(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const ISLAND_CELL = 1150;
const ROCK_CELL = 240;
const START_CLEAR = 260;

// ---------- геометрія ----------
function islandGeometry(desc) {
  const { R, H, seed } = desc;
  const rnd = mulberry(seed);
  const NR = 34, NS = 96;
  const harm = [];
  for (let i = 1; i <= 6; i++) harm.push([i, rnd() * Math.PI * 2, (0.16 / i) * (0.5 + rnd())]);
  const coast = (th) => { let s = 1; for (const [k, ph, a] of harm) s += Math.sin(th * k + ph) * a; return s; };
  const peakX = (rnd() - 0.5) * R * 0.5, peakZ = (rnd() - 0.5) * R * 0.5;
  const pos = [], col = [];
  const heightAt = (x, z) => {
    const th = Math.atan2(z, x);
    const edge = R * coast(th);
    const r = Math.hypot(x, z);
    const s = r / edge;
    const dp = Math.hypot(x - peakX, z - peakZ) / (R * 0.9);
    const n = fbm(x * 0.012 + seed, z * 0.012, seed, 5);
    let h;
    if (s < 0.82) {
      const m = Math.pow(Math.max(0, 1 - dp), 1.5) * H * (0.6 + 0.8 * n);
      const hill = Math.pow(Math.max(0, (0.82 - s) / 0.82), 0.9) * (3 + H * 0.12 * n);
      h = 2.1 + Math.max(m, hill) + (fbm(x * 0.06, z * 0.06, seed + 5, 3) - 0.5) * 2.5 * Math.min(1, (0.82 - s) * 4);
    } else if (s < 1.0) {
      h = 2.1 - ((s - 0.82) / 0.18) * 2.6;
    } else h = -0.5 - (s - 1.0) * 40;
    return Math.max(h, -14);
  };
  pos.push(peakX * 0, heightAt(0, 0), 0);
  for (let i = 1; i <= NR; i++) {
    const rr = Math.pow(i / NR, 0.85) * 1.32;
    for (let j = 0; j < NS; j++) {
      const th = (j / NS) * Math.PI * 2;
      const edge = R * coast(th);
      const x = Math.cos(th) * rr * edge, z = Math.sin(th) * rr * edge;
      pos.push(x, heightAt(x, z), z);
    }
  }
  const idx = [];
  for (let j = 0; j < NS; j++) idx.push(0, 1 + ((j + 1) % NS), 1 + j);
  for (let i = 0; i < NR - 1; i++) for (let j = 0; j < NS; j++) {
    const a = 1 + i * NS + j, b = 1 + i * NS + ((j + 1) % NS), c = a + NS, d = b + NS;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nrm = g.attributes.normal.array;
  const sand = [0.78, 0.68, 0.5], wet = [0.42, 0.36, 0.27], grass = [0.16, 0.30, 0.09], grass2 = [0.28, 0.38, 0.12], rock = [0.34, 0.31, 0.28], under = [0.25, 0.32, 0.3];
  for (let i = 0; i < pos.length / 3; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const ny = nrm[i * 3 + 1];
    const n = fbm(x * 0.05, z * 0.05, seed + 9, 3);
    let c;
    if (y < 0) c = mixc(wet, under, Math.min(1, -y / 4));
    else if (y < 0.7) c = mixc(wet, sand, y / 0.7);
    else if (y < 2.4 + n * 1.5) c = sand;
    else {
      const g2 = mixc(grass, grass2, n);
      c = ny < 0.72 ? mixc(rock, g2, Math.max(0, (ny - 0.55) / 0.17)) : g2;
      if (y > H * 0.75 + 4) c = mixc(c, rock, 0.6);
    }
    const v = 0.88 + n * 0.24;
    col.push(c[0] * v, c[1] * v, c[2] * v);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.userData.heightAt = heightAt;
  return g;
}
function mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

function vnoise3(x, y, z, s = 0) {
  const zi = Math.floor(z), zf = z - zi, w = zf * zf * (3 - 2 * zf);
  const a = vnoise(x + zi * 17.31, y + zi * 9.71, s), b = vnoise(x + (zi + 1) * 17.31, y + (zi + 1) * 9.71, s);
  return a + (b - a) * w;
}
function fbm3d(x, y, z, s, oct = 5) { let t = 0, a = 0.5; for (let i = 0; i < oct; i++) { t += a * vnoise3(x, y, z, s + i * 7); x *= 2.03; y *= 2.03; z *= 2.03; a *= 0.5; } return t; }

// Скеля: «морський стовп» (варіанти 0–2) або валун (3–5), гранована, з шарами породи.
function rockGeometry(seed) {
  const rnd = mulberry(seed * 7 + 1);
  const stack = seed <= 3;
  let g;
  if (stack) {
    g = new THREE.CylinderGeometry(0.78, 1.05, 1, 18, 14, false);
    g.translate(0, 0.5, 0);
  } else {
    g = new THREE.IcosahedronGeometry(1, 3);
  }
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const sx = 0.8 + rnd() * 0.45, sz = 0.8 + rnd() * 0.45;
  const lean = (rnd() - 0.5) * 0.25;
  const topCut = 0.75 + rnd() * 0.2;
  // спільні вершини (однакові позиції) мають зміщуватися однаково — шум залежить лише від позиції
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    if (stack) {
      const y = v.y;
      const ang = Math.atan2(v.z, v.x);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const n = fbm3d(ca * 1.6 + seed, sa * 1.6, y * 2.4, seed, 5);
      const strata = Math.abs(Math.sin(y * 13 + n * 5)) * 0.08;
      const r = Math.hypot(v.x, v.z);
      let rr = r * (0.62 + n * 0.75 - strata) * (1 - Math.pow(Math.max(0, y - topCut) / (1 - topCut + 1e-3), 2) * 0.55);
      if (y > 0.97) rr *= 0.55 + n * 0.4;
      v.x = ca * rr * sx + lean * y; v.z = sa * rr * sz;
      v.y = y * (0.92 + (fbm3d(ca * 3, sa * 3, 1, seed + 2, 3) - 0.5) * (y > 0.97 ? 0.35 : 0.04));
    } else {
      const n = fbm3d(v.x * 1.8 + seed, v.y * 1.8, v.z * 1.8, seed, 5);
      const r = 0.62 + n * 0.8;
      v.multiplyScalar(r);
      v.x *= sx * 1.2; v.z *= sz * 1.2;
      v.y = v.y < -0.1 ? v.y * 0.3 - 0.07 : v.y * 0.7;
      v.y = (v.y + 0.37) * 1.0;
    }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  if (g.index) g = g.toNonIndexed();
  g.computeVertexNormals();
  const pp = g.attributes.position, nr = g.attributes.normal;
  const col = [];
  for (let i = 0; i < pp.count; i++) {
    const x = pp.getX(i), y = pp.getY(i), z = pp.getZ(i), ny = nr.getY(i);
    const n = fbm(x * 5 + y * 2, z * 5 - y * 3, seed + 3, 3);
    const band = Math.sin(y * 22 + n * 6) * 0.5 + 0.5;
    let c = mixc([0.27, 0.25, 0.23], [0.47, 0.42, 0.36], n * 0.7 + band * 0.3);
    if (y < 0.12) c = mixc([0.06, 0.06, 0.055], c, Math.max(0, y / 0.12));
    if (ny > 0.7 && y > 0.6) c = mixc(c, [0.78, 0.76, 0.7], 0.55);
    else if (ny > 0.45 && n > 0.52) c = mixc(c, [0.2, 0.27, 0.11], 0.5);
    col.push(c[0], c[1], c[2]);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

function palmGeometries() {
  // стовбур
  const trunk = new THREE.CylinderGeometry(0.16, 0.26, 9, 8, 18, false);
  trunk.translate(0, 4.5, 0);
  const p = trunk.attributes.position;
  const tc = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const t = y / 9;
    p.setX(i, p.getX(i) + t * t * 2.2);
    const ring = 0.85 + 0.15 * Math.sin(y * 9);
    tc.push(0.36 * ring, 0.27 * ring, 0.18 * ring);
  }
  trunk.setAttribute('color', new THREE.Float32BufferAttribute(tc, 3));
  trunk.computeVertexNormals();
  // крона
  const fronds = [];
  const top = new THREE.Vector3(2.2, 9, 0);
  for (let f = 0; f < 9; f++) {
    const ang = (f / 9) * Math.PI * 2 + (f % 2) * 0.2;
    const droop = 0.8 + (f % 3) * 0.35;
    const dir = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const pos = [], col = [], idx = [];
    const N = 12;
    for (let i = 0; i <= N; i++) {
      const l = i / N;
      const c = top.clone().addScaledVector(dir, l * 3.6);
      c.y += Math.sin(l * Math.PI * 0.6) * 0.9 - l * l * 2.2 * droop;
      const w = Math.sin(Math.min(1, l * 1.15) * Math.PI) * 0.62 + 0.03;
      const fold = 0.2 * w;
      const a = c.clone().addScaledVector(side, w); a.y -= fold;
      const b = c.clone().addScaledVector(side, -w); b.y -= fold;
      pos.push(a.x, a.y, a.z, c.x, c.y + 0.05, c.z, b.x, b.y, b.z);
      const gcol = [0.1 + l * 0.08, 0.26 + l * 0.06, 0.06];
      col.push(...gcol, ...gcol.map((x) => x * 1.2), ...gcol);
    }
    for (let i = 0; i < N; i++) {
      const a = i * 3;
      idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    fronds.push(g);
  }
  const crown = mergeGeometries(fronds);
  // кокоси
  const nut = new THREE.SphereGeometry(0.22, 8, 6);
  const nuts = [];
  for (let i = 0; i < 4; i++) {
    const n = nut.clone();
    n.translate(top.x + Math.cos(i * 1.7) * 0.3, top.y - 0.35, top.z + Math.sin(i * 1.7) * 0.3);
    const c = []; for (let k = 0; k < n.attributes.position.count; k++) c.push(0.25, 0.18, 0.08);
    n.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    n.deleteAttribute('uv');
    nuts.push(n);
  }
  trunk.deleteAttribute('uv');
  const trunkAll = mergeGeometries([trunk, ...nuts]);
  return { trunk: trunkAll, crown };
}

function buoyGeometry() {
  const pts = [
    [0.0, -1.4], [0.45, -1.35], [0.62, -0.9], [0.74, -0.2], [0.75, 0.25], [0.72, 0.8], [0.64, 1.7], [0.52, 2.6], [0.4, 3.3], [0.27, 3.75], [0.12, 3.95], [0.0, 4.0],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, 36);
  return g;
}

function canGeometries() {
  const body = new THREE.CylinderGeometry(0.42, 0.42, 1.1, 40, 1, true);
  const rimPts = [[0.0, 0.62], [0.3, 0.62], [0.33, 0.66], [0.37, 0.64], [0.4, 0.58], [0.42, 0.55]].map(([r, y]) => new THREE.Vector2(r, y));
  const top = new THREE.LatheGeometry(rimPts, 40);
  const bot = top.clone(); bot.scale(1, -1, 1);
  const metal = mergeGeometries([top, bot]);
  return { body, metal };
}

function beamMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 1 } },
    vertexShader: /* glsl */`
      varying float vY; varying vec3 vN; varying vec3 vV;
      void main(){ vY = uv.y; vec4 wp = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uOpacity; varying float vY; varying vec3 vN; varying vec3 vV;
      void main(){ float e = pow(abs(dot(normalize(vN), vV)), 1.5); float a = pow(1.0 - vY, 2.2) * e * uOpacity; gl_FragColor = vec4(uColor * a, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

function glowSpriteMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 1 } },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); vec2 sc = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz)); mv.xy += position.xy * sc; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv; void main(){ vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = exp(-r * r * 5.0) + exp(-r * 12.0) * 0.6; float star = max(0.0, 1.0 - abs(p.x) * 40.0) * max(0.0, 1.0 - abs(p.y) * 2.0) + max(0.0, 1.0 - abs(p.y) * 40.0) * max(0.0, 1.0 - abs(p.x) * 2.0); a += star * 0.5; gl_FragColor = vec4(uColor * a * uOpacity, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

// ---------- Світ ----------
export class World {
  constructor(renderer, scene, waves, env) {
    this.renderer = renderer;
    this.scene = scene;
    this.waves = waves;
    this.env = env;
    this.root = new THREE.Group();
    scene.add(this.root);

    this.islandMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
    this.rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, flatShading: true });
    this.islands = new Map();
    this.rocks = new Map();

    // скелі — інстансовані варіанти
    this.rockVariants = [];
    for (let i = 0; i < 6; i++) {
      const im = new THREE.InstancedMesh(rockGeometry(i + 1), this.rockMat, 96);
      im.count = 0; im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      this.root.add(im);
      this.rockVariants.push(im);
    }
    // пальми
    const pg = palmGeometries();
    this.palmTrunk = new THREE.InstancedMesh(pg.trunk, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), 900);
    this.palmCrown = new THREE.InstancedMesh(pg.crown, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }), 900);
    for (const m of [this.palmTrunk, this.palmCrown]) { m.count = 0; m.castShadow = true; m.frustumCulled = false; this.root.add(m); }
    this._palmDirty = true;
    this._rockDirty = true;

    // буї та банки
    this.buoyGeo = buoyGeometry();
    this.buoyMat = new THREE.MeshPhysicalMaterial({ map: makeBuoyTexture(renderer), roughness: 0.35, clearcoat: 0.6 });
    this.buoyLampMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffe2b0, emissiveIntensity: 2 });
    this.beamGeo = new THREE.CylinderGeometry(2.6, 0.9, 260, 24, 1, true);
    this.beamGeo.translate(0, 130, 0);
    const cg = canGeometries();
    this.canBody = cg.body; this.canMetal = cg.metal;
    this.canMat = new THREE.MeshPhysicalMaterial({ map: makeCanLabel(renderer, false), metalness: 0.55, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05 });
    this.goldMat = new THREE.MeshPhysicalMaterial({ map: makeCanLabel(renderer, true), metalness: 0.9, roughness: 0.18, clearcoat: 1 });
    this.metalMat = new THREE.MeshStandardMaterial({ color: 0xdedede, metalness: 1, roughness: 0.18 });
    this.glowGeo = new THREE.PlaneGeometry(1, 1);

    this.gates = [];
    this.cans = [];
    this.lighthouses = [];
    this._cellTimer = 0;
    this._tmpM = new THREE.Matrix4();
    this._tmpQ = new THREE.Quaternion();
    this._tmpS = new THREE.Vector3();
    this._tmpP = new THREE.Vector3();

    this._buildBirds();
  }

  // ---- детерміновані описи комірок ----
  islandIn(cx, cz) {
    if (cx === 0 && cz === 0) return { x: -420, z: 560, R: 125, H: 38, seed: 4242, lighthouse: true, key: '0,0' };
    if (cx === -1 && cz === 0) return null;
    const r = hash2(cx, cz, 101);
    if (r > 0.6) return null;
    const x = (cx + 0.2 + hash2(cx, cz, 102) * 0.6) * ISLAND_CELL;
    const z = (cz + 0.2 + hash2(cx, cz, 103) * 0.6) * ISLAND_CELL;
    if (Math.hypot(x, z) < START_CLEAR + 250) return null;
    const R = 70 + hash2(cx, cz, 104) * 150;
    return { x, z, R, H: 18 + hash2(cx, cz, 105) * 55, seed: (cx * 7919 + cz * 104729) & 0xffff, lighthouse: hash2(cx, cz, 106) < 0.4, key: cx + ',' + cz };
  }
  rocksIn(cx, cz) {
    const out = [];
    const n = hash2(cx, cz, 201) < 0.55 ? (hash2(cx, cz, 202) < 0.35 ? 2 : 1) : 0;
    for (let i = 0; i < n; i++) {
      const x = (cx + 0.1 + hash2(cx, cz, 203 + i) * 0.8) * ROCK_CELL;
      const z = (cz + 0.1 + hash2(cx, cz, 213 + i) * 0.8) * ROCK_CELL;
      if (Math.hypot(x, z) < START_CLEAR) continue;
      const r = 3 + hash2(cx, cz, 223 + i) * 7;
      const h = r * (0.8 + hash2(cx, cz, 233 + i) * 2.2);
      out.push({ x, z, r, h, v: Math.floor(hash2(cx, cz, 243 + i) * 6), rot: hash2(cx, cz, 253 + i) * 6.28 });
    }
    return out;
  }
  // мінімальна відстань від точки до перешкод (для генерації траси)
  clearance(x, z) {
    let best = 1e9;
    const ic = Math.floor(x / ISLAND_CELL), jc = Math.floor(z / ISLAND_CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const isl = this.islandIn(ic + a, jc + b);
      if (isl) best = Math.min(best, Math.hypot(x - isl.x, z - isl.z) - isl.R * 1.35);
    }
    const rc = Math.floor(x / ROCK_CELL), rz = Math.floor(z / ROCK_CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const r of this.rocksIn(rc + a, rz + b)) best = Math.min(best, Math.hypot(x - r.x, z - r.z) - r.r);
    return best;
  }

  _buildIsland(desc) {
    const grp = new THREE.Group();
    const geo = islandGeometry(desc);
    const mesh = new THREE.Mesh(geo, this.islandMat);
    mesh.receiveShadow = true; mesh.castShadow = true;
    grp.add(mesh);
    grp.position.set(desc.x, 0, desc.z);
    const heightAt = geo.userData.heightAt;
    desc.heightAt = heightAt;
    const rnd = mulberry(desc.seed + 77);
    desc.palms = [];
    let tries = 0;
    while (desc.palms.length < 26 && tries++ < 400) {
      const a = rnd() * Math.PI * 2, rr = desc.R * (0.45 + rnd() * 0.5);
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      const h = heightAt(x, z);
      if (h > 1.6 && h < 9 + rnd() * 8) desc.palms.push({ x: x + desc.x, y: h - 0.2, z: z + desc.z, s: 0.75 + rnd() * 0.5, r: rnd() * 6.28 });
    }
    desc.shoreRocks = [];
    for (let i = 0; i < 5; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = desc.R * (1.05 + rnd() * 0.25);
      desc.shoreRocks.push({ x: desc.x + Math.cos(a) * rr, z: desc.z + Math.sin(a) * rr, r: 2 + rnd() * 4, h: 3 + rnd() * 6, v: Math.floor(rnd() * 6), rot: rnd() * 6.28 });
    }
    if (desc.lighthouse) {
      // маяк на березі, повернутий до відкритого моря
      let best = null;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        for (let rr = desc.R * 0.9; rr > desc.R * 0.3; rr -= 4) {
          const h = heightAt(Math.cos(a) * rr, Math.sin(a) * rr);
          if (h > 4) { if (!best || h < best.h) best = { a, rr, h }; break; }
        }
      }
      if (best) {
        const lh = this._buildLighthouse();
        lh.position.set(Math.cos(best.a) * best.rr, best.h - 0.5, Math.sin(best.a) * best.rr);
        grp.add(lh);
        desc.lh = lh;
        this.lighthouses.push(lh);
      }
    }
    this.root.add(grp);
    desc.group = grp;
    return desc;
  }

  _buildLighthouse() {
    const g = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.6 });
    const red = new THREE.MeshStandardMaterial({ color: 0xb5000e, roughness: 0.5 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.5, metalness: 0.5 });
    for (let i = 0; i < 6; i++) {
      const y0 = i * 3.4, r0 = 2.6 - i * 0.22, r1 = 2.6 - (i + 1) * 0.22;
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, 3.4, 28), i % 2 ? red : white);
      seg.position.y = y0 + 1.7; seg.castShadow = true; seg.receiveShadow = true;
      g.add(seg);
    }
    const H = 20.4;
    const gal = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.3, 28), dark); gal.position.y = H + 0.15; g.add(gal);
    const rail = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.04, 6, 32), dark); rail.rotation.x = Math.PI / 2; rail.position.y = H + 1.0; g.add(rail);
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffd9a0, emissiveIntensity: 0.2 });
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 1.8, 20), lampMat); lamp.position.y = H + 1.2; g.add(lamp);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1.25, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), red); dome.position.y = H + 2.1; g.add(dome);
    const house = new THREE.Mesh(new THREE.BoxGeometry(6, 3.2, 4.5), white); house.position.set(4.5, 1.6, 0); house.castShadow = true; g.add(house);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 3.9, 2.2, 4, 1), red); roof.position.set(4.5, 4.3, 0); roof.rotation.y = Math.PI / 4; roof.scale.set(1.1, 1, 0.82); g.add(roof);
    // промені
    const beamGeo = new THREE.CylinderGeometry(16, 0.6, 340, 20, 1, true);
    beamGeo.translate(0, 170, 0);
    beamGeo.rotateZ(-Math.PI / 2);
    const bm = beamMaterial(0xffe6b0);
    const beams = new THREE.Group();
    const b1 = new THREE.Mesh(beamGeo, bm), b2 = new THREE.Mesh(beamGeo, bm);
    b2.rotation.y = Math.PI;
    b1.rotation.z = -0.03; b2.rotation.z = -0.03;
    beams.add(b1, b2);
    beams.position.y = H + 1.2;
    g.add(beams);
    g.userData = { beams, beamMat: bm, lampMat, lampY: H + 1.2 };
    return g;
  }

  _buildBirds() {
    const body = new THREE.ConeGeometry(0.12, 0.7, 6); body.rotateX(Math.PI / 2);
    const wing = new THREE.BufferGeometry();
    wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.15, 0.9, 0.05, -0.05, 0, 0, -0.2, 0.9, 0.05, -0.05, 1.4, -0.05, -0.25, 0, 0, -0.2], 3));
    wing.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.8, side: THREE.DoubleSide });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.8, side: THREE.DoubleSide });
    this.birds = [];
    this.birdGroup = new THREE.Group();
    for (let i = 0; i < 9; i++) {
      const b = new THREE.Group();
      b.add(new THREE.Mesh(body, mat));
      const l = new THREE.Mesh(wing, i % 3 ? mat : dark), r = new THREE.Mesh(wing, i % 3 ? mat : dark);
      r.scale.x = -1;
      b.add(l, r);
      b.userData = { l, r, ph: Math.random() * 6, rad: 30 + Math.random() * 40, h: 18 + Math.random() * 16, sp: 0.18 + Math.random() * 0.12, off: Math.random() * 6.28 };
      this.birdGroup.add(b);
      this.birds.push(b);
    }
    this.birdCenter = new THREE.Vector3(-200, 0, 300);
    this.scene.add(this.birdGroup);
  }

  // ---- оновлення наявних комірок навколо гравця ----
  updateCells(px, pz) {
    const need = new Set();
    const ic = Math.floor(px / ISLAND_CELL), jc = Math.floor(pz / ISLAND_CELL);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const d = this.islandIn(ic + a, jc + b);
      if (!d || Math.hypot(d.x - px, d.z - pz) > 3200) continue;
      need.add(d.key);
      if (!this.islands.has(d.key)) { this.islands.set(d.key, this._buildIsland(d)); this._palmDirty = true; this._rockDirty = true; }
    }
    for (const [k, d] of this.islands) if (!need.has(k)) {
      this.root.remove(d.group);
      d.group.traverse((o) => { if (o.geometry && o.isMesh && o.parent === d.group) o.geometry.dispose(); });
      if (d.lh) this.lighthouses.splice(this.lighthouses.indexOf(d.lh), 1);
      this.islands.delete(k); this._palmDirty = true; this._rockDirty = true;
    }
    const rc = Math.floor(px / ROCK_CELL), rz = Math.floor(pz / ROCK_CELL);
    const needR = new Set();
    const RR = 5;
    for (let a = -RR; a <= RR; a++) for (let b = -RR; b <= RR; b++) {
      const key = (rc + a) + ',' + (rz + b);
      needR.add(key);
      if (!this.rocks.has(key)) {
        const list = this.rocksIn(rc + a, rz + b).filter((r) => {
          for (const isl of this.islands.values()) if (Math.hypot(r.x - isl.x, r.z - isl.z) < isl.R * 1.3) return false;
          return true;
        });
        this.rocks.set(key, list);
        if (list.length) this._rockDirty = true;
      }
    }
    for (const k of this.rocks.keys()) if (!needR.has(k)) { if (this.rocks.get(k).length) this._rockDirty = true; this.rocks.delete(k); }

    if (this._rockDirty) this._rebuildRocks();
    if (this._palmDirty) this._rebuildPalms();
  }

  allRocks() {
    const out = [];
    for (const l of this.rocks.values()) for (const r of l) out.push(r);
    for (const d of this.islands.values()) if (d.shoreRocks) for (const r of d.shoreRocks) out.push(r);
    return out;
  }

  _rebuildRocks() {
    this._rockDirty = false;
    const counts = [0, 0, 0, 0, 0, 0];
    this.rockList = this.allRocks();
    for (const r of this.rockList) {
      const im = this.rockVariants[r.v];
      const i = counts[r.v];
      if (i >= im.instanceMatrix.count) continue;
      this._tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r.rot);
      this._tmpP.set(r.x, -2.5, r.z);
      this._tmpS.set(r.r, r.h + 2.5, r.r);
      this._tmpM.compose(this._tmpP, this._tmpQ, this._tmpS);
      im.setMatrixAt(i, this._tmpM);
      counts[r.v]++;
    }
    this.rockVariants.forEach((im, k) => { im.count = counts[k]; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); });
  }

  _rebuildPalms() {
    this._palmDirty = false;
    let n = 0;
    for (const d of this.islands.values()) for (const p of d.palms || []) {
      if (n >= 900) break;
      this._tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.r);
      this._tmpP.set(p.x, p.y, p.z);
      this._tmpS.setScalar(p.s);
      this._tmpM.compose(this._tmpP, this._tmpQ, this._tmpS);
      this.palmTrunk.setMatrixAt(n, this._tmpM);
      this.palmCrown.setMatrixAt(n, this._tmpM);
      n++;
    }
    this.palmTrunk.count = this.palmCrown.count = n;
    this.palmTrunk.instanceMatrix.needsUpdate = this.palmCrown.instanceMatrix.needsUpdate = true;
  }

  // ---- ворота ----
  makeGate(x, z, dirAng, halfWidth) {
    const g = { x, z, ang: dirAng, hw: halfWidth, dx: Math.sin(dirAng), dz: Math.cos(dirAng), passed: false, active: false, buoys: [], beams: [], prevAlong: null, flash: 0, t: Math.random() * 10 };
    const px = Math.cos(dirAng), pz = -Math.sin(dirAng);
    for (const s of [-1, 1]) {
      const grp = new THREE.Group();
      const m = new THREE.Mesh(this.buoyGeo, this.buoyMat);
      m.castShadow = true; m.receiveShadow = true;
      grp.add(m);
      const lampMat = this.buoyLampMat.clone();
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), lampMat);
      lamp.position.y = 4.08;
      grp.add(lamp);
      const beam = new THREE.Mesh(this.beamGeo, beamMaterial(s < 0 ? 0xff5a4a : 0xfff0d8));
      beam.position.y = 3;
      beam.visible = false;
      beam.frustumCulled = false;
      grp.add(beam);
      grp.position.set(x + px * halfWidth * s, 0, z + pz * halfWidth * s);
      grp.userData = { lampMat, beam, side: s };
      this.root.add(grp);
      g.buoys.push(grp);
    }
    this.gates.push(g);
    return g;
  }
  removeGate(g) {
    for (const b of g.buoys) { this.root.remove(b); b.userData.lampMat.dispose(); b.userData.beam.material.dispose(); }
    this.gates.splice(this.gates.indexOf(g), 1);
  }
  clearGates() { while (this.gates.length) this.removeGate(this.gates[0]); }

  // ---- банки ----
  makeCan(x, z, gold = false) {
    const grp = new THREE.Group();
    const inner = new THREE.Group();
    const body = new THREE.Mesh(this.canBody, gold ? this.goldMat : this.canMat);
    const metal = new THREE.Mesh(this.canMetal, this.metalMat);
    body.castShadow = metal.castShadow = true;
    inner.add(body, metal);
    inner.rotation.z = Math.PI / 2 - 0.25;
    grp.add(inner);
    const glow = new THREE.Mesh(this.glowGeo, glowSpriteMaterial(gold ? 0xffc04a : 0xff6a5a));
    glow.scale.setScalar(gold ? 4.2 : 3.2);
    glow.position.y = 0.9;
    glow.frustumCulled = false;
    grp.add(glow);
    grp.position.set(x, 0, z);
    const c = { x, z, gold, grp, inner, glow, spin: Math.random() * 6.28, ph: Math.random() * 6.28, taken: false, t: 0 };
    this.root.add(grp);
    this.cans.push(c);
    return c;
  }
  removeCan(c) { this.root.remove(c.grp); c.glow.material.dispose(); const i = this.cans.indexOf(c); if (i >= 0) this.cans.splice(i, 1); }
  clearCans() { while (this.cans.length) this.removeCan(this.cans[0]); }

  // ---- кадр ----
  update(dt, time, focus, wake, night) {
    this._cellTimer -= dt;
    if (this._cellTimer <= 0) { this._cellTimer = 0.4; this.updateCells(focus.x, focus.z); }
    const W = this.waves;

    for (const g of this.gates) {
      g.t += dt;
      g.flash = Math.max(0, g.flash - dt * 1.5);
      for (const b of g.buoys) {
        const p = b.position;
        const h = W.height(p.x, p.z);
        const hx = W.height(p.x + 1.2, p.z), hz = W.height(p.x, p.z + 1.2);
        p.y = h - 0.15 + Math.sin(g.t * 1.3 + b.userData.side) * 0.05;
        b.rotation.set((hz - h) * 0.6, g.t * 0.1, -(hx - h) * 0.6);
        const blink = (Math.sin(g.t * 6 + (b.userData.side > 0 ? 0 : 1.5)) > 0.2 ? 1 : 0.15);
        const lm = b.userData.lampMat;
        lm.emissive.setHex(g.passed ? 0x40ff80 : g.active ? 0xffd9a0 : 0xff4030);
        lm.emissiveIntensity = (g.active ? 3 : 1.5) * blink * (0.5 + night * 1.2) + g.flash * 6;
        const beam = b.userData.beam;
        beam.visible = g.active || g.flash > 0;
        if (beam.visible) {
          beam.material.uniforms.uOpacity.value = (g.active ? 0.9 + 0.25 * Math.sin(g.t * 3) : 0) * (0.6 + night * 0.15) + g.flash * 1.5;
          if (g.flash > 0) beam.material.uniforms.uColor.value.setHex(0x40ff80);
        }
        if (wake && Math.abs(p.x - focus.x) < 100 && Math.abs(p.z - focus.z) < 100) wake.stamp(p.x, p.z, 1.6, dt * 0.9, 1);
      }
    }

    for (const c of this.cans) {
      c.t += dt;
      const h = W.height(c.x, c.z);
      c.grp.position.y = h + 0.05 + Math.sin(c.t * 2 + c.ph) * 0.05;
      c.spin += dt * 0.5;
      c.grp.rotation.y = c.spin;
      c.inner.rotation.x = Math.sin(c.t * 1.5 + c.ph) * 0.15;
      const tw = 0.75 + 0.25 * Math.sin(c.t * 5 + c.ph);
      c.glow.material.uniforms.uOpacity.value = (c.gold ? 0.9 : 0.45) * tw * (0.35 + night * 1.2);
      if (wake && Math.abs(c.x - focus.x) < 100 && Math.abs(c.z - focus.z) < 100) wake.stamp(c.x, c.z, 1.3, dt * 0.5, 1);
    }

    // піна навколо скель
    if (wake && this.rockList) {
      for (const r of this.rockList) {
        if (Math.abs(r.x - focus.x) > 110 || Math.abs(r.z - focus.z) > 110) continue;
        const pulse = 0.7 + 0.3 * Math.sin(time * 1.3 + r.x);
        wake.stamp(r.x, r.z, r.r * 1.2 + 1.5 + pulse, dt * 1.6, 1);
        wake.stamp(r.x, r.z, r.r * 1.05 + 0.5, dt * 2.0, 0);
      }
    }

    // маяки
    for (const lh of this.lighthouses) {
      const u = lh.userData;
      u.beams.rotation.y = time * 0.55;
      u.beamMat.uniforms.uOpacity.value = 0.32 * night;
      u.lampMat.emissiveIntensity = 0.3 + night * 12;
    }

    // чайки
    const dayAmt = 1 - night;
    this.birdGroup.visible = dayAmt > 0.3;
    if (this.birdGroup.visible) {
      if (this.birdCenter.distanceTo(focus) > 700) {
        this.birdCenter.set(focus.x + (Math.random() - 0.5) * 300, 0, focus.z + (Math.random() - 0.5) * 300);
      }
      for (const b of this.birds) {
        const u = b.userData;
        const a = time * u.sp + u.off;
        b.position.set(this.birdCenter.x + Math.cos(a) * u.rad, u.h + Math.sin(time * 0.7 + u.off) * 2, this.birdCenter.z + Math.sin(a) * u.rad);
        b.rotation.set(0, -a, Math.sin(time + u.off) * 0.2);
        const flap = Math.sin(time * 7 + u.ph) * 0.55 * (Math.sin(time * 0.6 + u.off) > -0.3 ? 1 : 0.08);
        u.l.rotation.z = flap; u.r.rotation.z = -flap;
      }
    }
  }

  // вогні для шейдера океану
  collectLights(out, focus, night) {
    if (night > 0.15) {
      for (const g of this.gates) {
        if (!g.active && !g.flash) continue;
        for (const b of g.buoys) {
          const p = b.position;
          out.push({ pos: new THREE.Vector3(p.x, p.y + 4, p.z), range: 14, color: new THREE.Color(g.passed ? 0x40ff80 : 0xffc890).multiplyScalar(0.5 * night + g.flash * 0.8) });
        }
      }
      for (const lh of this.lighthouses) {
        const w = new THREE.Vector3(0, lh.userData.lampY, 0);
        lh.localToWorld(w);
        if (w.distanceTo(focus) < 1500) out.push({ pos: w, range: 90, color: new THREE.Color(0xffd9a0).multiplyScalar(1.0 * night) });
      }
    }
    return out;
  }
}
