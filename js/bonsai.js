import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

const SEASONS = {
  spring: {
    bg: 0x111a16, fog: 0x111a16, trunk: 0x4a3826,
    leaves: [0x8fc46f, 0xaedf8c, 0x6f9e57, 0xb8e6a0],
    leafOpacity: 1.0,
  },
  summer: {
    bg: 0x0d1511, fog: 0x0d1511, trunk: 0x46351f,
    leaves: [0x4f7d43, 0x6f9e57, 0x3e5f38, 0x87b06a],
    leafOpacity: 1.0,
  },
  autumn: {
    bg: 0x15100b, fog: 0x15100b, trunk: 0x3f2e1e,
    leaves: [0xd98e4b, 0xc46b26, 0xe3a455, 0xb4522a],
    leafOpacity: 0.95,
  },
  winter: {
    bg: 0x0e1318, fog: 0x0e1318, trunk: 0x3a3f45,
    leaves: [0xb8c4cc, 0x93a1ab, 0xd8dee4, 0x7f8b95],
    leafOpacity: 0.25,
  },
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

export function createBonsai() {
  const group = new THREE.Group();
  const disposables = [];
  const state = {
    season: 'spring',
    wind: 1.0,
    seed: Math.floor(Math.random() * 1e9),
    autoRotate: false,
  };

  const uniforms = {
    uTime: { value: 0 },
    uWind: { value: 1.0 },
  };

  // ---- branch geometry: unit cylinder, base at y=0, tip at y=1 ----
  const branchGeo = new THREE.CylinderGeometry(0.42, 1, 1, 7, 1);
  branchGeo.translate(0, 0.5, 0);
  disposables.push(branchGeo);

  const branchMat = new THREE.MeshStandardMaterial({
    color: SEASONS.spring.trunk,
    roughness: 0.95,
    metalness: 0.0,
  });
  branchMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWind = uniforms.uWind;
    // declare the custom instance attributes + uniforms at global scope
    shader.vertexShader = shader.vertexShader.replace(
      '#define STANDARD',
      `#define STANDARD

      attribute float aPhase;
      attribute float aSway;
      uniform float uTime;
      uniform float uWind;`
    );
    // inject the sway into `transformed`, right after it is initialized
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec3 instOrigin = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      float swayAmp = uWind * (0.015 + instOrigin.y * 0.03) * aSway;
      transformed += vec3(
        sin(uTime * 1.5 * uWind + aPhase + instOrigin.y * 1.7),
        sin(uTime * 0.8 * uWind + aPhase * 1.7) * 0.25,
        cos(uTime * 1.15 * uWind + aPhase * 1.3 + instOrigin.y * 1.3)
      ) * swayAmp * (0.3 + 0.7 * position.y);`
    );
  };
  disposables.push(branchMat);

  const MAX_BRANCHES = 4096;
  const branchMesh = new THREE.InstancedMesh(branchGeo, branchMat, MAX_BRANCHES);
  branchMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const aPhaseAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BRANCHES), 1);
  const aSwayAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BRANCHES), 1);
  aPhaseAttr.setUsage(THREE.DynamicDrawUsage);
  aSwayAttr.setUsage(THREE.DynamicDrawUsage);
  branchMesh.geometry.setAttribute('aPhase', aPhaseAttr);
  branchMesh.geometry.setAttribute('aSway', aSwayAttr);
  group.add(branchMesh);

  // ---- leaves ----
  const leafMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWind: { value: 1.0 },
      uAlpha: { value: 1.0 },
    },
    vertexShader: `
      attribute float aPhase;
      attribute float aSize;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uWind;
      varying vec3 vColor;
      void main() {
        vec3 p = position;
        float amp = uWind * (0.02 + p.y * 0.03);
        p.x += sin(uTime * 1.4 * uWind + aPhase * 10.0) * amp;
        p.z += cos(uTime * 1.1 * uWind + aPhase * 13.0) * amp;
        vColor = aColor;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = aSize * (160.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      uniform float uAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        float a = smoothstep(0.5, 0.08, d);
        if (a < 0.01) discard;
        gl_FragColor = vec4(vColor, a * uAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  disposables.push(leafMat);

  const MAX_LEAVES = 8000;
  const leafGeo = new THREE.BufferGeometry();
  leafGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_LEAVES * 3), 3));
  leafGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(MAX_LEAVES * 3), 3));
  leafGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(MAX_LEAVES), 1));
  leafGeo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(MAX_LEAVES), 1));
  leafGeo.setDrawRange(0, 0);
  const leafMesh = new THREE.Points(leafGeo, leafMat);
  group.add(leafMesh);

  // ---- ground ----
  const groundMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x0c110e) },
      uFogColor: { value: new THREE.Color(SEASONS.spring.fog) },
      uFogNear: { value: 9.0 },
      uFogFar: { value: 29.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        vec3 col = mix(uColor, uFogColor, smoothstep(0.3, 1.0, r));
        float n = sin(vWorld.x * 3.1 + vWorld.z * 2.7) * 0.5
                + sin(vWorld.x * 1.3 - vWorld.z * 2.1) * 0.5;
        col += n * 0.012;
        float fog = smoothstep(uFogNear, uFogFar, distance(cameraPosition, vWorld));
        col = mix(col, uFogColor, fog);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    fog: false,
  });
  disposables.push(groundMat);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(26, 72), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  group.add(ground);
  disposables.push(ground.geometry);

  // ---- stone pedestal + scattered stones ----
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x555a5f,
    roughness: 1.0,
    metalness: 0.0,
    flatShading: true,
  });
  disposables.push(stoneMat);

  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.72, 0.45, 28), stoneMat);
  pedestal.position.y = 0.22;
  group.add(pedestal);
  disposables.push(pedestal.geometry);

  // ---- lighting ----
  const hemi = new THREE.HemisphereLight(0x8fa3b8, 0x1a1410, 0.55);
  group.add(hemi);

  const sun = new THREE.DirectionalLight(0xffd9a0, 2.4);
  sun.position.set(4.5, 6.5, 2.5);
  group.add(sun);

  // ---- tree generation ----

  function generateTree(rng) {
    const branches = [];
    const MIN_R = 0.008;

    function branch(pos, dir, len, radius, depth) {
      branches.push({ pos, dir, len, radius, depth });
      if (depth <= 0 || radius < MIN_R) return;
      let n;
      if (depth >= 7) n = 1;
      else if (depth >= 4) n = rng() < 0.5 ? 3 : 2;
      else n = rng() < 0.35 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const angle = 0.4 + rng() * 0.55;
        const axis = new THREE.Vector3(rng() * 2 - 1, rng() * 0.6 - 0.3, rng() * 2 - 1).normalize();
        const nd = dir.clone().applyAxisAngle(axis, angle).normalize();
        nd.y = Math.max(nd.y, 0.03);
        nd.normalize();
        const newPos = pos.clone().addScaledVector(dir, len);
        branch(newPos, nd, len * (0.52 + rng() * 0.22), radius * (0.58 + rng() * 0.16), depth - 1);
      }
    }

    const trunkDir = new THREE.Vector3(rng() * 0.5 - 0.25, 1, rng() * 0.5 - 0.25).normalize();
    branch(new THREE.Vector3(0, 0, 0), trunkDir, 1.0 + rng() * 0.5, 0.15 + rng() * 0.03, 8);
    return branches;
  }

  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3();

  function grow() {
    const rng = mulberry32(state.seed);
    const branches = generateTree(rng);
    const n = Math.min(branches.length, MAX_BRANCHES);

    branchMesh.count = n;
    const matrices = branchMesh.instanceMatrix.array;
    const phases = aPhaseAttr.array;
    const sways = aSwayAttr.array;

    for (let i = 0; i < n; i++) {
      const b = branches[i];
      _p.copy(b.pos);
      _q.setFromUnitVectors(UP, b.dir);
      _s.set(b.radius, b.len, b.radius);
      _m.compose(_p, _q, _s);
      matrices.set(_m.elements, i * 16);
      phases[i] = rng() * Math.PI * 2;
      sways[i] = Math.min(1.5, Math.max(0.3, 0.12 / b.radius));
    }

    branchMesh.instanceMatrix.needsUpdate = true;
    aPhaseAttr.needsUpdate = true;
    aSwayAttr.needsUpdate = true;

    // ---- leaves: clusters at branch tips ----
    const positions = leafGeo.getAttribute('position').array;
    const colors = leafGeo.getAttribute('aColor').array;
    const sizes = leafGeo.getAttribute('aSize').array;
    const phasesL = leafGeo.getAttribute('aPhase').array;
    const paletteIdx = [];
    const c = new THREE.Color();
    let lp = 0;

    for (const b of branches) {
      if (b.depth > 1) continue;
      const tip = b.pos.clone().addScaledVector(b.dir, b.len);
      const count = 6 + Math.floor(rng() * 5);
      for (let i = 0; i < count; i++) {
        if (lp >= MAX_LEAVES) break;
        const off = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1)
          .normalize()
          .multiplyScalar(0.05 + rng() * 0.09);
        positions[lp * 3] = tip.x + off.x;
        positions[lp * 3 + 1] = tip.y + off.y;
        positions[lp * 3 + 2] = tip.z + off.z;
        const idx = Math.floor(rng() * 4);
        paletteIdx.push(idx);
        c.set(SEASONS[state.season].leaves[idx]);
        colors[lp * 3] = c.r;
        colors[lp * 3 + 1] = c.g;
        colors[lp * 3 + 2] = c.b;
        sizes[lp] = 0.5 + rng() * 0.9;
        phasesL[lp] = rng() * Math.PI * 2;
        lp++;
      }
    }

    leafGeo.setDrawRange(0, lp);
    leafGeo.getAttribute('position').needsUpdate = true;
    leafGeo.getAttribute('aColor').needsUpdate = true;
    leafGeo.getAttribute('aSize').needsUpdate = true;
    leafGeo.getAttribute('aPhase').needsUpdate = true;

    state.leafPaletteIdx = paletteIdx;
    state.leafCount = lp;
  }

  function applySeason(name) {
    const p = SEASONS[name];
    state.season = name;
    scene.background = new THREE.Color(p.bg);
    scene.fog.color.set(p.fog);
    branchMat.color.set(p.trunk);
    groundMat.uniforms.uColor.value.set(p.fog).multiplyScalar(0.55);
    groundMat.uniforms.uFogColor.value.set(p.fog);
    leafMat.uniforms.uAlpha.value = p.leafOpacity;

    const colorAttr = leafGeo.getAttribute('aColor');
    const c = new THREE.Color();
    if (colorAttr) {
      const n = state.leafCount || 0;
      for (let i = 0; i < n; i++) {
        c.set(p.leaves[state.leafPaletteIdx[i]]);
        colorAttr.setXYZ(i, c.r, c.g, c.b);
      }
      colorAttr.needsUpdate = true;
    }
    leafGeo.setDrawRange(0, Math.floor((state.leafCount || 0) * p.leafOpacity));
  }

  // ---- public API ----

  let scene = null;
  let controls = null;
  let camera = null;

  return {
    name: 'bonsai',
    caption:
      'a tree is a recursion that learned patience — each branch asks what it would become, and answers in wood',
    panel: [
      {
        type: 'segment',
        label: 'season',
        value: 'spring',
        options: [
          { label: 'spring', value: 'spring' },
          { label: 'summer', value: 'summer' },
          { label: 'autumn', value: 'autumn' },
          { label: 'winter', value: 'winter' },
        ],
      },
      {
        type: 'range',
        label: 'wind',
        name: 'wind',
        min: 0,
        max: 3,
        step: 0.05,
        value: 1.0,
        format: (v) => v.toFixed(1),
      },
      {
        type: 'buttons',
        actions: [
          { label: 'regrow', action: 'regrow' },
          { label: 'auto-rotate', action: 'rotate', name: 'rotate' },
        ],
      },
    ],
    create(sc, camera_, controls_) {
      scene = sc;
      camera = camera_;
      controls = controls_;
      scene.background = new THREE.Color(SEASONS.spring.bg);
      scene.fog = new THREE.Fog(SEASONS.spring.fog, 9, 29);
      scene.add(group);
      grow();
      applySeason('spring');
      controls.target.set(0, 1.2, 0);
      camera.position.set(4.5, 2.4, 6.5);
      controls.update();
    },
    update(dt, t) {
      uniforms.uTime.value = t;
      uniforms.uWind.value = state.wind;
      leafMat.uniforms.uTime.value = t;
      leafMat.uniforms.uWind.value = state.wind;
      controls.update();
    },
    onUI(key, value) {
      if (key === 'wind') {
        state.wind = value;
      } else if (key === 'season') {
        applySeason(value);
      }
    },
    onAction(action) {
      if (action === 'regrow') {
        state.seed = Math.floor(Math.random() * 1e9);
        grow();
      } else if (action === 'rotate') {
        state.autoRotate = !state.autoRotate;
        controls.autoRotate = state.autoRotate;
        controls.autoRotateSpeed = 0.6;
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
