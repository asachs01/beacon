import {
  AdditiveBlending,
  AmbientLight,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  GLSL3,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  WebGLRenderer,
  type Material,
  type Object3D,
} from 'three';

export type LighthouseVariant = 'header' | 'celebration' | 'winddown';

export interface LighthouseHandle {
  setProgress: (value: number) => void;
  setVariant: (variant: LighthouseVariant) => void;
  setPaused: (paused: boolean) => void;
  dispose: () => void;
}

interface MountOptions {
  progress: number;
  variant: LighthouseVariant;
  onContextLost: () => void;
  onReady: () => void;
}

/** Beacon ink, slate, warm white, and Beacon Gold (0xf7a832). */
const INK = 0x0f172a;
const SLATE = 0x334155;
const PAPER = 0xf8fafc;
const GOLD = 0xf7a832;
const FRAME_MS = 1000 / 30;

const beamVertex = `
  out vec2 vUv;
  out vec3 vNormal;
  out vec3 vWorld;
  void main() {
    vUv = uv;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorld = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const beamFragment = `
  in vec2 vUv;
  in vec3 vNormal;
  in vec3 vWorld;
  uniform vec3 uColor;
  uniform float uOpacity;
  out vec4 fragColor;
  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorld);
    float fresnel = pow(1.0 - abs(dot(normalize(vNormal), viewDir)), 1.45);
    float along = pow(1.0 - clamp(vUv.y, 0.0, 1.0), 1.15);
    float alpha = uOpacity * (0.22 + 0.78 * fresnel) * along;
    fragColor = vec4(uColor, alpha);
  }
