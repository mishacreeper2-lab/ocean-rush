// Ефекти: бризки й піна в повітрі, дощ, блискавки.
import * as THREE from 'three';

export class Spray {
  constructor(max = 4000) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.kind = new Float32Array(max);
    this.n = 0;
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    this.aKind = new THREE.BufferAttribute(this.kind, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos);
    g.setAttribute('aSize', this.aSize);
    g.setAttribute('aAlpha', this.aAlpha);
    g.setAttribute('aKind', this.aKind);
    g.setDrawRange(0, 0);
    this.uniforms = {
      uScale: { value: 600 },
      uLight: { value: new THREE.Color(1, 1, 1) },
      uAmb: { value: new THREE.Color(0.4, 0.45, 0.5) },
      uKeyDir: { value: new THREE.Vector3(0, 1, 0) },
      uSpot: { value: new THREE.Color(0, 0, 0) },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */`
        attribute float aSize; attribute float aAlpha; attribute float aKind;
        uniform float uScale; uniform vec3 uKeyDir;
        varying float vA; varying float vK; varying float vFwd;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uScale / -mv.z, 1.0, 140.0);
          vA = aAlpha * smoothstep(2.5, 9.0, -mv.z); vK = aKind;
          vec3 V = normalize(cameraPosition - position);
          vFwd = pow(max(dot(-V, uKeyDir), 0.0), 6.0);
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uLight; uniform vec3 uAmb; uniform vec3 uSpot;
        varying float vA; varying float vK; varying float vFwd;
        void main(){
          vec2 p = gl_PointCoord - 0.5;
          float r = length(p) * 2.0;
          if (r > 1.0) discard;
          float a = vA;
          vec3 col;
          if (vK < 0.5) {
            a *= smoothstep(1.0, 0.15, r);
            col = uAmb * 1.25 + uLight * (0.45 + vFwd * 2.5) + uSpot;
          } else if (vK < 1.5) {
            a *= smoothstep(1.0, 0.0, r);
            col = uAmb * 1.1 + uLight * (0.3 + vFwd * 1.5) + uSpot * 0.5;
          } else {
            float ring = smoothstep(1.0, 0.75, r) * smoothstep(0.35, 0.7, r) + smoothstep(0.35, 0.0, length(p + vec2(0.15, -0.15)) * 2.0) * 0.8;
            a *= ring;
            col = vec3(1.0, 0.85, 0.6) * 2.0 + uLight * 0.5;
          }
          gl_FragColor = vec4(col, a);
        }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  emit(x, y, z, vx, vy, vz, life, size, alpha = 0.8, kind = 0) {
    let i;
    if (this.n < this.max) i = this.n++;
    else i = Math.floor(Math.random() * this.max);
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.maxLife[i] = life; this.size[i] = size; this.alpha[i] = alpha; this.kind[i] = kind;
    this._a0 = this._a0 || new Float32Array(this.max);
    this._a0[i] = alpha;
    this._s0 = this._s0 || new Float32Array(this.max);
    this._s0[i] = size;
  }

  update(dt, wind, rain) {
    const p = this.pos, v = this.vel;
    const drag = Math.exp(-dt * 0.9);
    for (let i = 0; i < this.n; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const j = --this.n;
        if (i !== j) {
          p[i * 3] = p[j * 3]; p[i * 3 + 1] = p[j * 3 + 1]; p[i * 3 + 2] = p[j * 3 + 2];
          v[i * 3] = v[j * 3]; v[i * 3 + 1] = v[j * 3 + 1]; v[i * 3 + 2] = v[j * 3 + 2];
          this.life[i] = this.life[j]; this.maxLife[i] = this.maxLife[j]; this.size[i] = this.size[j];
          this.alpha[i] = this.alpha[j]; this.kind[i] = this.kind[j]; this._a0[i] = this._a0[j]; this._s0[i] = this._s0[j];
          i--;
        }
        continue;
      }
      const k = this.kind[i];
      const g = k < 0.5 ? 9.81 : k < 1.5 ? 0.4 : -0.6;
      v[i * 3 + 1] -= g * dt;
      v[i * 3] = v[i * 3] * drag + wind.x * dt * 0.8;
      v[i * 3 + 2] = v[i * 3 + 2] * drag + wind.y * dt * 0.8;
      p[i * 3] += v[i * 3] * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += v[i * 3 + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      this.alpha[i] = this._a0[i] * Math.min(1, t * 2.5) * (k < 1.5 ? 1 : t);
      this.size[i] = this._s0[i] * (k < 0.5 ? 1 + (1 - t) * 0.8 : k < 1.5 ? 1 + (1 - t) * 1.5 : 0.6 + t * 0.4);
    }
    this.points.geometry.setDrawRange(0, this.n);
    this.aPos.needsUpdate = this.aSize.needsUpdate = this.aAlpha.needsUpdate = this.aKind.needsUpdate = true;
  }
}

export class Rain {
  constructor(count = 5000) {
    this.count = count;
    this.box = 70;
    const pos = new Float32Array(count * 6);
    this.seed = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.seed[i * 3] = Math.random(); this.seed[i * 3 + 1] = Math.random(); this.seed[i * 3 + 2] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.attr);
    this.mat = new THREE.LineBasicMaterial({ color: 0x9fb0c0, transparent: true, opacity: 0, depthWrite: false, fog: false });
    this.lines = new THREE.LineSegments(g, this.mat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 7;
    this.t = 0;
  }
  update(dt, cam, amount, wind, flash) {
    this.lines.visible = amount > 0.01;
    if (!this.lines.visible) return;
    this.t += dt;
    const B = this.box, H = 40, sp = 26;
    const p = this.attr.array;
    const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
    const wx = wind.x * 0.5, wz = wind.y * 0.5;
    const len = 0.028;
    for (let i = 0; i < this.count; i++) {
      const sx = this.seed[i * 3], sy = this.seed[i * 3 + 1], sz = this.seed[i * 3 + 2];
      const fall = (sy * H - this.t * sp * (0.85 + sz * 0.3)) % H;
      const y = ((fall + H) % H) - H * 0.35;
      const x = (((sx * B + this.t * wx - cx) % B) + B) % B - B / 2;
      const z = (((sz * B + this.t * wz - cz) % B) + B) % B - B / 2;
      const X = cx + x, Y = cy + y, Z = cz + z;
      p[i * 6] = X; p[i * 6 + 1] = Y; p[i * 6 + 2] = Z;
      p[i * 6 + 3] = X - wx * len; p[i * 6 + 4] = Y + sp * len; p[i * 6 + 5] = Z - wz * len;
    }
    this.attr.needsUpdate = true;
    this.mat.opacity = amount * (0.13 + flash * 0.3);
    this.mat.color.setRGB(0.55 + flash, 0.62 + flash, 0.72 + flash);
  }
}

export class Lightning {
  constructor(scene) {
    this.scene = scene;
    this.mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 7, 10), transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    this.mesh = null;
    this.t = 0;
  }
  strike(origin, ang, dist) {
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); }
    const x0 = origin.x + Math.sin(ang) * dist, z0 = origin.z + Math.cos(ang) * dist;
    const top = new THREE.Vector3(x0, 420, z0);
    const pts = [top.clone()];
    let p = top.clone();
    const segs = 22;
    for (let i = 1; i <= segs; i++) {
      p = p.clone();
      p.y = 420 - (420 / segs) * i;
      p.x += (Math.random() - 0.5) * 38; p.z += (Math.random() - 0.5) * 38;
      pts.push(p);
    }
    const branches = [];
    for (let b = 0; b < 3; b++) {
      const s = pts[4 + Math.floor(Math.random() * 10)].clone();
      const br = [s];
      let q = s.clone();
      for (let i = 0; i < 6; i++) { q = q.clone(); q.y -= 18 + Math.random() * 16; q.x += (Math.random() - 0.5) * 40; q.z += (Math.random() - 0.5) * 40; br.push(q); }
      branches.push(br);
    }
    const geo = new THREE.BufferGeometry();
    const pos = [];
    const camDir = new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang));
    const add = (arr, w) => {
      for (let i = 0; i < arr.length - 1; i++) {
        const a = arr[i], b = arr[i + 1];
        const d = b.clone().sub(a).normalize();
        const side = d.clone().cross(camDir).normalize().multiplyScalar(w);
        pos.push(a.x - side.x, a.y - side.y, a.z - side.z, a.x + side.x, a.y + side.y, a.z + side.z, b.x + side.x, b.y + side.y, b.z + side.z);
        pos.push(a.x - side.x, a.y - side.y, a.z - side.z, b.x + side.x, b.y + side.y, b.z + side.z, b.x - side.x, b.y - side.y, b.z - side.z);
      }
    };
    add(pts, 1.6);
    for (const br of branches) add(br, 0.8);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.scene.add(this.mesh);
    this.t = 0;
  }
  update(dt, flash) {
    if (!this.mesh) return;
    this.t += dt;
    this.mat.opacity = Math.min(1, flash * 1.2);
    if (this.t > 1.3) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh = null; }
  }
}
