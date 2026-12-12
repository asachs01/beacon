import {
  AdditiveBlending,
  AmbientLight,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  FrontSide,
  GLSL3,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  NormalBlending,
  PerspectiveCamera,
  PointLight,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  WebGLRenderer,
  NoToneMapping,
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

/** Beacon ink, warm white, stripe slate, Beacon Gold, and the darker gold used on light surfaces. */
const INK = 0x0f172a;
const PAPER = 0xf8fafc;
const STRIPE = 0xcbd5e1;
const GOLD = 0xf7a832;
const EDGE = 0x9a5b00;
const RAD = 24;
const FRAME_MS = 1000 / 30;
const LAMP_Y = 0.78;
/** Header canvases are ~124px tall. Look above the tower middle so the roof clears the top. */
const HEADER_CANVAS_PX = 160;
const HEADER_LOOK_Y = 0.62;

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

// Bright along the cone's axis, gone at the silhouette and at the canvas edge.
const beamFragment = `
  in vec2 vUv;
  in vec3 vNormal;
  in vec3 vWorld;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uSpread;
  uniform vec2 uResolution;
  out vec4 fragColor;
  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorld);
    float facing = abs(dot(normalize(vNormal), viewDir));
    float across = sqrt(max(0.0, 1.0 - facing * facing));
    float radial = exp(-across * across * uSpread);
    float along = smoothstep(0.0, 0.16, vUv.y) * mix(0.2, 1.0, pow(clamp(vUv.y, 0.0, 1.0), 0.4));
    vec2 screen = gl_FragCoord.xy / uResolution;
    float edge = smoothstep(0.0, 0.18, screen.x) * smoothstep(1.0, 0.82, screen.x);
    edge *= smoothstep(0.0, 0.1, screen.y) * smoothstep(1.0, 0.9, screen.y);
    float alpha = uOpacity * radial * along * edge;
    if (alpha < 0.004) discard;
    fragColor = vec4(uColor, alpha);
  }
`;

function beamMaterial(spread: number, resolution: Vector2): ShaderMaterial {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending,
    side: FrontSide,
    toneMapped: false,
    uniforms: {
      uColor: { value: new Color(GOLD) },
      uOpacity: { value: 0.35 },
      uSpread: { value: spread },
      uResolution: { value: resolution },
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
  gradient.addColorStop(0.35, 'rgba(247, 168, 50, 0.4)');
  gradient.addColorStop(1, 'rgba(247, 168, 50, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function lit(color: number, roughness = 0.46): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color,
    roughness,
    metalness: 0.03,
    flatShading: false,
  });
}

function pageIsLight(): boolean {
  return document.documentElement.getAttribute('data-theme') === 'light';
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

/** Tip of the cone sits at the lamp. The wide end is the far end of the beam. */
function beamCone(radius: number, length: number): ConeGeometry {
  const geo = new ConeGeometry(radius, length, 64, 1, true, Math.PI);
  geo.translate(0, -length / 2, 0);
  return geo;
}

/**
 * Striped Beacon lighthouse. The beam is a long additive cone, thin at the lamp.
 * A sprite around the lamp stands in for bloom so an old WebView skips a post pass.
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
  renderer.toneMapping = NoToneMapping;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

  const scene = new Group();
  const camera = new PerspectiveCamera(28, 1, 0.1, 40);
  camera.position.set(0.62, 0.15, 5.55);
  camera.lookAt(0, 0.02, 0);

  scene.add(new HemisphereLight(0xfff6e8, 0x64748b, 0.95));
  scene.add(new AmbientLight(PAPER, 0.38));
  const key = new DirectionalLight(0xfff4e0, 1.45);
  key.position.set(2.4, 3.6, 4.2);
  scene.add(key);
  const lampLight = new PointLight(GOLD, 1.1, 7, 2);
  lampLight.position.set(0, LAMP_Y, 0.35);
  scene.add(lampLight);

  const tower = new Group();
  const band = (y: number, height: number, radius: number, color: number) => {
    const mesh = new Mesh(new CylinderGeometry(radius * 0.96, radius, height, RAD), lit(color));
    mesh.position.y = y;
    tower.add(mesh);
    return mesh;
  };
  const ring = (y: number, radius: number) => {
    const mesh = new Mesh(new TorusGeometry(radius, 0.022, 8, RAD), lit(EDGE, 0.35));
    mesh.rotation.x = Math.PI / 2;
    mesh.position.y = y;
    tower.add(mesh);
  };

  band(-1.12, 0.22, 0.62, INK);
  band(-0.86, 0.3, 0.5, PAPER);
  ring(-0.71, 0.5);
  band(-0.56, 0.3, 0.46, STRIPE);
  ring(-0.41, 0.45);
  band(-0.26, 0.3, 0.42, PAPER);
  ring(-0.11, 0.41);
  band(-0.02, 0.1, 0.4, GOLD);
  band(0.16, 0.26, 0.38, STRIPE);
  ring(0.29, 0.39);
  band(0.36, 0.08, 0.58, STRIPE);

  const rail = new Mesh(new TorusGeometry(0.6, 0.02, 8, RAD), lit(INK, 0.4));
  rail.rotation.x = Math.PI / 2;
  rail.position.y = 0.5;
  tower.add(rail);
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2;
    const post = new Mesh(new CylinderGeometry(0.015, 0.015, 0.16, 8), lit(INK, 0.4));
    post.position.set(Math.cos(angle) * 0.6, 0.42, Math.sin(angle) * 0.6);
    tower.add(post);
  }

  const glassMat = new MeshStandardMaterial({
    color: PAPER,
    transparent: true,
    opacity: 0.28,
    roughness: 0.06,
    metalness: 0,
    emissive: GOLD,
    emissiveIntensity: 0.35,
    depthWrite: false,
  });
  const glass = new Mesh(new CylinderGeometry(0.22, 0.24, 0.36, RAD, 1, true), glassMat);
  glass.position.y = LAMP_Y;
  tower.add(glass);
  for (let i = 0; i < 4; i += 1) {
    const angle = (i / 4) * Math.PI * 2;
    const mullion = new Mesh(new CylinderGeometry(0.012, 0.012, 0.36, 6), lit(EDGE, 0.3));
    mullion.position.set(Math.cos(angle) * 0.23, LAMP_Y, Math.sin(angle) * 0.23);
    tower.add(mullion);
  }
  const bulbMat = new MeshStandardMaterial({
    color: GOLD,
    emissive: GOLD,
    emissiveIntensity: 1.6,
    roughness: 0.25,
  });
  const bulb = new Mesh(new SphereGeometry(0.1, 20, 14), bulbMat);
  bulb.position.y = LAMP_Y;
  tower.add(bulb);
  const cap = new Mesh(new ConeGeometry(0.34, 0.28, RAD), lit(INK, 0.38));
  cap.position.y = 1.1;
  tower.add(cap);
  scene.add(tower);

  const beamResolution = new Vector2(1, 1);
  const hazeMat = beamMaterial(1.15, beamResolution);
  const coreMat = beamMaterial(3.4, beamResolution);
  const beam = new Group();
  beam.position.y = LAMP_Y;
  beam.renderOrder = 2;
  const haze = new Mesh(beamCone(0.82, 8.4), hazeMat);
  haze.rotation.z = Math.PI / 2;
  haze.renderOrder = 2;
  const core = new Mesh(beamCone(0.48, 8.0), coreMat);
  core.rotation.z = Math.PI / 2;
  core.renderOrder = 3;
  beam.add(haze, core);
  scene.add(beam);

  const glow = new Sprite(new SpriteMaterial({
    map: glowTexture(),
    color: GOLD,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    opacity: 0.7,
    toneMapped: false,
  }));
  glow.position.y = LAMP_Y;
  glow.scale.setScalar(1.35);
  glow.renderOrder = 4;
  scene.add(glow);

  let progress = options.progress;
  let variant = options.variant;
  let paused = false;
  let disposed = false;
  let ready = false;
  let last = 0;
  let lightPage = pageIsLight();
  const born = performance.now();

  const applyTheme = (force = false) => {
    const next = pageIsLight();
    if (!force && next === lightPage) return;
    lightPage = next;
    const color = lightPage ? EDGE : GOLD;
    const blending = lightPage ? NormalBlending : AdditiveBlending;
    for (const mat of [hazeMat, coreMat]) {
      mat.uniforms.uColor.value.setHex(color);
      mat.blending = blending;
      mat.needsUpdate = true;
    }
    glow.material.color.setHex(color);
    glow.material.blending = blending;
    glow.material.needsUpdate = true;
    lampLight.color.setHex(color);
  };
  applyTheme(true);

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
    beamResolution.set(canvas.width, canvas.height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    aim();
  };
  const aim = () => {
    const fov = (28 * Math.PI) / 180;
    const halfW = camera.position.z * Math.tan(fov / 2) * Math.max(camera.aspect, 0.01);
    const lookX = variant === 'header' ? -halfW * 0.58 : 0;
    const shortHeader = canvas.clientHeight > 0 && canvas.clientHeight <= HEADER_CANVAS_PX;
    camera.lookAt(lookX, shortHeader ? HEADER_LOOK_Y : 0.02, 0);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  const paint = (intensity: number, burst: number, length: number) => {
    haze.scale.set(1, length, 1);
    core.scale.set(1, length * 0.96, 1);
    const lamp = 1.15 + intensity * 0.7 + burst * 1.2;
    bulbMat.emissiveIntensity = lamp;
    glassMat.emissiveIntensity = 0.28 + intensity * 0.35 + burst * 0.4;
    lampLight.intensity = 1.05 + intensity * 1.4 + burst * 1.5;
    const boost = lightPage ? 1.65 : 1;
    hazeMat.uniforms.uOpacity.value = (0.18 + intensity * 0.22 + burst * 0.1) * boost;
    coreMat.uniforms.uOpacity.value = (0.55 + intensity * 0.85 + burst * 0.3) * boost;
    glow.material.opacity = (lightPage ? 0.72 : 0.62) + intensity * 0.25 + burst * 0.3;
    glow.scale.setScalar(1.15 + intensity * 0.45 + burst * 0.35);
  };

  const frame = (now: number) => {
    if (disposed || paused) return;
    if (ready && now - last < FRAME_MS) return;
    last = now;
    applyTheme();
    const elapsed = (now - born) / 1000;
    const done = Math.min(1, Math.max(0, progress));
    let intensity = 0.22 + done * 0.78;
    let length = 0.42 + done * 0.58;
    let angle = Math.PI - 0.35 + elapsed * 0.42;
    let burst = 0;
    if (variant === 'celebration') {
      const sweep = 2.6;
      if (elapsed < sweep) {
        const along = elapsed / sweep;
        angle = -0.48 + along * Math.PI * 2;
        burst = Math.sin(along * Math.PI);
        intensity = 1;
        length = 1;
      } else {
        angle = -0.48 + (elapsed - sweep) * 0.28;
        intensity = 0.88;
        length = 1;
      }
    } else if (variant === 'winddown') {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 1.2);
      intensity = 0.28 + pulse * 0.34;
      length = 1;
      angle = 2.4 + elapsed * 0.5;
    }
    beam.rotation.y = angle;
    paint(intensity, burst, length);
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
