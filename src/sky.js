// Небо: атмосферне розсіювання (модель Preetham), хмари, зорі, місяць, гроза.
// Одна й та сама GLSL-функція skyColor() використовується і для купола неба,
// і для віддзеркалень та туману в шейдері океану — тож вода завжди «бачить» те саме небо.
import * as THREE from 'three';

export const skyUniforms = {
  uSunDir: { value: new THREE.Vector3(0, 0.15, 1).normalize() },
  uMoonDir: { value: new THREE.Vector3(0, 0.5, -1).normalize() },
  uRayleigh: { value: 1.6 },
  uTurbidity: { value: 4.5 },
  uMie: { value: 0.006 },
  uMieG: { value: 0.86 },
  uNight: { value: 0 },
  uStorm: { value: 0 },
  uCloud: { value: 0.3 },
  uTwilight: { value: 0 },
  uTime: { value: 0 },
  uFlash: { value: 0 },
  uFlashDir: { value: new THREE.Vector3(0, 0.3, 1).normalize() },
  uCloudLit: { value: new THREE.Color(1, 0.8, 0.6) },
  uCloudShade: { value: new THREE.Color(0.3, 0.3, 0.4) },
  uSkyTint: { value: new THREE.Color(1, 1, 1) },
};

export const NOISE_GLSL = /* glsl */`
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3){ p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec3 hash33(vec3 p3){ p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yxx) * p3.zyx); }
float vnoise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}
float fbm5(vec2 p){ float s = 0.0, a = 0.5; for(int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; } return s; }
float fbm3(vec2 p){ float s = 0.0, a = 0.5; for(int i = 0; i < 3; i++){ s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; } return s * 1.14; }
`;

