// Пори доби й погода: плавні переходи між пресетами, світло, туман, карта оточення.
import * as THREE from 'three';
import { skyUniforms, createSkyDome, skyAtmosphereJS, sunTransmittance } from './sky.js';

const D2R = Math.PI / 180;

export const PRESETS = {
  golden: {
    name: 'Золота година', sunElev: 6, sunAz: 12, moonElev: -20, moonAz: 190,
    turbidity: 2.0, rayleigh: 2.0, mie: 0.0012, mieG: 0.96,
    cloud: 0.34, storm: 0, night: 0, twilight: 0.12,
    exposure: 0.42, fog: 0.00016, sea: 0.30, rain: 0, wind: 6,
    deep: [0.006, 0.040, 0.070], scatter: [0.05, 0.36, 0.34], bloom: 0.55, sunK: 3.4,
  },
  sunset: {
    name: 'Захід сонця', sunElev: 0.9, sunAz: 6, moonElev: -10, moonAz: 186,
    turbidity: 6, rayleigh: 2.6, mie: 0.0042, mieG: 0.93,
    cloud: 0.42, storm: 0, night: 0.0, twilight: 0.35,
    exposure: 0.5, fog: 0.0002, sea: 0.45, rain: 0, wind: 8,
    deep: [0.006, 0.030, 0.055], scatter: [0.07, 0.30, 0.30], bloom: 0.65, sunK: 3.0,
  },
  dusk: {
    name: 'Сутінки', sunElev: -4.5, sunAz: 2, moonElev: 12, moonAz: 170,
    turbidity: 6, rayleigh: 3.0, mie: 0.006, mieG: 0.85,
    cloud: 0.36, storm: 0, night: 0.45, twilight: 1.0,
    exposure: 1.05, fog: 0.00022, sea: 0.58, rain: 0, wind: 9,
    deep: [0.004, 0.018, 0.040], scatter: [0.04, 0.14, 0.20], bloom: 0.7, sunK: 2.0,
  },
  night: {
    name: 'Місячна ніч', sunElev: -22, sunAz: -10, moonElev: 24, moonAz: 165,
    turbidity: 3, rayleigh: 2.0, mie: 0.004, mieG: 0.8,
    cloud: 0.28, storm: 0, night: 1.0, twilight: 0.0,
    exposure: 1.25, fog: 0.00025, sea: 0.68, rain: 0, wind: 10,
    deep: [0.002, 0.008, 0.020], scatter: [0.02, 0.06, 0.10], bloom: 0.85, sunK: 0.0,
  },
  storm: {
    name: 'Шторм', sunElev: -14, sunAz: -10, moonElev: 30, moonAz: 160,
    turbidity: 10, rayleigh: 1.0, mie: 0.01, mieG: 0.7,
    cloud: 1.0, storm: 1.0, night: 0.85, twilight: 0.0,
    exposure: 1.35, fog: 0.0011, sea: 1.0, rain: 1.0, wind: 18,
    deep: [0.003, 0.010, 0.014], scatter: [0.03, 0.08, 0.08], bloom: 0.8, sunK: 0.0,
  },
  dawn: {
    name: 'Світанок', sunElev: 3.5, sunAz: 175, moonElev: -10, moonAz: 0,
    turbidity: 2.2, rayleigh: 2.8, mie: 0.0016, mieG: 0.95,
    cloud: 0.3, storm: 0, night: 0.05, twilight: 0.25,
    exposure: 0.55, fog: 0.00028, sea: 0.5, rain: 0, wind: 7,
    deep: [0.006, 0.032, 0.062], scatter: [0.06, 0.30, 0.34], bloom: 0.6, sunK: 3.0,
  },
  day: {
    name: 'Тропічний день', sunElev: 48, sunAz: 30, moonElev: -30, moonAz: 200,
    turbidity: 2.6, rayleigh: 1.2, mie: 0.004, mieG: 0.8,
    cloud: 0.3, storm: 0, night: 0, twilight: 0,
    exposure: 0.36, fog: 0.00012, sea: 0.4, rain: 0, wind: 7,
    deep: [0.004, 0.06, 0.11], scatter: [0.02, 0.45, 0.42], bloom: 0.4, sunK: 4.2,
  },
};

export const STAGE_ORDER = ['golden', 'sunset', 'dusk', 'night', 'storm', 'dawn'];

const NUM_KEYS = ['sunElev', 'sunAz', 'moonElev', 'moonAz', 'turbidity', 'rayleigh', 'mie', 'mieG', 'cloud', 'storm', 'night', 'twilight', 'exposure', 'fog', 'sea', 'rain', 'wind', 'bloom', 'sunK'];

function lerpAngle(a, b, t) {
  let d = ((b - a + 540) % 360) - 180;
  return a + d * t;
}

