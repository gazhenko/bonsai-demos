import * as THREE from 'three';

const WAVE_VERTEX = `
  uniform float uTime;
  uniform float uEnergy;
  uniform vec2 uPointer;
  uniform float uPointerTime;
  uniform float uActive;
  varying vec3 vWorld;
  varying float vHeight;

  float heightAt(vec2 p, float t) {
    float h = 0.0;
    h += sin(p.x * 0.5 + t * 0.9 + p.y * 0.3) * 0.22;
    h += sin(p.y * 0.7 - t * 0.7 + p.x * 0.4) * 0.18;
    h += sin((p.x + p.y) * 0.28 + t * 0.5) * 0.30;
    h += sin(length(p) * 0.9 - t * 1.3) * 0.15;
    h += sin(p.x * 1.7 - p.y * 1.3 + t * 1.7) * 0.05;
    h *= uEnergy;
    float age = t - uPointerTime;
    if (uActive > 0.5 && age > 0.0 && age < 8.0) {
      float d = distance(p, uPointer);
      float ripple = sin(d * 5.0 - age * 6.0) * exp(-d * 1.3) * exp(-age * 1.1);
      h += ripple * 0.28 * uEnergy;
    }
    return h;
  }

  void main() {
    // the plane lives in local XY; after the -PI/2 rotation, world XZ == (x, -y)
    float h = heightAt(vec2(position.x, -position.y), uTime);
    vec3 p = vec3(position.x, h, position.z);
    vWorld = p;
    vHeight = h;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const WAVE_FRAGMENT = `
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform vec3 uFog;
  uniform vec3 uSun;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec3 vWorld;
  varying float vHeight;

  void main() {
    vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    vec3 V = normalize(cameraPosition - vWorld);
    float d = length(vWorld.xz) * 0.05;
    vec3 col = mix(uColorA, uColorB, smoothstep(0.0, 1.3, d));
    col += vHeight * 0.05;
    float spec = pow(max(dot(reflect(-normalize(uSun), N), V), 0.0), 48.0);
    col += spec * vec3(1.0, 0.95, 0.85) * 1.6;
    col += N.y * 0.12;
    float fog = smoothstep(uFogNear, uFogFar, distance(cameraPosition, vWorld));
    col = mix(col, uFog, fog);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const DOME_VERTEX = `
  varying vec3 vWorld;
  void main() {
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const DOME_FRAGMENT = `
  uniform vec3 uTop;
  uniform vec3 uBottom;
  uniform vec3 uHorizon;
  varying vec3 vWorld;

  void main() {
    vec3 dir = normalize(vWorld - cameraPosition);
    vec3 col = mix(uBottom, uTop, smoothstep(-0.1, 0.9, dir.y));
    float horizon = exp(-abs(dir.y) * 4.0);
    col += uHorizon * horizon * 0.35;
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createWaves() {
  const group = new THREE.Group();
  const disposables = [];
  const state = { energy: 1.0, hue: 190, ripples: true };

  const uniforms = {
    uTime: { value: 0 },
    uEnergy: { value: 1.0 },
    uPointer: { value: new THREE.Vector2(0, 0) },
    uPointerTime: { value: -10 },
    uActive: { value: 0 },
    uColorA: { value: new THREE.Color() },
    uColorB: { value: new THREE.Color() },
    uFog: { value: new THREE.Color() },
    uSun: { value: new THREE.Vector3(0.4, 0.8, -0.3) },
    uFogNear: { value: 14.0 },
    uFogFar: { value: 34.0 },
  };

  const waveMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WAVE_VERTEX,
    fragmentShader: WAVE_FRAGMENT,
    fog: false,
  });
  disposables.push(waveMat);

  const waveGeo = new THREE.PlaneGeometry(70, 70, 180, 180);
  const wave = new THREE.Mesh(waveGeo, waveMat);
  wave.rotation.x = -Math.PI / 2;
  group.add(wave);
  disposables.push(waveGeo);

  const domeMat = new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color() },
      uBottom: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
    },
    vertexShader: DOME_VERTEX,
    fragmentShader: DOME_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  disposables.push(domeMat);

  const dome = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), domeMat);
  group.add(dome);
  disposables.push(dome.geometry);

  function applyHue(h) {
    const a = new THREE.Color().setHSL(h / 360, 0.6, 0.1);
    const b = new THREE.Color().setHSL(h / 360, 0.65, 0.42);
    const fog = new THREE.Color().setHSL(h / 360, 0.5, 0.06);
    uniforms.uColorA.value.copy(a);
    uniforms.uColorB.value.copy(b);
    uniforms.uFog.value.copy(fog);
    domeMat.uniforms.uTop.value.setHSL(h / 360, 0.45, 0.05);
    domeMat.uniforms.uBottom.value.setHSL(h / 360, 0.55, 0.04);
    domeMat.uniforms.uHorizon.value.setHSL(h / 360, 0.6, 0.35);
    scene.background = fog;
  }

  // ---- pointer -> ripples ----

  const raycaster = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hitPoint = new THREE.Vector3();
  let camera = null;
  let scene = null;
  let controls = null;
  let canvas = null;
  let clockTime = 0;

  function onPointer(e) {
    if (!state.ripples) return;
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(ndc, camera);
    if (raycaster.ray.intersectPlane(plane, hitPoint)) {
      uniforms.uPointer.value.set(hitPoint.x, hitPoint.z);
      uniforms.uPointerTime.value = clockTime;
      uniforms.uActive.value = 1;
    }
  }

  const onPointerMove = (e) => onPointer(e);
  const onTouchStart = (e) => onPointer(e);

  // ---- public API ----

  return {
    name: 'waves',
    caption:
      'the sea is a conversation between gravity and wind — it never finishes, and it never repeats',
    panel: [
      {
        type: 'range',
        label: 'energy',
        name: 'energy',
        min: 0,
        max: 2.5,
        step: 0.05,
        value: 1.0,
        format: (v) => v.toFixed(1),
      },
      {
        type: 'range',
        label: 'hue',
        name: 'hue',
        min: 0,
        max: 360,
        step: 1,
        value: 190,
        format: (v) => v + '°',
      },
      {
        type: 'buttons',
        actions: [
          { label: 'ripples', action: 'ripples', name: 'ripples', active: true },
        ],
      },
    ],
    create(sc, camera_, controls_, renderer_) {
      scene = sc;
      camera = camera_;
      controls = controls_;
      canvas = renderer_.domElement;
      scene.fog = new THREE.Fog(0x061014, 14, 34);
      applyHue(state.hue);
      scene.add(group);
      document.addEventListener('pointermove', onPointerMove);
      document.addEventListener('touchstart', onTouchStart, { passive: true });
      controls.target.set(0, 0, 0);
      camera.position.set(0, 7, 15);
      controls.update();
    },
    update(dt, t) {
      clockTime = t;
      uniforms.uTime.value = t;
      uniforms.uEnergy.value = state.energy;
      controls.update();
    },
    onUI(key, value) {
      if (key === 'energy') state.energy = value;
      else if (key === 'hue') applyHue(value);
    },
    onAction(action) {
      if (action === 'ripples') {
        state.ripples = !state.ripples;
      }
    },
    dispose() {
      scene.remove(group);
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('touchstart', onTouchStart);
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