export const SKY_GLSL = /* glsl */`
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform float uRayleigh;
uniform float uTurbidity;
uniform float uMie;
uniform float uMieG;
uniform float uNight;
uniform float uStorm;
uniform float uCloud;
uniform float uTwilight;
uniform float uTime;
uniform float uFlash;
uniform vec3 uFlashDir;
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
uniform vec3 uSkyTint;

const float SKY_PI = 3.141592653589793;
const vec3 totalRayleigh = vec3(5.804542996261093E-6, 1.3562911419845635E-5, 3.0265902468824876E-5);
const vec3 MieConst = vec3(1.8399918514433978E14, 2.7798023919660528E14, 4.0790479543861094E14);

float skySunIntensity(float zc){
  zc = clamp(zc, -1.0, 1.0);
  return 1000.0 * max(0.0, 1.0 - exp(-((1.6110731556870734 - acos(zc)) / 1.5)));
}

// Небо без хмар: розсіювання Релея + Мі, сутінкове світіння, ніч.
vec3 skyAtmosphere(vec3 dir, float sunDisc){
  vec3 sunDir = uSunDir;
  float sunE = skySunIntensity(sunDir.y);
  vec3 betaR = totalRayleigh * uRayleigh;
  vec3 betaM = 0.434 * (0.2 * uTurbidity) * 10E-18 * MieConst * uMie;
  vec3 d = normalize(vec3(dir.x, max(dir.y, 0.0), dir.z));
  float zenithAngle = acos(max(0.0, d.y));
  float inv = 1.0 / (cos(zenithAngle) + 0.15 * pow(93.885 - ((zenithAngle * 180.0) / SKY_PI), -1.253));
  vec3 Fex = exp(-(betaR * 8.4E3 * inv + betaM * 1.25E3 * inv));
  float cosTheta = dot(d, sunDir);
  float rPhase = 0.05968310365946075 * (1.0 + pow(cosTheta * 0.5 + 0.5, 2.0));
  float g2 = uMieG * uMieG;
  float mPhase = 0.07957747154594767 * ((1.0 - g2) / pow(1.0 - 2.0 * uMieG * cosTheta + g2, 1.5));
  vec3 bT = (betaR * rPhase + betaM * mPhase) / (betaR + betaM);
  vec3 Lin = pow(sunE * bT * (1.0 - Fex), vec3(1.5));
  Lin *= mix(vec3(1.0), pow(sunE * bT * Fex, vec3(0.5)), clamp(pow(1.0 - sunDir.y, 5.0), 0.0, 1.0));
  vec3 L0 = vec3(0.1) * Fex;
  float disc = smoothstep(0.99990, 0.99993, cosTheta) * sunDisc;
  L0 += sunE * 19000.0 * Fex * disc;
  vec3 col = (Lin + L0) * 0.04 + vec3(0.0, 0.0003, 0.00075);
  col = pow(max(col, 0.0), vec3(1.0 / 2.4)) * (1.0 - 0.93 * uNight);

  // сутінки: світіння біля обрію з боку сонця, фіолетовий «пояс Венери» навпроти
  vec2 sh = normalize(sunDir.xz + 1e-5);
  vec2 dh = normalize(dir.xz + 1e-5);
  float az = dot(sh, dh) * 0.5 + 0.5;
  float hz = exp(-max(dir.y, 0.0) * 7.0);
  vec3 glow = mix(vec3(0.16, 0.10, 0.26), vec3(1.05, 0.42, 0.16), pow(az, 3.0));
  glow += vec3(0.9, 0.55, 0.25) * pow(az, 12.0) * exp(-max(dir.y, 0.0) * 18.0) * 0.8;
  col += glow * hz * uTwilight;
  col += vec3(0.10, 0.14, 0.32) * uTwilight * (1.0 - hz) * 0.35;

  // ніч
  vec3 nightSky = mix(vec3(0.020, 0.032, 0.070), vec3(0.006, 0.010, 0.028), pow(max(dir.y, 0.0), 0.6));
  col += nightSky * uNight;
  return col * uSkyTint;
}

float skyStars(vec3 dir){
  vec3 p = dir * 260.0;
  vec3 c = floor(p);
  vec3 h = hash33(c);
  float s = 0.0;
  if (h.x > 0.92) {
    vec3 sp = c + 0.25 + h * 0.5;
    float dd = length(p - sp);
    float b = pow(fract(h.z * 17.13), 6.0);
    float tw = 0.65 + 0.35 * sin(uTime * (1.0 + h.y * 4.0) + h.z * 40.0);
    s = smoothstep(0.22, 0.0, dd) * (0.15 + b * 2.4) * tw;
  }
  return s;
}

vec3 skyMoon(vec3 dir){
  float md = dot(dir, uMoonDir);
  vec3 c = vec3(0.0);
  float disc = smoothstep(0.99975, 0.99980, md);
  if (disc > 0.0) {
    vec3 t1 = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
    vec3 t2 = cross(t1, uMoonDir);
    vec2 uv = vec2(dot(dir, t1), dot(dir, t2)) * 180.0;
    float maria = fbm3(uv * 1.5 + 4.0);
    c += vec3(1.0, 0.97, 0.9) * (1.3 - maria * 0.75) * disc * 4.0;
  }
  float halo = pow(max(md, 0.0), 300.0) * 0.5 + pow(max(md, 0.0), 18.0) * 0.06;
  c += vec3(0.55, 0.65, 0.85) * halo;
  return c;
}

// Хмари на площині-«стелі»; lod 0 — дешевий варіант для відбиттів.
vec4 skyClouds(vec3 dir, float lod){
  float cover = mix(uCloud, 1.0, uStorm);
  if (dir.y < 0.0 || cover < 0.01) return vec4(0.0);
  vec2 p = dir.xz / (dir.y + 0.07);
  vec2 wind = vec2(uTime * 0.006, uTime * 0.0025) * (1.0 + uStorm * 3.0);
  float n = lod > 0.5 ? fbm5(p * 0.9 + wind) : fbm3(p * 0.9 + wind);
  float wisp = lod > 0.5 ? vnoise(p * 3.7 - wind * 2.0) : 0.5;
  n = n * 0.85 + wisp * 0.15;
  float th = 1.0 - cover;
  float dens = smoothstep(th - 0.08, th + 0.32, n);
  dens *= smoothstep(0.0, 0.10, dir.y);
  float cosT = max(dot(dir, uSunDir), 0.0);
  float fwd = pow(cosT, 7.0);
  float thick = smoothstep(th, th + 0.45, n);
  vec3 col = mix(uCloudLit, uCloudShade, thick * 0.85);
  col += uCloudLit * fwd * (1.0 - thick) * 1.6;
  vec3 storm = mix(vec3(0.05, 0.055, 0.065), vec3(0.11, 0.115, 0.13), 1.0 - thick);
  col = mix(col, storm, uStorm);
  float fl = uFlash * (0.25 + 1.6 * pow(max(dot(dir, uFlashDir), 0.0), 6.0));
  col += vec3(0.75, 0.8, 1.0) * fl * (0.6 + thick);
  return vec4(col, dens * mix(0.92, 1.0, uStorm));
}

vec3 skyColor(vec3 dir, float sunDisc, float cloudLod){
  vec3 d = dir;
  if (d.y < 0.002) d = normalize(vec3(d.x, 0.002, d.z));
  vec3 col = skyAtmosphere(d, sunDisc);
  if (uNight > 0.01) {
    col += (skyStars(d) * smoothstep(0.0, 0.12, d.y) + skyMoon(d) * sunDisc) * uNight * (1.0 - uStorm);
  }
  vec3 overcast = mix(vec3(0.075, 0.08, 0.09), vec3(0.04, 0.045, 0.055), d.y) * (1.0 - uNight * 0.55);
  col = mix(col, overcast, uStorm * 0.85);
  if (cloudLod >= 0.0) {
    vec4 cl = skyClouds(d, cloudLod);
    col = mix(col, cl.rgb, cl.a);
  }
  col += vec3(0.6, 0.65, 0.8) * uFlash * 0.25 * uStorm;
  return col;
}
`;

