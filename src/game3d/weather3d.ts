import * as THREE from 'three';
import type { EffectiveRenderBudgets } from '../game/graphicsSettings';
import type { WeatherState, WeatherType } from '../game/types';

export interface Weather3DRig {
  update: (
    weather: WeatherState,
    cameraPos: THREE.Vector3,
    targetWorld: THREE.Vector3,
    dt: number
  ) => { nightAmount: number; rainAmount: number };
  applyGraphicsSettings: (budgets: EffectiveRenderBudgets, isSoftwareGl: boolean) => void;
  setPrewarmVisibility: (active: boolean) => void;
  dispose: () => void;
}

interface WeatherVisualSpec {
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  rainAlpha: number;
  nightAmount: number;
}

const WEATHER_SPECS: Record<WeatherType, WeatherVisualSpec> = {
  clear: {
    skyTop: new THREE.Color('#1d4ed8'),
    skyHorizon: new THREE.Color('#bae6fd'),
    fogColor: new THREE.Color('#a5d8f3'),
    fogDensity: 0.00105,
    sunColor: new THREE.Color('#fff2d6'),
    sunIntensity: 2.35,
    hemiSky: new THREE.Color('#93c5fd'),
    hemiGround: new THREE.Color('#4d6b43'),
    hemiIntensity: 0.88,
    rainAlpha: 0,
    nightAmount: 0,
  },
  rain: {
    skyTop: new THREE.Color('#334155'),
    skyHorizon: new THREE.Color('#7c8da1'),
    fogColor: new THREE.Color('#6f8096'),
    fogDensity: 0.0024,
    sunColor: new THREE.Color('#cbd5e1'),
    sunIntensity: 0.95,
    hemiSky: new THREE.Color('#94a3b8'),
    hemiGround: new THREE.Color('#334155'),
    hemiIntensity: 0.72,
    rainAlpha: 0.44,
    nightAmount: 0.25,
  },
  storm: {
    skyTop: new THREE.Color('#0f172a'),
    skyHorizon: new THREE.Color('#334155'),
    fogColor: new THREE.Color('#273549'),
    fogDensity: 0.0033,
    sunColor: new THREE.Color('#94a3b8'),
    sunIntensity: 0.55,
    hemiSky: new THREE.Color('#475569'),
    hemiGround: new THREE.Color('#1e293b'),
    hemiIntensity: 0.62,
    rainAlpha: 0.68,
    nightAmount: 0.55,
  },
  fog: {
    skyTop: new THREE.Color('#94a3b8'),
    skyHorizon: new THREE.Color('#cbd5e1'),
    fogColor: new THREE.Color('#c2ccd8'),
    fogDensity: 0.0046,
    sunColor: new THREE.Color('#f1f5f9'),
    sunIntensity: 1.05,
    hemiSky: new THREE.Color('#e2e8f0'),
    hemiGround: new THREE.Color('#64748b'),
    hemiIntensity: 0.85,
    rainAlpha: 0,
    nightAmount: 0.12,
  },
  night: {
    skyTop: new THREE.Color('#020617'),
    skyHorizon: new THREE.Color('#172554'),
    fogColor: new THREE.Color('#0f1b38'),
    fogDensity: 0.0021,
    sunColor: new THREE.Color('#93c5fd'),
    sunIntensity: 0.42,
    hemiSky: new THREE.Color('#3b82f6'),
    hemiGround: new THREE.Color('#0f172a'),
    hemiIntensity: 0.42,
    rainAlpha: 0,
    nightAmount: 1,
  },
};