export class Environment {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.cur = this._clone(PRESETS.golden);
    this.from = this._clone(PRESETS.golden);
    this.to = PRESETS.golden;
    this.t = 1;
    this.dur = 1;
    this.seaBonus = 0;

    this.sunDir = new THREE.Vector3();
    this.moonDir = new THREE.Vector3();
    this.keyDir = new THREE.Vector3();
    this.keyColor = new THREE.Color();
    this.ambient = new THREE.Color();
    this.fogColor = new THREE.Color();
    this.sunColor = new THREE.Color();
    this.deep = new THREE.Color();
    this.scatter = new THREE.Color();
    this.sunVisible = 1;
    this.flash = 0;
    this.flashDir = skyUniforms.uFlashDir.value;
    this._nextBolt = 6;
    this.onLightning = null;

    // Світло для звичайних (PBR) матеріалів
    this.keyLight = new THREE.DirectionalLight(0xffffff, 3);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    const sc = this.keyLight.shadow.camera;
    sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 220;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.04;
    scene.add(this.keyLight, this.keyLight.target);
    this.hemi = new THREE.HemisphereLight(0x88aaff, 0x0a1a22, 0.2);
    scene.add(this.hemi);
    this.flashLight = new THREE.DirectionalLight(0xc8d4ff, 0);
    scene.add(this.flashLight);

    scene.fog = new THREE.FogExp2(0x000000, 0.0002);

    // Карта оточення з неба
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envScene.add(createSkyDome(50, { env: true }));
    this.envRT = null;
    this._envTimer = 0;
    this._envDirty = true;

