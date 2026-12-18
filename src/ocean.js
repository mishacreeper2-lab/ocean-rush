// Океан: хвилі Герстнера (однакові на GPU і CPU), відбиття неба, підповерхневе розсіювання,
// блиск сонця, піна на гребенях і динамічна карта сліду від катера.
import * as THREE from 'three';
import { skyUniforms, NOISE_GLSL, SKY_GLSL } from './sky.js';

const G = 9.81;
const NW = 8;
// кут відносно вітру, довжина хвилі (м), макс. крутизна, поріг стану моря
const WAVE_SET = [
  [0.00, 118, 0.17, 0.62],
  [0.42, 67, 0.17, 0.38],
  [-0.38, 39, 0.15, 0.12],
  [0.95, 23.5, 0.13, 0.0],
  [-1.05, 14.2, 0.11, 0.0],
  [0.25, 8.9, 0.09, 0.0],
  [1.55, 5.9, 0.065, 0.0],
  [-1.85, 4.1, 0.045, 0.0],
];

export class Waves {
  constructor() {
    this.windAngle = 0.35;
    this.sea = 0.3;
    this.time = 0;
    this.camX = 0; this.camZ = 0;
    this.w = WAVE_SET.map(([a, L], i) => ({ ang: a, L, k: (2 * Math.PI) / L, Q: 0, dx: 0, dz: 0, c: 0, ph: i * 2.39 }));
    this.uniform = this.w.map(() => new THREE.Vector4());
    this.setSea(0.3);
  }
  setSea(s) {
    this.sea = s;
    let amp = 0;
    this.w.forEach((w, i) => {
      const [, , qmax, start] = WAVE_SET[i];
      const on = Math.min(1, Math.max(0, (s - start) / 0.32));
      w.Q = qmax * on * (0.45 + 0.55 * Math.min(s, 1.25));
      const a = this.windAngle + w.ang;
      w.dx = Math.sin(a); w.dz = Math.cos(a);
      w.c = Math.sqrt(G / w.k);
      this.uniform[i].set(w.dx, w.dz, w.Q, w.k);
      amp += w.Q / w.k;
    });
    this.amplitude = Math.max(0.2, amp);
  }
  // зміщення поверхні для точки сітки (x,z)
  disp(x, z, out) {
    const t = this.time;
    const dist = Math.hypot(x - this.camX, z - this.camZ);
    let ox = 0, oy = 0, oz = 0;
    for (let i = 0; i < NW; i++) {
      const w = this.w[i];
      if (w.Q <= 0) continue;
      const att = 1 - smooth(w.L * 6, w.L * 14, dist);
      const Q = w.Q * att;
      if (Q <= 0) continue;
      const f = w.k * (w.dx * x + w.dz * z - w.c * t) + w.ph;
      const a = Q / w.k, co = Math.cos(f);
      ox += w.dx * a * co; oz += w.dz * a * co; oy += a * Math.sin(f);
    }
    out.x = ox; out.y = oy; out.z = oz;
    return out;
  }
  // висота поверхні у світовій точці (x,z) — ітеративно інвертуємо горизонтальне зміщення
  height(x, z) {
    const o = _d;
    let px = x, pz = z;
    for (let i = 0; i < 4; i++) {
      this.disp(px, pz, o);
      px = x - o.x; pz = z - o.z;
    }
    this.disp(px, pz, o);
    return o.y;
  }
}
const _d = { x: 0, y: 0, z: 0 };
function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

const WAVE_GLSL = /* glsl */`
#define NW ${NW}
uniform vec4 uWaves[NW];
uniform float uWaveTime;
vec3 gerstner(vec2 p, float dist, out vec3 nrm, out float jac){
  vec3 disp = vec3(0.0);
  float nx = 0.0, nz = 0.0, ny = 0.0, jxx = 0.0, jzz = 0.0, jxz = 0.0;
  for (int i = 0; i < NW; i++){
    vec4 w = uWaves[i];
    float k = w.w;
    float L = 6.2831853 / k;
    float Q = w.z * (1.0 - smoothstep(L * 6.0, L * 14.0, dist));
    if (Q <= 0.0) continue;
    float c = sqrt(9.81 / k);
    float f = k * (dot(w.xy, p) - c * uWaveTime) + float(i) * 2.39;
    float s = sin(f), co = cos(f);
    float a = Q / k;
    disp.x += w.x * a * co; disp.z += w.y * a * co; disp.y += a * s;
    nx += w.x * Q * co; nz += w.y * Q * co; ny += Q * s;
    jxx += Q * w.x * w.x * s; jzz += Q * w.y * w.y * s; jxz += Q * w.x * w.y * s;
  }
  nrm = normalize(vec3(-nx, 1.0 - ny, -nz));
  jac = (1.0 - jxx) * (1.0 - jzz) - jxz * jxz;
  return disp;
}
`;

