// Пост-обробка: HDR-світіння, тонування ACES, лінзові відблиски від сонця, хроматична аберація,
// радіальне розмиття при прискоренні, віньєтка, плівкове зерно, спалах блискавки.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uCA: { value: 0.0 },
    uRadial: { value: 0.0 },
    uVignette: { value: 0.35 },
    uGrain: { value: 0.04 },
    uFlash: { value: 0 },
    uFade: { value: 0 },
    uSunPos: { value: new THREE.Vector2(-10, -10) },
    uSunOn: { value: 0 },
    uFlareCol: { value: new THREE.Color(1, 0.8, 0.6) },
    uSat: { value: 1.0 },
    uWet: { value: 0 },
    uDamage: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime; uniform vec2 uRes; uniform float uCA; uniform float uRadial; uniform float uVignette;
    uniform float uGrain; uniform float uFlash; uniform float uFade; uniform vec2 uSunPos; uniform float uSunOn;
    uniform vec3 uFlareCol; uniform float uSat; uniform float uWet; uniform float uDamage;
    varying vec2 vUv;
    float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

    // краплі на «лінзі» під час шторму
    vec2 drops(vec2 uv, float t){
      vec2 asp = vec2(uRes.x / uRes.y, 1.0);
      vec2 p = uv * asp * 7.0;
      vec2 id = floor(p); vec2 f = fract(p) - 0.5;
      float h = h12(id);
      float life = fract(t * (0.15 + h * 0.2) + h * 7.0);
      vec2 o = (vec2(h12(id + 1.3), h12(id + 9.1)) - 0.5) * 0.6;
      o.y += life * 0.25;
      vec2 d = f - o;
      float r = length(d * vec2(1.0, 0.8));
      float m = smoothstep(0.16, 0.05, r) * step(0.55, h) * (1.0 - life);
      return d * m * 0.35;
    }

    void main(){
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      if (uWet > 0.01) uv += drops(vUv, uTime) * uWet;
      float caAmt = uCA * dot(c, c) * 2.0 + uDamage * 0.004;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * caAmt).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * caAmt).b;
      if (uRadial > 0.001) {
        vec3 acc = col; float w = 1.0;
        for (int i = 1; i <= 7; i++) {
          float s = float(i) / 7.0 * uRadial * length(c) * 0.07;
          acc += texture2D(tDiffuse, uv - c * s).rgb; w += 1.0;
        }
        col = acc / w;
      }
      // лінзові відблиски
      if (uSunOn > 0.001) {
        float vis = 0.0;
        for (int i = 0; i < 5; i++) {
          vec2 o = vec2(float(i - 2) * 0.004, float((i * 3) % 5 - 2) * 0.004);
          vec2 sp = uSunPos + o;
          if (sp.x > 0.0 && sp.x < 1.0 && sp.y > 0.0 && sp.y < 1.0) vis += smoothstep(0.75, 0.98, lum(texture2D(tDiffuse, sp).rgb));
        }
        vis = vis / 5.0 * uSunOn;
        vec2 asp = vec2(uRes.x / uRes.y, 1.0);
        vec2 toC = (vec2(0.5) - uSunPos);
        vec3 fl = vec3(0.0);
        for (int i = 0; i < 6; i++) {
          float k = float(i);
          float tpos = 0.35 + k * 0.33;
          vec2 gp = uSunPos + toC * tpos * 1.6;
          float size = 0.02 + fract(k * 0.618) * 0.07;
          float d = length((vUv - gp) * asp);
          float ghost = smoothstep(size, size * 0.7, d) * (0.4 + 0.6 * smoothstep(size * 0.3, size, d));
          vec3 tint = mix(vec3(1.0, 0.55, 0.25), vec3(0.3, 0.7, 1.0), fract(k * 0.37));
          fl += ghost * tint * 0.045;
        }
        vec2 ds = (vUv - uSunPos) * asp;
        float streak = exp(-abs(ds.y) * 260.0) * exp(-abs(ds.x) * 4.5) * 0.28;
        float halo = smoothstep(0.32, 0.30, length(ds)) * smoothstep(0.26, 0.31, length(ds)) * 0.05;
        fl += uFlareCol * (streak + halo * vec3(0.6, 0.8, 1.0));
        col += fl * vis;
      }
      // кольорова корекція
      float l = lum(col);
      col = mix(vec3(l), col, uSat);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.18);
      // віньєтка
      float v = smoothstep(0.95, 0.25, length(c * vec2(1.0, 0.85)));
      col *= mix(1.0 - uVignette, 1.0, v);
      col = mix(col, vec3(0.5, 0.0, 0.02), uDamage * (1.0 - v) * 0.5);
      // зерно
      float n = h12(vUv * uRes + fract(uTime * 13.7) * 100.0) - 0.5;
      col += n * uGrain;
      col += vec3(0.85, 0.9, 1.0) * uFlash;
      col *= 1.0 - uFade;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class Post {
  constructor(renderer, scene, camera, quality) {
    this.renderer = renderer;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: quality === 'high' ? 4 : 0 });
    this.composer = new EffectComposer(renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.5, 0.55, 0.92);
    this.output = new OutputPass();
    this.final = new ShaderPass(FinalShader);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.output);
    this.composer.addPass(this.final);
    this.u = this.final.uniforms;
  }
  setSize(w, h, pr) {
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.u.uRes.value.set(w * pr, h * pr);
  }
  render() { this.composer.render(); }
}