export function createWeather3DRig(
  scene: THREE.Scene,
  isSoftwareGl: boolean
): Weather3DRig {
  // Atmospheric gradient sky dome
  const skyGeo = new THREE.SphereGeometry(2200, 24, 16);
  const skyUniforms = {
    topColor: { value: WEATHER_SPECS.clear.skyTop.clone() },
    bottomColor: { value: WEATHER_SPECS.clear.skyHorizon.clone() },
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition).y;
        float t = pow(max(h, 0.0), 0.55);
        gl_FragColor = vec4(mix(bottomColor, topColor, t), 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  const fog = new THREE.FogExp2(WEATHER_SPECS.clear.fogColor.getHex(), WEATHER_SPECS.clear.fogDensity);
  scene.fog = fog;
  scene.background = WEATHER_SPECS.clear.skyHorizon.clone();

  // Warm/Cool Lighting Contrast: Directional key + Hemisphere fill
  const hemiLight = new THREE.HemisphereLight(
    WEATHER_SPECS.clear.hemiSky,
    WEATHER_SPECS.clear.hemiGround,
    WEATHER_SPECS.clear.hemiIntensity
  );
  scene.add(hemiLight);

  let currentShadowFrustum = 62;
  let currentShadowMapSize = isSoftwareGl ? 0 : 1024;
  let currentFogScale = 1.0;

  const sunLight = new THREE.DirectionalLight(WEATHER_SPECS.clear.sunColor, WEATHER_SPECS.clear.sunIntensity);
  sunLight.position.set(85, 130, 55);
  sunLight.castShadow = !isSoftwareGl;
  if (!isSoftwareGl) {
    sunLight.shadow.mapSize.set(1024, 1024);
    const d = currentShadowFrustum;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 360;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
  }
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Soft stylized Andean sky clouds (InstancedMesh)
  const cloudCount = 28;
  const cloudGeo = new THREE.DodecahedronGeometry(12, 1);
  const cloudMat = new THREE.MeshLambertMaterial({
    color: 0xf8fafc,
    transparent: true,
    opacity: 0.82,
  });
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  const cloudBases: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; speed: number }> = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < cloudCount; i++) {
    const ang = (i / cloudCount) * Math.PI * 2;
    const rad = 180 + (i % 5) * 140;
    const bx = Math.cos(ang) * rad;
    const bz = Math.sin(ang) * rad;
    const by = 145 + (i % 4) * 28;
    const sx = 1.6 + (i % 3) * 0.9;
    const sy = 0.45 + (i % 2) * 0.18;
    const sz = 1.1 + ((i + 1) % 3) * 0.6;
    cloudBases.push({ x: bx, y: by, z: bz, sx, sy, sz, speed: 3.5 + (i % 4) * 1.4 });
    dummy.position.set(bx, by, bz);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    clouds.setMatrixAt(i, dummy.matrix);
  }
  clouds.instanceMatrix.needsUpdate = true;
  scene.add(clouds);

  // Localized rain streaks cylinder around player/camera (smaller 16.5m radius instead of full-valley curtain)
  const maxRainCapacity = 420;
  let activeRainCount = isSoftwareGl ? 170 : 420;
  const rainPositions = new Float32Array(maxRainCapacity * 6);
  for (let i = 0; i < maxRainCapacity; i++) {
    const r = 1.5 + Math.sqrt(Math.random()) * 15.0;
    const theta = Math.random() * Math.PI * 2;
    const rx = Math.cos(theta) * r;
    const ry = Math.random() * 26;
    const rz = Math.sin(theta) * r;
    rainPositions[i * 6 + 0] = rx;
    rainPositions[i * 6 + 1] = ry;
    rainPositions[i * 6 + 2] = rz;
    rainPositions[i * 6 + 3] = rx - 0.18;
    rainPositions[i * 6 + 4] = ry - 1.75;
    rainPositions[i * 6 + 5] = rz - 0.12;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  rainGeo.setDrawRange(0, activeRainCount * 2);
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xcbd5e1,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  scene.add(rainLines);

  const _top = new THREE.Color();
  const _hor = new THREE.Color();
  const _fog = new THREE.Color();
  const _sun = new THREE.Color();
  const _hSky = new THREE.Color();
  const _hGnd = new THREE.Color();

  let cloudUpdateAcc = 0;

  const applyGraphicsSettings = (budgets: EffectiveRenderBudgets, swGl: boolean) => {
    currentFogScale = budgets.fogScale;
    const scaledMax = Math.round(budgets.rainMaxCount * 0.48);
    const nextRain = Math.min(maxRainCapacity, swGl ? Math.min(170, scaledMax) : scaledMax);
    if (nextRain !== activeRainCount) {
      activeRainCount = nextRain;
      rainGeo.setDrawRange(0, activeRainCount * 2);
    }

    const desiredShadowSize = swGl ? 0 : budgets.shadowMapSize;
    sunLight.castShadow = desiredShadowSize > 0;
    if (desiredShadowSize > 0) {
      if (currentShadowMapSize !== desiredShadowSize) {
        currentShadowMapSize = desiredShadowSize;
        sunLight.shadow.mapSize.set(desiredShadowSize, desiredShadowSize);
        sunLight.shadow.map?.dispose();
        sunLight.shadow.map = null;
      }
      if (currentShadowFrustum !== budgets.shadowFrustumM) {
        currentShadowFrustum = budgets.shadowFrustumM;
        const d = currentShadowFrustum;
        sunLight.shadow.camera.left = -d;
        sunLight.shadow.camera.right = d;
        sunLight.shadow.camera.top = d;
        sunLight.shadow.camera.bottom = -d;
        sunLight.shadow.camera.updateProjectionMatrix();
      }
    } else {
      currentShadowMapSize = 0;
    }
  };

  const update = (
    weather: WeatherState,
    cameraPos: THREE.Vector3,
    targetWorld: THREE.Vector3,
    dt: number
  ): { nightAmount: number; rainAmount: number } => {
    const a = WEATHER_SPECS[weather.current];
    const b = WEATHER_SPECS[weather.next];
    const t = weather.blend;

    _top.copy(a.skyTop).lerp(b.skyTop, t);
    _hor.copy(a.skyHorizon).lerp(b.skyHorizon, t);
    _fog.copy(a.fogColor).lerp(b.fogColor, t);
    _sun.copy(a.sunColor).lerp(b.sunColor, t);
    _hSky.copy(a.hemiSky).lerp(b.hemiSky, t);
    _hGnd.copy(a.hemiGround).lerp(b.hemiGround, t);

    const flash = weather.lightningFlash;
    if (flash > 0.02) {
      _top.lerp(WEATHER_SPECS.clear.skyHorizon, flash * 0.65);
      _hor.lerp(WEATHER_SPECS.clear.skyHorizon, flash * 0.75);
    }

    skyUniforms.topColor.value.copy(_top);
    skyUniforms.bottomColor.value.copy(_hor);
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(_hor);
    }
    fog.color.copy(_fog);
    fog.density = THREE.MathUtils.lerp(a.fogDensity, b.fogDensity, t) * currentFogScale;

    sunLight.color.copy(_sun);
    sunLight.intensity = THREE.MathUtils.lerp(a.sunIntensity, b.sunIntensity, t) + flash * 3.2;

    // Snap shadow frustum target to texel increments to eliminate shadow crawl at high speeds
    const shadowTexel = currentShadowMapSize > 0 ? (currentShadowFrustum * 2) / currentShadowMapSize : 0.12;
    const snapX = currentShadowMapSize > 0 ? Math.round(targetWorld.x / shadowTexel) * shadowTexel : targetWorld.x;
    const snapZ = currentShadowMapSize > 0 ? Math.round(targetWorld.z / shadowTexel) * shadowTexel : targetWorld.z;
    sunLight.position.set(snapX + 75, targetWorld.y + 115, snapZ + 48);
    sunLight.target.position.set(snapX, targetWorld.y, snapZ);
    sunLight.target.updateMatrixWorld();

    hemiLight.color.copy(_hSky);
    hemiLight.groundColor.copy(_hGnd);
    hemiLight.intensity = THREE.MathUtils.lerp(a.hemiIntensity, b.hemiIntensity, t) + flash * 0.8;

    skyDome.position.copy(cameraPos);

    // Drift clouds gently (throttled to ~20Hz; sub-pixel smooth at 150m altitude)
    cloudUpdateAcc += dt;
    if (cloudUpdateAcc >= 0.05) {
      const cdt = cloudUpdateAcc;
      cloudUpdateAcc = 0;
      for (let i = 0; i < cloudCount; i++) {
        const cb = cloudBases[i];
        cb.x += cb.speed * cdt;
        if (cb.x > 850) cb.x = -850;
        dummy.position.set(cb.x, cb.y, cb.z);
        dummy.scale.set(cb.sx, cb.sy, cb.sz);
        dummy.updateMatrix();
        clouds.setMatrixAt(i, dummy.matrix);
      }
      clouds.instanceMatrix.needsUpdate = true;
    }

    const nightAmount = THREE.MathUtils.lerp(a.nightAmount, b.nightAmount, t);
    cloudMat.opacity = Math.max(0.2, 0.82 - nightAmount * 0.45);

    // Update rain particles
    const rainAlpha = THREE.MathUtils.lerp(a.rainAlpha, b.rainAlpha, t);
    rainMat.opacity = rainAlpha;
    rainLines.visible = rainAlpha > 0.04;
    if (rainLines.visible) {
      rainLines.position.set(
        cameraPos.x * 0.35 + targetWorld.x * 0.65,
        Math.max(0, targetWorld.y),
        cameraPos.z * 0.35 + targetWorld.z * 0.65
      );
      const posAttr = rainGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const fall = 36 * dt;
      for (let i = 0; i < activeRainCount; i++) {
        const idx = i * 6;
        arr[idx + 1] -= fall;
        arr[idx + 4] -= fall;
        if (arr[idx + 1] < -2) {
          const ny = 22 + Math.random() * 6;
          arr[idx + 1] = ny;
          arr[idx + 4] = ny - 1.75;
        }
      }
      posAttr.needsUpdate = true;
    }

    return { nightAmount, rainAmount: Math.min(1, rainAlpha * 1.25) };
  };

  const setPrewarmVisibility = (active: boolean) => {
    rainLines.visible = active ? true : rainMat.opacity > 0.04;
  };

  const dispose = () => {
    scene.remove(skyDome, hemiLight, sunLight, sunLight.target, clouds, rainLines);
    sunLight.shadow.map?.dispose();
    skyGeo.dispose();
    skyMat.dispose();
    cloudGeo.dispose();
    cloudMat.dispose();
    rainGeo.dispose();
    rainMat.dispose();
  };

  return { update, applyGraphicsSettings, setPrewarmVisibility, dispose };
}