// Нелінійна сітка: щільна біля камери, рідка до обрію.
function makeOceanGeometry(N, R) {
  const a = 0.018;
  const warp = (u) => R * u * (a + (1 - a) * Math.pow(Math.abs(u), 3));
  const pos = new Float32Array((N + 1) * (N + 1) * 3);
  let k = 0;
  for (let j = 0; j <= N; j++) {
    const v = warp((j / N) * 2 - 1);
    for (let i = 0; i <= N; i++) {
      const u = warp((i / N) * 2 - 1);
      pos[k++] = u; pos[k++] = 0; pos[k++] = v;
    }
  }
  const idx = new Uint32Array(N * N * 6);
  k = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a0 = j * (N + 1) + i, b0 = a0 + 1, c0 = a0 + N + 1, d0 = c0 + 1;
    idx[k++] = a0; idx[k++] = c0; idx[k++] = b0;
    idx[k++] = b0; idx[k++] = c0; idx[k++] = d0;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

export const MAX_PLIGHTS = 10;

export class Ocean {
  constructor(renderer, waves, env, normalTex, foamTex, wake, quality) {
    this.waves = waves;
    this.env = env;
    const N = quality === 'low' ? 200 : quality === 'medium' ? 300 : 400;
    const geo = makeOceanGeometry(N, 6000);
    const pl = [], pc = [];
    for (let i = 0; i < MAX_PLIGHTS; i++) { pl.push(new THREE.Vector4(0, -1000, 0, 0)); pc.push(new THREE.Vector3()); }
    this.uniforms = {
      ...skyUniforms,
      uWaves: { value: waves.uniform },
      uWaveTime: { value: 0 },
      uWaveAmp: { value: 1 },
      uKeyDir: { value: env.keyDir },
      uKeyColor: { value: env.keyColor },
      uSunVis: { value: 1 },
      uAmbient: { value: env.ambient },
      uDeep: { value: env.deep },
      uScatter: { value: env.scatter },
      uFogDensity: { value: 0.0002 },
      uNormalMap: { value: normalTex },
      uFoamTex: { value: foamTex },
      uWind: { value: new THREE.Vector2(Math.sin(waves.windAngle), Math.cos(waves.windAngle)) },
      uDetail: { value: 1 },
      uFoamStart: { value: 0.45 },
      uWakeTex: { value: wake.texture },
      uWakeCenter: { value: wake.center },
      uWakeSize: { value: wake.size },
      uRain: { value: 0 },
      uPL: { value: pl },
      uPC: { value: pc },
      uSpotPos: { value: new THREE.Vector3() },
      uSpotDir: { value: new THREE.Vector3(0, 0, 1) },
      uSpotColor: { value: new THREE.Color(0, 0, 0) },
    };
    const mat = new THREE.ShaderMaterial({
      name: 'Ocean',
      uniforms: this.uniforms,
      vertexShader: /* glsl */`
        ${WAVE_GLSL}
        varying vec3 vWorld;
        varying vec3 vN;
        varying float vJac;
        varying float vH;
        void main(){
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float dist = length(wp.xz - cameraPosition.xz);
          vec3 n; float j;
          vec3 d = gerstner(wp.xz, dist, n, j);
          wp.xyz += d;
          vWorld = wp.xyz; vN = n; vJac = j; vH = d.y;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        ${NOISE_GLSL}
        ${SKY_GLSL}
        #define MAX_PL ${MAX_PLIGHTS}
        uniform float uWaveTime;
        uniform float uWaveAmp;
        uniform vec3 uKeyDir;
        uniform vec3 uKeyColor;
        uniform float uSunVis;
        uniform vec3 uAmbient;
        uniform vec3 uDeep;
        uniform vec3 uScatter;
        uniform float uFogDensity;
        uniform sampler2D uNormalMap;
        uniform sampler2D uFoamTex;
        uniform vec2 uWind;
        uniform float uDetail;
        uniform float uFoamStart;
        uniform sampler2D uWakeTex;
        uniform vec2 uWakeCenter;
        uniform float uWakeSize;
        uniform float uRain;
        uniform vec4 uPL[MAX_PL];
        uniform vec3 uPC[MAX_PL];
        uniform vec3 uSpotPos;
        uniform vec3 uSpotDir;
        uniform vec3 uSpotColor;
        varying vec3 vWorld;
        varying vec3 vN;
        varying float vJac;
        varying float vH;

        vec2 rainRipple(vec2 p, float t){
          vec2 cell = floor(p); vec2 f = fract(p) - 0.5;
          float h = hash12(cell);
          float tt = fract(t * 1.1 + h);
          vec2 o = (vec2(hash12(cell + 3.1), hash12(cell + 7.7)) - 0.5) * 0.5;
          vec2 d = f - o; float r = length(d);
          float R = tt * 0.45;
          float ring = sin((r - R) * 45.0) * smoothstep(0.08, 0.0, abs(r - R)) * (1.0 - tt);
          return d / max(r, 1e-3) * ring;
        }

        void main(){
          vec3 toCam = cameraPosition - vWorld;
          float dist = length(toCam);
          vec3 V = toCam / dist;
          vec2 wp = vWorld.xz;

          // дрібні брижі
          float t = uWaveTime;
          vec3 n1 = texture2D(uNormalMap, wp / 7.5 + uWind * t * 0.045).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(uNormalMap, vec2(wp.y, -wp.x) / 23.0 + uWind.yx * t * 0.021 + 0.37).xyz * 2.0 - 1.0;
          vec3 n3 = texture2D(uNormalMap, wp / 2.3 - uWind * t * 0.07).xyz * 2.0 - 1.0;
          float fade = 1.0 - smoothstep(60.0, 1400.0, dist) * 0.75;
          vec2 dn = (n1.xy * 0.9 + vec2(n2.y, -n2.x) * 0.7 + n3.xy * 0.35 * (1.0 - smoothstep(10.0, 60.0, dist))) * uDetail * fade;
          if (uRain > 0.01) dn += (rainRipple(wp * 1.7, t) + rainRipple(wp * 2.9 + 5.0, t * 1.3)) * 0.22 * uRain * (1.0 - smoothstep(5.0, 60.0, dist));
          vec3 N = normalize(vN + vec3(dn.x, 0.0, dn.y) * 0.55);
          if (dot(N, V) < 0.02) N = normalize(N + V * (0.02 - dot(N, V)));

          // піна: гребені + слід
          vec2 wuv = (wp - uWakeCenter) / uWakeSize + 0.5;
          float wake = 0.0;
          if (wuv.x > 0.0 && wuv.x < 1.0 && wuv.y > 0.0 && wuv.y < 1.0) {
            vec2 e = min(wuv, 1.0 - wuv);
            wake = texture2D(uWakeTex, wuv).r * smoothstep(0.0, 0.08, min(e.x, e.y));
          }
          float fp1 = texture2D(uFoamTex, wp / 9.0 + uWind * t * 0.02).r;
          float fp2 = texture2D(uFoamTex, wp / 3.7 - uWind * t * 0.03).r;
          float pattern = fp1 * 0.6 + fp2 * 0.55;
          float crest = clamp((uFoamStart - vJac) / 0.38, 0.0, 1.0);
          crest *= smoothstep(-0.2, 0.6, vH / uWaveAmp);
          float foam = smoothstep(0.25, 0.9, crest * (0.55 + pattern));
          float wf = wake * (0.35 + pattern * 0.9);
          foam = clamp(foam + smoothstep(0.08, 0.9, wf) + smoothstep(1.2, 3.0, wake) * 0.6, 0.0, 1.0);
          foam *= 1.0 - smoothstep(300.0, 2500.0, dist) * 0.8;

          // світло
          vec3 L = uKeyDir;
          float NdV = max(dot(N, V), 0.0);
          float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
          vec3 R = reflect(-V, N);
          R.y = abs(R.y) + 0.005;
          R = normalize(R);
          vec3 refl = skyColor(R, 0.0, 0.0);

          float hN = clamp(vH / uWaveAmp * 0.5 + 0.5, 0.0, 1.0);
          float diff = max(dot(N, L), 0.0);
          vec3 body = uDeep * (uAmbient * 1.6 + uKeyColor * (0.25 + 0.4 * diff));
          vec3 Lh = normalize(vec3(L.x, -0.25, L.z));
          float sss = pow(max(dot(-V, Lh), 0.0), 4.0) * pow(hN, 1.6) * (0.6 + 0.4 * (1.0 - NdV));
          body += uScatter * uKeyColor * sss * 1.6;
          body += uScatter * uAmbient * pow(hN, 2.0) * 0.6;

          vec3 col = mix(body, refl, F);

          // блиск сонця / місяця
          vec3 H = normalize(L + V);
          float NdH = max(dot(N, H), 0.0);
          float spec = pow(NdH, 900.0) * 55.0 + pow(NdH, 140.0) * 1.8 + pow(NdH, 24.0) * 0.08;
          col += uKeyColor * spec * (1.0 - foam) * smoothstep(-0.05, 0.03, L.y + 0.04);

          // точкові вогні (буї, маяк, ходові вогні)
          vec3 pAcc = vec3(0.0);
          for (int i = 0; i < MAX_PL; i++){
            vec4 pl = uPL[i];
            if (pl.w <= 0.0) continue;
            vec3 lv = pl.xyz - vWorld;
            float d = length(lv); lv /= d;
            float hh = max(dot(N, normalize(lv + V)), 0.0);
            float att = 1.0 / (1.0 + d * d / (pl.w * pl.w));
            float s = pow(hh, 320.0) * 6.0 + pow(hh, 64.0) * 0.05;
            pAcc += uPC[i] * (s * att * (1.0 - foam) + exp(-d / pl.w * 2.5) * (0.015 + foam * 0.15));
          }
          col += pAcc;

          // прожектор катера
          if (uSpotColor.r + uSpotColor.g + uSpotColor.b > 0.001) {
            vec3 lv = uSpotPos - vWorld; float d = length(lv); lv /= d;
            float cone = smoothstep(0.86, 0.97, dot(-lv, uSpotDir));
            float att = cone / (1.0 + d * d * 0.0035);
            float hh = max(dot(N, normalize(lv + V)), 0.0);
            col += uSpotColor * att * (max(dot(N, lv), 0.0) * (0.04 + foam * 0.9) + pow(hh, 200.0) * 6.0);
          }

          // піна
          vec3 foamCol = vec3(0.92, 0.95, 0.97) * (uAmbient * 1.3 + uKeyColor * (0.3 + 0.7 * diff) * 0.55 + pAcc * 0.3);
          col = mix(col, foamCol, foam * 0.92);

          // атмосферний туман до обрію
          float fogF = 1.0 - exp(-dist * uFogDensity);
          fogF = max(fogF, smoothstep(3800.0, 5800.0, dist));
          vec3 fogCol = skyColor(normalize(vec3(-V.x, 0.015, -V.z)), 0.0, -1.0);
          col = mix(col, fogCol, clamp(fogF, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.receiveShadow = false;
  }

  update(camera, time, env) {
    this.mesh.position.set(camera.position.x, 0, camera.position.z);
    const u = this.uniforms;
    u.uWaveTime.value = time;
    u.uWaveAmp.value = this.waves.amplitude;
    u.uFogDensity.value = env.cur.fog;
    u.uRain.value = env.cur.rain;
    u.uFoamStart.value = 0.28 + Math.min(this.waves.sea, 1.2) * 0.26;
    u.uDetail.value = 0.55 + Math.min(this.waves.sea, 1.2) * 0.55;
  }

  setLights(list) {
    const pl = this.uniforms.uPL.value, pc = this.uniforms.uPC.value;
    for (let i = 0; i < MAX_PLIGHTS; i++) {
      const L = list[i];
      if (L) { pl[i].set(L.pos.x, L.pos.y, L.pos.z, L.range); pc[i].set(L.color.r, L.color.g, L.color.b); }
      else pl[i].w = 0;
    }
  }
}

// ---------- Карта сліду / піни (пінг-понг рендер-таргети навколо катера) ----------
export class Wake {
  constructor(renderer, quality) {
    this.renderer = renderer;
    this.res = quality === 'low' ? 256 : 512;
    this.size = 220;
    this.texel = this.size / this.res;
    this.center = new THREE.Vector2();
    this.prevCenter = new THREE.Vector2();
    const opt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.rtA = new THREE.WebGLRenderTarget(this.res, this.res, opt);
    this.rtB = new THREE.WebGLRenderTarget(this.res, this.res, opt);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.fadeMat = new THREE.ShaderMaterial({
      uniforms: { tPrev: { value: null }, uShift: { value: new THREE.Vector2() }, uDecay: { value: 0.99 }, uTexel: { value: 1 / this.res } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */`
        uniform sampler2D tPrev; uniform vec2 uShift; uniform float uDecay; uniform float uTexel;
        varying vec2 vUv;
        void main(){
          vec2 uv = vUv + uShift;
          float c = texture2D(tPrev, uv).r * 0.6;
          c += texture2D(tPrev, uv + vec2(uTexel, 0.0)).r * 0.1;
          c += texture2D(tPrev, uv - vec2(uTexel, 0.0)).r * 0.1;
          c += texture2D(tPrev, uv + vec2(0.0, uTexel)).r * 0.1;
          c += texture2D(tPrev, uv - vec2(0.0, uTexel)).r * 0.1;
          if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) c = 0.0;
          gl_FragColor = vec4(c * uDecay, 0.0, 0.0, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.fadeMat);
    this.fadeScene = new THREE.Scene();
    this.fadeScene.add(this.quad);

    // Штампи піни (інстансовані квадрати)
    this.max = 1200;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.stampData = new Float32Array(this.max * 4);
    this.stampData2 = new Float32Array(this.max * 2);
    this.attr = new THREE.InstancedBufferAttribute(this.stampData, 4);
    this.attr2 = new THREE.InstancedBufferAttribute(this.stampData2, 2);
    this.attr.setUsage(THREE.DynamicDrawUsage);
    this.attr2.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aStamp', this.attr);
    g.setAttribute('aKind', this.attr2);
    this.stampGeo = g;
    this.stampMat = new THREE.ShaderMaterial({
      uniforms: { uCenter: { value: this.center }, uHalf: { value: this.size / 2 } },
      vertexShader: /* glsl */`
        attribute vec4 aStamp; attribute vec2 aKind;
        uniform vec2 uCenter; uniform float uHalf;
        varying vec2 vP; varying float vI; varying float vK;
        void main(){
          vP = position.xy; vI = aStamp.w; vK = aKind.x;
          float ca = cos(aKind.y), sa = sin(aKind.y);
          vec2 lp = vec2(position.x * ca - position.y * sa, position.x * sa + position.y * ca);
          vec2 w = aStamp.xy + lp * aStamp.z;
          gl_Position = vec4((w - uCenter) / uHalf, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vP; varying float vI; varying float vK;
        void main(){
          float r = length(vP);
          float a;
          if (vK < 0.5) a = smoothstep(1.0, 0.0, r);
          else if (vK < 1.5) a = smoothstep(1.0, 0.82, r) * smoothstep(0.55, 0.8, r);
          else a = smoothstep(1.0, 0.0, abs(vP.y)) * smoothstep(1.0, 0.6, abs(vP.x));
          gl_FragColor = vec4(a * vI, 0.0, 0.0, 1.0);
        }`,
      blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true,
    });
    this.stampMesh = new THREE.Mesh(g, this.stampMat);
    this.stampMesh.frustumCulled = false;
    this.stampScene = new THREE.Scene();
    this.stampScene.add(this.stampMesh);
    this.count = 0;
  }

  get texture() { return this.rtA.texture; }

  // kind: 0 — пляма, 1 — кільце, 2 — смуга; rot — поворот смуги
  stamp(x, z, radius, intensity, kind = 0, rot = 0) {
    if (this.count >= this.max) return;
    const i = this.count++;
    this.stampData[i * 4] = x; this.stampData[i * 4 + 1] = z;
    this.stampData[i * 4 + 2] = radius; this.stampData[i * 4 + 3] = intensity;
    this.stampData2[i * 2] = kind; this.stampData2[i * 2 + 1] = rot;
  }

  update(dt, focusX, focusZ) {
    const r = this.renderer;
    this.prevCenter.copy(this.center);
    this.center.set(Math.round(focusX / this.texel) * this.texel, Math.round(focusZ / this.texel) * this.texel);
    const shift = this.fadeMat.uniforms.uShift.value;
    shift.set((this.center.x - this.prevCenter.x) / this.size, (this.center.y - this.prevCenter.y) / this.size);
    this.fadeMat.uniforms.tPrev.value = this.rtA.texture;
    this.fadeMat.uniforms.uDecay.value = Math.exp(-dt / 5.5);
    const prevTarget = r.getRenderTarget();
    const prevAuto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(this.rtB);
    r.render(this.fadeScene, this.cam);
    if (this.count > 0) {
      this.stampGeo.instanceCount = this.count;
      this.attr.addUpdateRange(0, this.count * 4);
      this.attr2.addUpdateRange(0, this.count * 2);
      this.attr.needsUpdate = true; this.attr2.needsUpdate = true;
      r.render(this.stampScene, this.cam);
    }
    r.setRenderTarget(prevTarget);
    r.autoClear = prevAuto;
    this.count = 0;
    const t = this.rtA; this.rtA = this.rtB; this.rtB = t;
  }
}