    this.p = { sunDir: this.sunDir, rayleigh: 1, turbidity: 1, mie: 0.005, mieG: 0.8, twilight: 0, night: 0, storm: 0 };
    this._apply();
  }

  _clone(p) { const o = {}; for (const k of NUM_KEYS) o[k] = p[k]; o.deep = p.deep.slice(); o.scatter = p.scatter.slice(); o.name = p.name; return o; }

  set(name, duration = 0) {
    const target = PRESETS[name] || PRESETS.golden;
    this.presetName = name;
    if (duration <= 0) {
      this.cur = this._clone(target); this.from = this._clone(target); this.to = target; this.t = 1;
      this._envDirty = true;
      this._apply();
      this.updateEnvMap(true);
      return;
    }
    this.from = this._clone(this.cur);
    this.to = target; this.t = 0; this.dur = duration;
  }

  get name() { return this.to.name; }

  update(dt, time, focus) {
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / this.dur);
      const s = this.t * this.t * (3 - 2 * this.t);
      for (const k of NUM_KEYS) {
        if (k === 'sunAz' || k === 'moonAz') this.cur[k] = lerpAngle(this.from[k], this.to[k], s);
        else this.cur[k] = this.from[k] + (this.to[k] - this.from[k]) * s;
      }
      for (let i = 0; i < 3; i++) {
        this.cur.deep[i] = this.from.deep[i] + (this.to.deep[i] - this.from.deep[i]) * s;
        this.cur.scatter[i] = this.from.scatter[i] + (this.to.scatter[i] - this.from.scatter[i]) * s;
      }
      this._envDirty = true;
    }
    skyUniforms.uTime.value = time;

    // Блискавки
    if (this.cur.storm > 0.6) {
      this._nextBolt -= dt;
      if (this._nextBolt <= 0) {
        this._nextBolt = 4 + Math.random() * 9;
        this.strike(focus);
      }
    }
    if (this._flashSeq) {
      this._flashSeq.t += dt;
      const t = this._flashSeq.t;
      let f = 0;
      for (const [st, len, amp] of this._flashSeq.pulses) if (t >= st && t < st + len) f = Math.max(f, amp * (1 - (t - st) / len));
      this.flash = f;
      if (t > 1.2) this._flashSeq = null;
    } else this.flash = 0;
    skyUniforms.uFlash.value = this.flash;

    this._apply();

    // Тінь слідує за катером
    if (focus) {
      this.keyLight.target.position.copy(focus);
      this.keyLight.position.copy(focus).addScaledVector(this.keyDir, 120);
    }

    this._envTimer -= dt;
    if (this._envDirty && this._envTimer <= 0) this.updateEnvMap();
  }

  strike(focus) {
    const ang = Math.random() * Math.PI * 2;
    this.flashDir.set(Math.sin(ang), 0.25 + Math.random() * 0.2, Math.cos(ang)).normalize();
    const pulses = [[0, 0.07, 1.6], [0.1, 0.05, 0.7], [0.18, 0.22, 1.25]];
    if (Math.random() < 0.5) pulses.push([0.5, 0.15, 0.8]);
    this._flashSeq = { t: 0, pulses };
    const dist = 500 + Math.random() * 900;
    if (this.onLightning) this.onLightning(ang, dist, focus);
  }

  _apply() {
    const c = this.cur;
    const se = c.sunElev * D2R, sa = c.sunAz * D2R;
    this.sunDir.set(Math.sin(sa) * Math.cos(se), Math.sin(se), Math.cos(sa) * Math.cos(se));
    const me = c.moonElev * D2R, ma = c.moonAz * D2R;
    this.moonDir.set(Math.sin(ma) * Math.cos(me), Math.sin(me), Math.cos(ma) * Math.cos(me));

    const u = skyUniforms;
    u.uSunDir.value.copy(this.sunDir);
    u.uMoonDir.value.copy(this.moonDir);
    u.uRayleigh.value = c.rayleigh;
    u.uTurbidity.value = c.turbidity;
    u.uMie.value = c.mie;
    u.uMieG.value = c.mieG;
    u.uNight.value = c.night;
    u.uStorm.value = c.storm;
    u.uCloud.value = c.cloud;
    u.uTwilight.value = c.twilight;

    const p = this.p;
    p.rayleigh = c.rayleigh; p.turbidity = c.turbidity; p.mie = c.mie; p.mieG = c.mieG;
    p.twilight = c.twilight; p.night = c.night; p.storm = c.storm;

    // Сонце / місяць
    sunTransmittance(p, this.sunColor);
    this.sunVisible = THREE.MathUtils.smoothstep(this.sunDir.y, -0.035, 0.03);
    const sunAmt = this.sunVisible * (1 - c.storm * 0.9);
    const moonAmt = c.night * (1 - c.storm * 0.75) * THREE.MathUtils.smoothstep(this.moonDir.y, -0.02, 0.1);
    if (sunAmt >= moonAmt * 0.05 && this.sunDir.y > -0.03) {
      this.keyDir.copy(this.sunDir);
      if (this.keyDir.y < 0.02) this.keyDir.y = 0.02;
      this.keyDir.normalize();
      this.keyColor.copy(this.sunColor).multiplyScalar(c.sunK * sunAmt);
    } else {
      this.keyDir.copy(this.moonDir).normalize();
      this.keyColor.setRGB(0.55, 0.66, 0.9).multiplyScalar(0.55 * moonAmt);
    }

    // Навколишнє світло та туман
    const tmp = new THREE.Color();
    skyAtmosphereJS(new THREE.Vector3(0, 1, 0), p, this.ambient);
    let fr = 0, fg = 0, fb = 0;
    const N = 8;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      skyAtmosphereJS({ x: Math.sin(a), y: 0.04, z: Math.cos(a) }, p, tmp);
      fr += tmp.r; fg += tmp.g; fb += tmp.b;
    }
    this.fogColor.setRGB(fr / N, fg / N, fb / N);
    this.ambient.lerp(this.fogColor, 0.45);
    this.ambient.multiplyScalar(0.75);

    // Хмари
    const lit = u.uCloudLit.value, shade = u.uCloudShade.value;
    lit.copy(this.sunColor).multiplyScalar(1.25 * this.sunVisible).add(tmp.copy(this.ambient).multiplyScalar(0.9));
    lit.r += c.twilight * 0.35; lit.g += c.twilight * 0.16; lit.b += c.twilight * 0.12;
    lit.r += c.night * 0.05; lit.g += c.night * 0.06; lit.b += c.night * 0.09;
    shade.copy(this.ambient).multiplyScalar(0.62).add(tmp.copy(this.sunColor).multiplyScalar(0.12 * this.sunVisible));
    shade.r += c.twilight * 0.08; shade.g += c.twilight * 0.04; shade.b += c.twilight * 0.08;

    this.deep.setRGB(c.deep[0], c.deep[1], c.deep[2]);
    this.scatter.setRGB(c.scatter[0], c.scatter[1], c.scatter[2]);

    // Світло для PBR
    this.keyLight.color.copy(this.keyColor);
    this.keyLight.intensity = 1;
    this.keyLight.castShadow = this.keyColor.r + this.keyColor.g + this.keyColor.b > 0.15;
    this.hemi.color.copy(this.ambient).multiplyScalar(1.2);
    this.hemi.groundColor.copy(this.deep).multiplyScalar(2.0);
    this.hemi.intensity = 0.35 + c.night * 0.9;
    this.flashLight.intensity = this.flash * 4.0 * c.storm;
    this.flashLight.position.copy(this.flashDir).multiplyScalar(100);

    this.scene.fog.color.copy(this.fogColor);
    this.scene.fog.density = c.fog * 1.1;
    this.renderer.toneMappingExposure = c.exposure;
  }

  updateEnvMap(force) {
    if (!force && !this._envDirty) return;
    this._envDirty = false;
    this._envTimer = 0.5;
    const old = this.envRT;
    this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 100, { size: 128 });
    this.scene.environment = this.envRT.texture;
    if (old) old.dispose();
  }

  get sea() { return this.cur.sea + this.seaBonus; }
}
