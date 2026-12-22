import * as THREE from 'three';

const PALETTES = {
  teal: { core: 0xffd9a0, c0: 0x2de0c8, c1: 0x4a6cf7, c2: 0xb06cff },
  magenta: { core: 0xffd1ff, c0: 0xff4fd8, c1: 0xc04dff, c2: 0x4f6bff },
  emerald: { core: 0xd6ffe8, c0: 0x2ee6a0, c1: 0x1fbfa8, c2: 0x4f8bff },
};

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const POINT_VERTEX = `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aPhase;
  attribute float aTwinkle;
  uniform float uTime;
  varying vec3 vColor;
  varying float vTw;
  void main() {
    float tw = 0.7 + 0.3 * sin(uTime * aTwinkle + aPhase);
    vColor = aColor;
    vTw = tw;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * tw * (140.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

const POINT_FRAGMENT = `
  varying vec3 vColor;
  varying float vTw;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    float a = smoothstep(0.5, 0.0, d);
    a *= a;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a * vTw);
  }
`;

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

export function createNebula() {
  const group = new THREE.Group();
  const coreGroup = new THREE.Group();
  group.add(coreGroup);
  const disposables = [];
  const state = { spin: 0.25, palette: 'teal', seed: 42 };

  const pointMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: POINT_VERTEX,
    fragmentShader: POINT_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  disposables.push(pointMat);

  const N = 9000;
  const pointGeo = new THREE.BufferGeometry();
  pointGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  pointGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  pointGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(N), 1));
  pointGeo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(N), 1));
  pointGeo.setAttribute('aTwinkle', new THREE.BufferAttribute(new Float32Array(N), 1));
  const points = new THREE.Points(pointGeo, pointMat);
  coreGroup.add(points);

  const starMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: POINT_VERTEX,
    fragmentShader: POINT_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  disposables.push(starMat);

  const S = 2500;
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(S * 3), 3));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(S * 3), 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(S), 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(S), 1));
  starGeo.setAttribute('aTwinkle', new THREE.BufferAttribute(new Float32Array(S), 1));
  const stars = new THREE.Points(starGeo, starMat);
  group.add(stars);

  let glowTex = makeGlowTexture();
  disposables.push(glowTex);
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(PALETTES.teal.core),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.9,
    })
  );
  disposables.push(glow.material);
  glow.scale.set(6, 6, 1);
  coreGroup.add(glow);

  const c = new THREE.Color();

  // Regenerate the whole system; positions are deterministic for a given
  // seed, so switching palettes keeps the same galaxy shape.
  function regenerate() {
    glow.material.color.set(PALETTES[state.palette].core);
    generate();
  }

  function generate() {
    const rng = mulberry32(state.seed);
    const positions = pointGeo.getAttribute('position').array;
    const colors = pointGeo.getAttribute('aColor').array;
    const sizes = pointGeo.getAttribute('aSize').array;
    const phases = pointGeo.getAttribute('aPhase').array;
    const twinkles = pointGeo.getAttribute('aTwinkle').array;

    const p = PALETTES[state.palette];
    const c0 = new THREE.Color(p.c0);
    const c1 = new THREE.Color(p.c1);
    const c2 = new THREE.Color(p.c2);
    const core = new THREE.Color(p.core);
    const arms = 3;

    for (let i = 0; i < N; i++) {
      if (rng() < 0.15) {
        // dense core
        const r = Math.pow(rng(), 3.5) * 0.9;
        const theta = rng() * Math.PI * 2;
        const phi = Math.acos(rng() * 2 - 1);
        positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = r * Math.cos(phi) * 0.45;
        positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
        c.copy(core).lerp(c0, rng() * 0.6);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      } else {
        // spiral arms
        const arm = i % arms;
        const t = rng();
        const r = 0.5 + t * t * 4.6;
        const theta =
          arm * (Math.PI * 2 / arms) + t * 5.6 + (rng() - 0.5) * 0.45;
        positions[i * 3] = r * Math.cos(theta) + (rng() - 0.5) * 0.35;
        positions[i * 3 + 1] = (rng() - 0.5) * 0.55 * (1.0 - t * 0.6);
        positions[i * 3 + 2] = r * Math.sin(theta) + (rng() - 0.5) * 0.35;
        if (t < 0.5) c.copy(c0).lerp(c1, t * 2);
        else c.copy(c1).lerp(c2, (t - 0.5) * 2);
        c.multiplyScalar(0.6 + rng() * 0.6);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      sizes[i] = 0.7 + rng() * 1.5;
      phases[i] = rng() * Math.PI * 2;
      twinkles[i] = 0.15 + rng() * 1.4;
    }

    pointGeo.attributes.position.needsUpdate = true;
    pointGeo.attributes.aColor.needsUpdate = true;
    pointGeo.attributes.aSize.needsUpdate = true;
    pointGeo.attributes.aPhase.needsUpdate = true;
    pointGeo.attributes.aTwinkle.needsUpdate = true;
  }

  function generateStars() {
    const rng = mulberry32(1234);
    const positions = starGeo.getAttribute('position').array;
    const colors = starGeo.getAttribute('aColor').array;
    const sizes = starGeo.getAttribute('aSize').array;
    const phases = starGeo.getAttribute('aPhase').array;
    const twinkles = starGeo.getAttribute('aTwinkle').array;
    for (let i = 0; i < S; i++) {
      const r = 55 + rng() * 30;
      const theta = rng() * Math.PI * 2;
      const phi = Math.acos(rng() * 2 - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const w = 0.5 + rng() * 0.5;
      colors[i * 3] = w;
      colors[i * 3 + 1] = w;
      colors[i * 3 + 2] = w;
      sizes[i] = 0.4 + rng() * 0.7;
      phases[i] = rng() * Math.PI * 2;
      twinkles[i] = 0.05 + rng() * 0.4;
    }
    starGeo.attributes.position.needsUpdate = true;
    starGeo.attributes.aColor.needsUpdate = true;
    starGeo.attributes.aSize.needsUpdate = true;
    starGeo.attributes.aPhase.needsUpdate = true;
    starGeo.attributes.aTwinkle.needsUpdate = true;
  }

  // ---- public API ----

  let scene = null;
  let controls = null;
  let camera = null;

  return {
    name: 'nebula',
    caption:
      'stars are not born — they are argued into existence by the slow gravity of dust',
    panel: [
      {
        type: 'range',
        label: 'spin',
        name: 'spin',
        min: 0,
        max: 2,
        step: 0.05,
        value: 0.25,
        format: (v) => v.toFixed(2),
      },
      {
        type: 'segment',
        label: 'palette',
        value: 'teal',
        options: [
          { label: 'teal', value: 'teal' },
          { label: 'magenta', value: 'magenta' },
          { label: 'emerald', value: 'emerald' },
        ],
      },
      {
        type: 'buttons',
        actions: [
          { label: 'regrow', action: 'regrow' },
        ],
      },
    ],
    create(sc, camera_, controls_) {
      scene = sc;
      camera = camera_;
      controls = controls_;
      scene.background = new THREE.Color(0x05060a);
      scene.fog = null;
      generate();
      generateStars();
      scene.add(group);
      controls.target.set(0, 0, 0);
      camera.position.set(0, 2.5, 17);
      controls.update();
    },
    update(dt, t) {
      pointMat.uniforms.uTime.value = t;
      starMat.uniforms.uTime.value = t;
      coreGroup.rotation.y += dt * state.spin * 0.2;
      controls.update();
    },
    onUI(key, value) {
      if (key === 'spin') state.spin = value;
      else if (key === 'palette') {
        state.palette = value;
        regenerate();
      }
    },
    onAction(action) {
      if (action === 'regrow') {
        state.seed = Math.floor(Math.random() * 1e9);
        regenerate();
      }
    },
    dispose() {
      scene.remove(group);
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
            if (m.uniforms) Object.values(m.uniforms).forEach((u) => u.value && u.value.dispose && u.value.dispose());
            m.dispose();
          });
        }
      });
      disposables.forEach((d) => d.dispose && d.dispose());
    },
  };
}
