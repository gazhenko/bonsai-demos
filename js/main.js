import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createBonsai } from './bonsai.js';
import { createWaves } from './waves.js';
import { createNebula } from './nebula.js';

/* ============================================================
   Renderer / camera
   ============================================================ */

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
  alpha: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 300);
camera.position.set(0, 2, 8);

const scene = new THREE.Scene();

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 2.5;
controls.maxDistance = 80;
controls.maxPolarAngle = Math.PI * 0.52;

/* ============================================================
   Bloom (HDR scene pass + separable blur mip chain + ACES)
   ============================================================ */

const FS_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const blitMat = new THREE.ShaderMaterial({
  uniforms: { uTex: { value: null } },
  vertexShader: FS_VERT,
  fragmentShader: `
    uniform sampler2D uTex;
    varying vec2 vUv;
    void main() {
      gl_FragColor = texture2D(uTex, vUv);
    }
  `,
  depthTest: false,
  depthWrite: false,
});

const blurMat = new THREE.ShaderMaterial({
  uniforms: {
    uTex: { value: null },
    uDir: { value: new THREE.Vector2(1, 0) },
    // Gaussian sigma in UV space (the mips share the same normalized UV grid, so a
    // fixed sigma gives a consistent blur radius in screen space across levels).
    // ~0.01 UV ≈ 13px glow at full resolution.
    uSigma: { value: 0.01 },
  },
  vertexShader: FS_VERT,
  fragmentShader: `
    uniform sampler2D uTex;
    uniform vec2 uDir;
    uniform float uSigma;
    varying vec2 vUv;
    void main() {
      // Full-vec4 sampling: the RGB math is identical to the standard vec3 blur,
      // and the (constant) alpha channel is carried along and discarded downstream.
      vec4 sum = vec4(0.0);
      float wSum = 0.0;
      for (int i = -4; i <= 4; i++) {
        float w = exp(-0.5 * float(i) * float(i) * 0.35);
        sum += texture2D(uTex, vUv + uDir * uSigma * float(i)) * w;
        wSum += w;
      }
      gl_FragColor = sum / wSum;
    }
  `,
  depthTest: false,
  depthWrite: false,
});

const compositeMat = new THREE.ShaderMaterial({
  uniforms: {
    uScene: { value: null },
    uMip0: { value: null },
    uMip1: { value: null },
    uMip2: { value: null },
    uStrength: { value: 1.5 },
    uThreshold: { value: 0.1 },
  },
  vertexShader: FS_VERT,
  fragmentShader: `
    uniform sampler2D uScene;
    uniform sampler2D uMip0;
    uniform sampler2D uMip1;
    uniform sampler2D uMip2;
    uniform float uStrength;
    uniform float uThreshold;
    varying vec2 vUv;

    // Exact copy of three.js ACESFilmicToneMapping (tonemapping_pars_fragment.glsl),
    // computed in vec4 so the RGB channels are identical to the standard vec3 version
    // while sampling the HDR render target as a full vec4 (the alpha channel is carried
    // along and discarded at the end). Exposure matches the no-bloom path (1.05).
    vec4 aces(vec4 color) {
      const mat4 ACESInputMat = mat4(
        vec4( 0.59719, 0.07600, 0.02840, 0.0 ),
        vec4( 0.35458, 0.90834, 0.13383, 0.0 ),
        vec4( 0.04823, 0.01566, 0.83777, 0.0 ),
        vec4( 0.0, 0.0, 0.0, 1.0 )
      );
      const mat4 ACESOutputMat = mat4(
        vec4(  1.60475, -0.10208, -0.00327, 0.0 ),
        vec4( -0.53108,  1.10813, -0.07276, 0.0 ),
        vec4( -0.07367, -0.00605,  1.07602, 0.0 ),
        vec4( 0.0, 0.0, 0.0, 1.0 )
      );
      color *= 1.05 / 0.6;
      color = ACESInputMat * color;
      vec4 a = color * (color + 0.0245786) - 0.000090537;
      vec4 b = color * (0.983729 * color + 0.4329510) + 0.238081;
      color = a / b;
      color = ACESOutputMat * color;
      return clamp(color, 0.0, 1.0);
    }

    // Exact copy of three.js sRGBTransferOETF (colorspace_pars_fragment.glsl), in vec4.
    vec4 linearToSrgb(vec4 c) {
      return mix(
        pow(c, vec4(0.41666)) * 1.055 - vec4(0.055),
        c * 12.92,
        vec4(lessThanEqual(c, vec4(0.0031308)))
      );
    }

    void main() {
      vec4 col = texture2D(uScene, vUv);
      vec4 bloom =
        texture2D(uMip0, vUv) * 0.5 +
        texture2D(uMip1, vUv) * 0.3 +
        texture2D(uMip2, vUv) * 0.2;
      bloom = max(bloom - uThreshold, vec4(0.0));
      col += bloom * uStrength;
      col = aces(col);
      float v = 1.0 - 0.3 * smoothstep(0.55, 1.0, length(vUv - 0.5) * 1.41);
      col *= v;
      // Alpha is carried along the RGB math (it ends up as sRGB of the vignette
      // factor, i.e. < 1.0 in the corners). This is harmless: the canvas is opaque
      // (renderer alpha:false) so the framebuffer alpha is never composited to the
      // page. We deliberately avoid per-channel writes and component selection here,
      // which keeps the shader robust across GPU back-ends.
      gl_FragColor = linearToSrgb(col);
    }
  `,
  depthTest: false,
  depthWrite: false,
});