`;

function beamMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    toneMapped: false,
    uniforms: {
      uColor: { value: new Color(GOLD) },
      uOpacity: { value: 0.2 },
    },
    vertexShader: beamVertex,
    fragmentShader: beamFragment,
  });
}

function glowTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new CanvasTexture(canvas);
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(247, 168, 50, 0.95)');
  gradient.addColorStop(0.4, 'rgba(247, 168, 50, 0.35)');
  gradient.addColorStop(1, 'rgba(247, 168, 50, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function solid(color: number, emissive = 0x000000, emissiveIntensity = 0): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity,
    flatShading: true,
    roughness: 0.62,
    metalness: 0.04,
  });
}

function disposeObject(root: Object3D) {
  const materials = new Set<Material>();
  root.traverse((obj) => {
    const mesh = obj as Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((item) => materials.add(item));
    else if (material) materials.add(material);
  });
  materials.forEach((material) => {
    const mapped = material as Material & { map?: { dispose: () => void } };
    mapped.map?.dispose();
    material.dispose();
  });
}

/**
 * Low-poly Beacon lighthouse. The beam is an additive cone with a fresnel falloff.
 * A sprite around the lamp stands in for bloom so an old WebView does not run a post pass.
 */
export function mountLighthouse(canvas: HTMLCanvasElement, options: MountOptions): LighthouseHandle {
  const renderer = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: false,
    powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: false,
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

  const scene = new Group();
  const camera = new PerspectiveCamera(30, 1, 0.1, 30);
  camera.position.set(0.15, 1.15, 5.1);
  camera.lookAt(0, 0.55, 0);

  scene.add(new AmbientLight(PAPER, 0.42));
  const lampLight = new PointLight(GOLD, 0.4, 8, 2);
  lampLight.position.set(0, 1.15, 0.2);
  scene.add(lampLight);

  const tower = new Group();
  const base = new Mesh(new CylinderGeometry(0.78, 0.92, 0.28, 8), solid(SLATE));
  base.position.y = -1.15;
  const shaft = new Mesh(new CylinderGeometry(0.34, 0.5, 1.55, 8), solid(INK));
  shaft.position.y = -0.28;
  const bandLow = new Mesh(new CylinderGeometry(0.52, 0.52, 0.08, 8), solid(PAPER));
  bandLow.position.y = -0.62;
  const bandHigh = new Mesh(new CylinderGeometry(0.4, 0.4, 0.07, 8), solid(PAPER));
  bandHigh.position.y = 0.22;
  const gallery = new Mesh(new CylinderGeometry(0.58, 0.58, 0.08, 8), solid(SLATE));
  gallery.position.y = 0.58;
  const lanternMat = solid(GOLD, GOLD, 0.4);
  const lantern = new Mesh(new CylinderGeometry(0.26, 0.26, 0.36, 6), lanternMat);
  lantern.position.y = 0.82;
  const bulb = new Mesh(new SphereGeometry(0.1, 8, 6), solid(GOLD, GOLD, 1));
  bulb.position.y = 0.82;
  const cap = new Mesh(new ConeGeometry(0.34, 0.28, 6), solid(SLATE));
  cap.position.y = 1.14;
  tower.add(base, shaft, bandLow, bandHigh, gallery, lantern, bulb, cap);
  scene.add(tower);

  const outerMat = beamMaterial();
  const innerMat = beamMaterial();
  const beam = new Group();
  beam.position.y = 0.82;
  const outerGeo = new ConeGeometry(0.62, 2.5, 8, 1, true);
  outerGeo.translate(0, 1.25, 0);
  const outer = new Mesh(outerGeo, outerMat);
  outer.rotation.z = -Math.PI / 2;
  const innerGeo = new ConeGeometry(0.24, 2.15, 6, 1, true);
  innerGeo.translate(0, 1.08, 0);
  const inner = new Mesh(innerGeo, innerMat);
  inner.rotation.z = -Math.PI / 2;
  beam.add(outer, inner);
  scene.add(beam);

  const glow = new Sprite(new SpriteMaterial({
    map: glowTexture(),
    color: GOLD,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    opacity: 0.45,
    toneMapped: false,
  }));
  glow.position.y = 0.82;
  glow.scale.setScalar(1.1);
  scene.add(glow);

  let progress = options.progress;
  let variant = options.variant;
  let paused = false;
  let disposed = false;
  let ready = false;
  let last = 0;
  const sweepStart = performance.now();

  const onLost = (event: Event) => {
    event.preventDefault();
    options.onContextLost();
  };
  canvas.addEventListener('webglcontextlost', onLost);

  const resize = () => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width < 2 || height < 2) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  const paint = (intensity: number, burst: number) => {
    const beamScale = 0.28 + intensity * 0.78;
    outer.scale.set(0.7 + intensity * 0.5, beamScale, 0.7 + intensity * 0.5);
    inner.scale.set(0.8, beamScale * 0.92, 0.8);
    lanternMat.emissiveIntensity = 0.12 + intensity * 1.6 + burst * 1.5;
    lampLight.intensity = 0.12 + intensity * 2.2 + burst * 1.8;
    outerMat.uniforms.uOpacity.value = 0.06 + intensity * 0.34 + burst * 0.22;
    innerMat.uniforms.uOpacity.value = 0.1 + intensity * 0.5 + burst * 0.3;
    glow.material.opacity = 0.2 + intensity * 0.55 + burst * 0.35;
    glow.scale.setScalar(0.7 + intensity * 0.9 + burst * 0.45);
  };

  const frame = (now: number) => {
    if (disposed || paused) return;
    if (ready && now - last < FRAME_MS) return;
    last = now;
    const seconds = now / 1000;
    let intensity = 0.12 + Math.min(1, Math.max(0, progress)) * 0.88;
    let angle = 0.9 + seconds * 0.4;
    let burst = 0;
    if (variant === 'celebration') {
      const elapsed = (now - sweepStart) / 1000;
      const sweep = 2.4;
      if (elapsed < sweep) {
        const along = elapsed / sweep;
        angle = 0.35 + along * Math.PI * 2;
        burst = Math.sin(along * Math.PI);
        intensity = 1;
      } else {
        angle = 0.35 + (elapsed - sweep) * 0.22;
        intensity = 0.82;
      }
    } else if (variant === 'winddown') {
      const pulse = 0.5 + 0.5 * Math.sin(seconds * 1.15);
      intensity = 0.16 + pulse * 0.22;
      angle = seconds * 0.16;
    }
    beam.rotation.y = angle;
    paint(intensity, burst);
    renderer.render(scene, camera);
    if (!ready) {
      ready = true;
      options.onReady();
    }
  };

  const loop = (active: boolean) => {
    renderer.setAnimationLoop(active && !disposed ? frame : null);
  };
  loop(true);

  return {
    setProgress(value: number) {
      progress = value;
    },
    setVariant(next: LighthouseVariant) {
      variant = next;
    },
    setPaused(next: boolean) {
      if (paused === next) return;
      paused = next;
      loop(!paused);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      loop(false);
      canvas.removeEventListener('webglcontextlost', onLost);
      observer.disconnect();
      disposeObject(scene);
      renderer.dispose();
    },
  };
}