// Купол неба
export function createSkyDome(radius = 9000, opts = {}) {
  const mat = new THREE.ShaderMaterial({
    name: 'SkyDome',
    uniforms: { ...skyUniforms, uEnvMode: { value: opts.env ? 1 : 0 } },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDir = wp.xyz - cameraPosition;
        gl_Position = projectionMatrix * viewMatrix * wp;
        gl_Position.z = gl_Position.w;
      }`,
    fragmentShader: /* glsl */`
      uniform float uEnvMode;
      varying vec3 vDir;
      ${NOISE_GLSL}
      ${SKY_GLSL}
      void main(){
        vec3 dir = normalize(vDir);
        vec3 col;
        if (uEnvMode > 0.5) {
          col = skyColor(dir, 0.0, 0.0);
          if (dir.y < 0.0) {
            vec3 hor = skyColor(normalize(vec3(dir.x, 0.0, dir.z)), 0.0, -1.0);
            col = mix(hor * 0.55, hor * 0.12 + vec3(0.002, 0.01, 0.016), smoothstep(0.0, -0.4, dir.y));
          }
        } else {
          col = skyColor(dir, 1.0, 1.0);
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: !opts.env,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = opts.env ? 0 : 1000;
  return mesh;
}

// ---- Порт атмосфери на JS (для кольору світла, туману, хмар) ----
const TR = [5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5];
const MC = [1.8399918514433978e14, 2.7798023919660528e14, 4.0790479543861094e14];
function sunInt(zc) { zc = Math.min(1, Math.max(-1, zc)); return 1000 * Math.max(0, 1 - Math.exp(-((1.6110731556870734 - Math.acos(zc)) / 1.5))); }

export function skyAtmosphereJS(dir, p, out = new THREE.Color()) {
  const sun = p.sunDir;
  const sunE = sunInt(sun.y);
  const dy = Math.max(dir.y, 0);
  const len = Math.hypot(dir.x, dy, dir.z) || 1;
  const d = { x: dir.x / len, y: dy / len, z: dir.z / len };
  const za = Math.acos(Math.max(0, d.y));
  const inv = 1 / (Math.cos(za) + 0.15 * Math.pow(93.885 - (za * 180) / Math.PI, -1.253));
  const cosT = d.x * sun.x + d.y * sun.y + d.z * sun.z;
  const rP = 0.05968310365946075 * (1 + Math.pow(cosT * 0.5 + 0.5, 2));
  const g2 = p.mieG * p.mieG;
  const mP = 0.07957747154594767 * ((1 - g2) / Math.pow(1 - 2 * p.mieG * cosT + g2, 1.5));
  const res = [0, 0, 0];
  const mix5 = Math.min(1, Math.max(0, Math.pow(1 - sun.y, 5)));
  for (let i = 0; i < 3; i++) {
    const bR = TR[i] * p.rayleigh;
    const bM = 0.434 * (0.2 * p.turbidity) * 10e-18 * MC[i] * p.mie;
    const fex = Math.exp(-(bR * 8.4e3 * inv + bM * 1.25e3 * inv));
    const bT = (bR * rP + bM * mP) / (bR + bM);
    let lin = Math.pow(sunE * bT * (1 - fex), 1.5);
    lin *= 1 + (Math.pow(sunE * bT * fex, 0.5) - 1) * mix5;
    const l0 = 0.1 * fex;
    let c = (lin + l0) * 0.04 + (i === 1 ? 0.0003 : i === 2 ? 0.00075 : 0);
    res[i] = Math.pow(Math.max(c, 0), 1 / 2.4) * (1 - 0.93 * p.night);
  }
  // сутінки
  const shl = Math.hypot(sun.x, sun.z) || 1, dhl = Math.hypot(dir.x, dir.z) || 1;
  const az = ((sun.x / shl) * (dir.x / dhl) + (sun.z / shl) * (dir.z / dhl)) * 0.5 + 0.5;
  const hz = Math.exp(-dy * 7);
  const a3 = Math.pow(az, 3), a12 = Math.pow(az, 12) * Math.exp(-dy * 18) * 0.8;
  const glow = [0.16 + (1.05 - 0.16) * a3 + 0.9 * a12, 0.10 + (0.42 - 0.10) * a3 + 0.55 * a12, 0.26 + (0.16 - 0.26) * a3 + 0.25 * a12];
  const ns = [0.020, 0.032, 0.070];
  for (let i = 0; i < 3; i++) {
    res[i] += glow[i] * hz * p.twilight + [0.10, 0.14, 0.32][i] * p.twilight * (1 - hz) * 0.35;
    res[i] += ns[i] * p.night;
  }
  const oc = [0.075, 0.08, 0.09];
  for (let i = 0; i < 3; i++) res[i] = res[i] + (oc[i] * (1 - p.night * 0.55) - res[i]) * p.storm * 0.85;
  return out.setRGB(res[0], res[1], res[2]);
}

// Пропускання атмосфери у напрямку сонця — колір сонячного світла.
export function sunTransmittance(p, out = new THREE.Color()) {
  const sun = p.sunDir;
  const y = Math.max(sun.y, 0.0);
  const za = Math.acos(y);
  const inv = Math.min(7.5, 1 / (Math.cos(za) + 0.15 * Math.pow(Math.max(93.885 - (za * 180) / Math.PI, 0.01), -1.253)));
  const r = [];
  for (let i = 0; i < 3; i++) {
    const bR = TR[i] * p.rayleigh;
    const bM = 0.434 * (0.2 * p.turbidity) * 10e-18 * MC[i] * p.mie;
    r[i] = Math.exp(-(bR * 8.4e3 * inv + bM * 1.25e3 * inv));
  }
  return out.setRGB(r[0], r[1], r[2]);
}