const quadScene = new THREE.Scene();
const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blitMat);
quad.position.z = -1;
quadScene.add(quad);

class Bloom {
  constructor() {
    this.sceneRT = null;
    this.mips = [];
    this.temps = [];
    this.rtType = THREE.HalfFloatType;
  }

  resize() {
    const w = renderer.domElement.width;
    const h = renderer.domElement.height;
    const make = (w_, h_) =>
      new THREE.WebGLRenderTarget(w_, h_, {
        type: this.rtType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      });
    if (this.sceneRT) this.sceneRT.dispose();
    this.sceneRT = make(w, h);
    this.mips = [
      make(Math.max(4, Math.ceil(w / 2)), Math.max(4, Math.ceil(h / 2))),
      make(Math.max(4, Math.ceil(w / 4)), Math.max(4, Math.ceil(h / 4))),
      make(Math.max(4, Math.ceil(w / 8)), Math.max(4, Math.ceil(h / 8))),
    ];
    this.temps = this.mips.map((m) => make(m.width, m.height));
  }

  render(scene, camera) {
    const r = renderer;
    r.toneMapping = THREE.NoToneMapping;

    // 1. scene -> linear HDR RT
    r.render(scene, camera, this.sceneRT);

    // 2. downsample mip chain (bilinear sampling does the filtering)
    for (let i = 0; i < this.mips.length; i++) {
      blitMat.uniforms.uTex.value = this.sceneRT.texture;
      quad.material = blitMat;
      r.render(quadScene, quadCamera, this.mips[i]);
    }

    // 3. separable gaussian blur on each level
    for (let i = 0; i < this.mips.length; i++) {
      blurMat.uniforms.uTex.value = this.mips[i].texture;
      blurMat.uniforms.uDir.value.set(1, 0);
      quad.material = blurMat;
      r.render(quadScene, quadCamera, this.temps[i]);

      blurMat.uniforms.uTex.value = this.temps[i].texture;
      blurMat.uniforms.uDir.value.set(0, 1);
      r.render(quadScene, quadCamera, this.mips[i]);
    }

    // 4. composite: bloom + ACES + vignette + sRGB
    compositeMat.uniforms.uScene.value = this.sceneRT.texture;
    compositeMat.uniforms.uMip0.value = this.mips[0].texture;
    compositeMat.uniforms.uMip1.value = this.mips[1].texture;
    compositeMat.uniforms.uMip2.value = this.mips[2].texture;
    quad.material = compositeMat;
    r.render(quadScene, quadCamera, null);
  }

  dispose() {
    this.sceneRT.dispose();
    this.mips.forEach((m) => m.dispose());
    this.temps.forEach((m) => m.dispose());
  }
}

const bloom = new Bloom();

/* ============================================================
   Scenes
   ============================================================ */

const SCENES = {
  bonsai: createBonsai(),
  waves: createWaves(),
  nebula: createNebula(),
};

let current = null;
let bloomEnabled = true;

const panelEl = document.getElementById('panel');
const captionEl = document.getElementById('caption');
const loadingEl = document.getElementById('loading');

function buildPanel(spec) {
  panelEl.innerHTML = '';
  const h2 = document.createElement('h2');
  h2.textContent = spec.name;
  panelEl.appendChild(h2);

  for (const item of spec.panel) {
    const control = document.createElement('div');
    control.className = 'control';

    if (item.type === 'segment') {
      const label = document.createElement('label');
      label.textContent = item.label;
      const row = document.createElement('div');
      row.className = 'seg';
      for (const opt of item.options) {
        const b = document.createElement('button');
        b.textContent = opt.label;
        if (opt.value === item.value) b.classList.add('active');
        b.addEventListener('click', () => {
          row.querySelectorAll('button').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
          current.onUI(item.label, opt.value);
        });
        row.appendChild(b);
      }
      control.appendChild(label);
      control.appendChild(row);
    } else if (item.type === 'range') {
      const label = document.createElement('label');
      label.textContent = item.label;
      const val = document.createElement('span');
      val.className = 'val';
      label.appendChild(val);
      const input = document.createElement('input');
      input.type = 'range';
      input.min = item.min;
      input.max = item.max;
      input.step = item.step;
      input.value = item.value;
      const fmt = (v) => (typeof item.format === 'function' ? item.format(v) : String(v));
      val.textContent = fmt(item.value);
      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        val.textContent = fmt(v);
        current.onUI(item.name, v);
      });
      control.appendChild(label);
      control.appendChild(input);
    } else if (item.type === 'buttons') {
      control.classList.add('row');
      for (const a of item.actions) {
        const b = document.createElement('button');
        b.className = 'btn';
        b.textContent = a.label;
        if (a.active) b.classList.add('active');
        b.addEventListener('click', () => {
          if (a.name) {
            const on = !b.classList.contains('active');
            b.classList.toggle('active', on);
            current.onAction(a.action);
          } else {
            current.onAction(a.action);
          }
        });
        control.appendChild(b);
      }
    }

    panelEl.appendChild(control);
  }
}

function switchScene(name) {
  if (current) current.dispose();
  current = SCENES[name];
  current.create(scene, camera, controls, renderer);
  buildPanel(current);
  captionEl.classList.add('fading');
  setTimeout(() => {
    captionEl.textContent = current.caption;
    captionEl.classList.remove('fading');
  }, 250);
}

function setBloom(enabled) {
  bloomEnabled = enabled;
  renderer.toneMapping = enabled ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  document.getElementById('bloom-btn').classList.toggle('active', enabled);
}

/* ============================================================
   UI wiring
   ============================================================ */

document.getElementById('tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (tab) switchScene(tab.dataset.scene);
});

document.getElementById('bloom-btn').addEventListener('click', () => {
  setBloom(!bloomEnabled);
});

document.getElementById('fs-btn').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen();
});

window.addEventListener('keydown', (e) => {
  if (e.key === '1') switchScene('bonsai');
  else if (e.key === '2') switchScene('waves');
  else if (e.key === '3') switchScene('nebula');
  else if (e.key === 'b') setBloom(!bloomEnabled);
  else if (e.key === 'f') document.getElementById('fs-btn').click();
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  bloom.resize();
});

/* ============================================================
   Main loop
   ============================================================ */

const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  if (current) current.update(dt, t);

  if (bloomEnabled) {
    bloom.render(scene, camera);
  } else {
    renderer.render(scene, camera, null);
  }
}

switchScene('bonsai');
bloom.resize();
animate();

// fade out the loading overlay once the first frame is rendered
requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    loadingEl.classList.add('hidden');
  });
});
