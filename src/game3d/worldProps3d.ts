import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  REAL_GREEN_AREAS,
  REAL_ROAD_WAYS,
  REAL_WATERWAYS,
} from '../game/caldasRealMapData';
import {
  CALDAS_BUILDINGS,
  CALDAS_KIOSCO_XZ,
  CALDAS_ROAD_NODES,
  PARQUE_PRINCIPAL_POLY,
  getRoadNodeById,
  groundHeightAtXZ,
  isNearAnyRoadXZ,
  latLngToMetersXZ,
  latToZ,
  lngToX,
  queryStaticCollidersNear,
} from '../game/geo';
import { CALDAS_SIGNALIZED_NODES, getSignalStateAt, type SignalColor } from '../game/trafficSignals';
import type { EffectiveRenderBudgets } from '../game/graphicsSettings';
import type { CaldasPlace, LatLng } from '../game/types';
import { createWorldTextures } from './textures3d';

export interface WorldProps3D {
  updateDynamicMarkers: (
    timeSec: number,
    activeRoute: LatLng[],
    beaconTarget: LatLng | null,
    beaconColor: string,
    nearbyRingXZ: { x: number; z: number } | null,
    nightAmount: number,
    playerXZ?: { x: number; z: number },
    rainAmount?: number,
    maxStreetLights?: number
  ) => void;
  updateWorldStreaming: (
    cameraPos: THREE.Vector3,
    budgets: EffectiveRenderBudgets,
    shadowsEnabled: boolean
  ) => { visibleChunks: number; totalChunks: number };
  setTextureAnisotropy: (anisotropy: number) => void;
  setLivePlaces: (places: CaldasPlace[]) => void;
  setPrewarmVisibility: (active: boolean) => void;
  dispose: () => void;
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function normalizeForMerge(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = g.index ? g.toNonIndexed() : g;
  if (!nonIndexed.getAttribute('normal')) nonIndexed.computeVertexNormals();
  if (!nonIndexed.getAttribute('uv')) {
    const count = nonIndexed.getAttribute('position').count;
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (nonIndexed !== g) g.dispose();
  return nonIndexed;
}

/**
 * Builds a terrain-conforming polyline road or river ribbon with smooth miter joins
 * and meter-scaled UV coordinates.
 */
function buildPolylineRibbonGeometry(
  flatXZ: number[],
  width: number,
  yOffset: number,
  uvScale = 12
): THREE.BufferGeometry | null {
  const nPts = Math.floor(flatXZ.length / 2);
  if (nPts < 2) return null;

  // Subdivide long segments so the ribbon follows Andean terrain hills cleanly
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < nPts - 1; i++) {
    const ax = flatXZ[i * 2];
    const az = flatXZ[i * 2 + 1];
    const bx = flatXZ[(i + 1) * 2];
    const bz = flatXZ[(i + 1) * 2 + 1];
    const segLen = Math.hypot(bx - ax, bz - az);
    if (segLen < 0.2) continue;
    const steps = Math.max(1, Math.ceil(segLen / 16));
    if (pts.length === 0) pts.push([ax, az]);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      pts.push([ax + (bx - ax) * t, az + (bz - az) * t]);
    }
  }
  if (pts.length < 2) return null;

  const halfW = width * 0.5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let accumDist = 0;

  for (let i = 0; i < pts.length; i++) {
    const [cx, cz] = pts[i];
    if (i > 0) {
      accumDist += Math.hypot(cx - pts[i - 1][0], cz - pts[i - 1][1]);
    }

    let tx = 0;
    let tz = 0;
    if (i > 0) {
      const dx = cx - pts[i - 1][0];
      const dz = cz - pts[i - 1][1];
      const l = Math.hypot(dx, dz) || 1;
      tx += dx / l;
      tz += dz / l;
    }
    if (i < pts.length - 1) {
      const dx = pts[i + 1][0] - cx;
      const dz = pts[i + 1][1] - cz;
      const l = Math.hypot(dx, dz) || 1;
      tx += dx / l;
      tz += dz / l;
    }
    const tLen = Math.hypot(tx, tz) || 1;
    tx /= tLen;
    tz /= tLen;

    const nx = -tz;
    const nz = tx;

    const lx = cx - nx * halfW;
    const lz = cz - nz * halfW;
    const rx = cx + nx * halfW;
    const rz = cz + nz * halfW;
    const ly = groundHeightAtXZ(lx, lz) + yOffset;
    const ry = groundHeightAtXZ(rx, rz) + yOffset;

    positions.push(lx, ly, lz, rx, ry, rz);
    const vCoord = accumDist / uvScale;
    uvs.push(0, vCoord, 1, vCoord);

    if (i < pts.length - 1) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Triangulates a flat 2D polygon in (x, z) onto the terrain surface at yOffset.
 */
function buildGroundPolygonGeometry(
  pts: ReadonlyArray<readonly [number, number]>,
  yOffset: number,
  uvScale = 10
): THREE.BufferGeometry | null {
  if (pts.length < 3) return null;
  const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  if (!tris.length) return null;

  const positions: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];

  for (let i = 0; i < tris.length; i++) {
    const [a, b, c] = tris[i];
    const pa = pts[a];
    const pb = pts[b];
    const pc = pts[c];
    // Ensure upward normal (+Y)
    const crossY = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
    const order = crossY < 0 ? [pa, pb, pc] : [pa, pc, pb];
    for (let k = 0; k < 3; k++) {
      const [px, pz] = order[k];
      const py = groundHeightAtXZ(px, pz) + yOffset;
      positions.push(px, py, pz);
      uvs.push(px / uvScale, pz / uvScale);
      normals.push(0, 1, 0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geo;
}

function makeCaldasSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f8f4ec';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#059669';
  ctx.fillRect(0, 0, 512, 14);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 114, 512, 14);

  const letters = [
    { ch: 'C', col: '#047857' },
    { ch: 'A', col: '#d97706' },
    { ch: 'L', col: '#1d4ed8' },
    { ch: 'D', col: '#dc2626' },
    { ch: 'A', col: '#059669' },
    { ch: 'S', col: '#b45309' },
  ];
  ctx.font = '900 74px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  letters.forEach((l, idx) => {
    const x = 66 + idx * 76;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.fillText(l.ch, x + 3, 66);
    ctx.fillStyle = l.col;
    ctx.fillText(l.ch, x, 63);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Helper to append an extruded wall quad into dynamic vertex arrays.
 */
function pushQuad(
  pos: number[],
  norm: number[],
  uv: number[],
  col: number[],
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  yTop1: number,
  yTop2: number,
  nx: number,
  nz: number,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  r: number,
  g: number,
  b: number
): void {
  // Outward-facing CCW winding in Three.js Y-up right-handed coords matching normal (dz/L, 0, -dx/L)
  // Triangle 1: (x1,y1,z1), (x2,yTop2,z2), (x2,y2,z2)
  // Triangle 2: (x1,y1,z1), (x1,yTop1,z1), (x2,yTop2,z2)
  pos.push(
    x1, y1, z1,
    x2, yTop2, z2,
    x2, y2, z2,
    x1, y1, z1,
    x1, yTop1, z1,
    x2, yTop2, z2
  );
  for (let i = 0; i < 6; i++) {
    norm.push(nx, 0, nz);
    col.push(r, g, b);
  }
  uv.push(u0, v0, u1, v1, u1, v0, u0, v0, u0, v1, u1, v1);
}

export function createCaldasWorldProps3D(
  scene: THREE.Scene,
  maxAnisotropy: number
): WorldProps3D {
  const textures = createWorldTextures(maxAnisotropy);
  const disposables: Array<{ dispose: () => void }> = [];
  const worldGroup = new THREE.Group();
  scene.add(worldGroup);

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // ---------------------------------------------------------------------------
  // 1. VALLEY TERRAIN + DISTANT ABURRÁ MOUNTAIN RING + REAL WATERWAYS
  // ---------------------------------------------------------------------------
  const terrainGeo = track(new THREE.PlaneGeometry(3100, 3100, 160, 160));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.getAttribute('position') as THREE.BufferAttribute;
  const tColors = new Float32Array(posAttr.count * 3);
  const urbanGroundCol = new THREE.Color('#928c82');
  const lowGrassCol = new THREE.Color('#5a8648');
  const highGrassCol = new THREE.Color('#3f6338');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const h = groundHeightAtXZ(x, z);
    posAttr.setY(i, h);
    const dist = Math.hypot(x, z);
    const hNorm = THREE.MathUtils.clamp(h / 20, 0, 1);
    const urbanBlend = THREE.MathUtils.clamp((dist - 310) / 240, 0, 1);
    tmpColor
      .copy(urbanGroundCol)
      .lerp(lowGrassCol, urbanBlend)
      .lerp(highGrassCol, hNorm * 0.8);
    tColors[i * 3] = tmpColor.r;
    tColors[i * 3 + 1] = tmpColor.g;
    tColors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(tColors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: textures.grassMap,
      bumpMap: textures.grassBump,
      bumpScale: 0.22,
      roughness: 0.92,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: 4,
      polygonOffsetUnits: 4,
    })
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.frustumCulled = false;
  worldGroup.add(terrainMesh);

  // Distant Andean Cordillera mountain rings framing Caldas
  const buildMountainRing = (
    radius: number,
    crestHeight: number,
    amp1: number,
    amp2: number,
    phase: number,
    colorHex: number
  ) => {
    const segs = 96;
    const totalH = crestHeight + 48;
    const ridgeGeo = track(new THREE.CylinderGeometry(radius, radius + 280, totalH, segs, 6, true));
    const rPos = ridgeGeo.getAttribute('position') as THREE.BufferAttribute;
    const rColors = new Float32Array(rPos.count * 3);
    const lowMtn = new THREE.Color('#274334');
    const peakMtn = new THREE.Color(colorHex);
    const cMtn = new THREE.Color();

    for (let i = 0; i < rPos.count; i++) {
      const x = rPos.getX(i);
      const y = rPos.getY(i);
      const z = rPos.getZ(i);
      const ang = Math.atan2(z, x);
      const heightNorm = Math.max(0, Math.min(1, (y + totalH * 0.5) / totalH));
      const ridgeProfile =
        Math.sin(ang * 5 + phase) * amp1 +
        Math.cos(ang * 11 - phase * 1.3) * amp2 +
        Math.sin(ang * 19 + phase * 0.7) * (amp2 * 0.45);
      rPos.setY(i, -48 + heightNorm * (totalH + ridgeProfile));
      cMtn.copy(lowMtn).lerp(peakMtn, Math.max(0, Math.min(1, heightNorm * 1.15)));
      rColors[i * 3] = cMtn.r;
      rColors[i * 3 + 1] = cMtn.g;
      rColors[i * 3 + 2] = cMtn.b;
    }
    ridgeGeo.setAttribute('color', new THREE.BufferAttribute(rColors, 3));
    ridgeGeo.computeVertexNormals();
    const mat = track(
      new THREE.MeshLambertMaterial({
        color: 0xffffff,
        vertexColors: true,
        side: THREE.DoubleSide,
      })
    );
    worldGroup.add(new THREE.Mesh(ridgeGeo, mat));
  };
  buildMountainRing(1040, 125, 42, 20, 0.4, 0x3f6254);
  buildMountainRing(1340, 225, 65, 30, 1.9, 0x52736e);

  // Real 1:1 Río Medellín & Quebrada La Valeria / La Corralita
  const riverBankGeos: THREE.BufferGeometry[] = [];
  const riverWaterGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < REAL_WATERWAYS.length; i++) {
    const [w, , flat] = REAL_WATERWAYS[i];
    const bank = buildPolylineRibbonGeometry(flat, w + 5.5, 0.03, 18);
    const water = buildPolylineRibbonGeometry(flat, w, 0.075, 18);
    if (bank) riverBankGeos.push(bank);
    if (water) riverWaterGeos.push(water);
  }
  const riverWaterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0e7490,
      emissive: 0x083344,
      emissiveIntensity: 0.2,
      roughness: 0.14,
      metalness: 0.35,
    })
  );
  if (riverBankGeos.length > 0) {
    const mergedBanks = track(mergeGeometries(riverBankGeos, false));
    riverBankGeos.forEach((g) => g.dispose());
    const bankMesh = new THREE.Mesh(
      mergedBanks,
      track(new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.92 }))
    );
    bankMesh.receiveShadow = true;
    bankMesh.frustumCulled = false;
    worldGroup.add(bankMesh);
  }
  if (riverWaterGeos.length > 0) {
    const mergedWater = track(mergeGeometries(riverWaterGeos, false));
    riverWaterGeos.forEach((g) => g.dispose());
    const waterMesh = new THREE.Mesh(mergedWater, riverWaterMat);
    waterMesh.frustumCulled = false;
    worldGroup.add(waterMesh);
  }

  // ---------------------------------------------------------------------------
  // 2. REAL 1:1 CALDAS ROAD NETWORK (353 real streets, curves & Autopista Sur)
  // ---------------------------------------------------------------------------
  const sidewalkGeos: THREE.BufferGeometry[] = [];
  const roadMinorGeos: THREE.BufferGeometry[] = [];
  const roadMajorGeos: THREE.BufferGeometry[] = [];
  const capGeos: THREE.BufferGeometry[] = [];

  for (let i = 0; i < REAL_ROAD_WAYS.length; i++) {
    const [roadClass, widthM, , , flat] = REAL_ROAD_WAYS[i];
    const isPed = roadClass === 5;
    const sw = buildPolylineRibbonGeometry(flat, widthM + (isPed ? 0.8 : 5.2), 0.065, 10);
    if (sw) sidewalkGeos.push(sw);

    if (!isPed) {
      const isMajor = roadClass <= 2;
      const yOff = roadClass === 0 ? 0.16 : isMajor ? 0.135 : 0.11;
      const roadGeo = buildPolylineRibbonGeometry(flat, widthM, yOff, 12);
      if (roadGeo) {
        if (isMajor) roadMajorGeos.push(roadGeo);
        else roadMinorGeos.push(roadGeo);
      }
    }
  }

  // Smooth circular asphalt pads at real road intersections (degree >= 3)
  for (let i = 0; i < CALDAS_ROAD_NODES.length; i++) {
    const node = CALDAS_ROAD_NODES[i];
    if (node.neighbors.length < 3) continue;
    const nx = lngToX(node.lng);
    const nz = latToZ(node.lat);
    const gy = groundHeightAtXZ(nx, nz);
    const radius = node.isMain ? 5.6 : 4.2;
    const disc = new THREE.CylinderGeometry(radius, radius + 0.25, 0.03, 14);
    disc.translate(nx, gy + 0.17, nz);
    capGeos.push(disc);
  }

  const sidewalkMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe6dfd3,
      map: textures.cobbleMap,
      bumpMap: textures.cobbleBump,
      bumpScale: 0.14,
      roughnessMap: textures.cobbleRoughness,
      roughness: 0.9,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  if (sidewalkGeos.length > 0) {
    const mergedSW = track(mergeGeometries(sidewalkGeos, false));
    sidewalkGeos.forEach((g) => g.dispose());
    const swMesh = new THREE.Mesh(mergedSW, sidewalkMat);
    swMesh.receiveShadow = true;
    swMesh.frustumCulled = false;
    worldGroup.add(swMesh);
  }

  const roadMinorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.asphaltMap,
      bumpMap: textures.asphaltBump,
      bumpScale: 0.2,
      roughnessMap: textures.asphaltRoughness,
      roughness: 0.85,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  if (roadMinorGeos.length > 0) {
    const mergedMinor = track(mergeGeometries(roadMinorGeos, false));
    roadMinorGeos.forEach((g) => g.dispose());
    const mMesh = new THREE.Mesh(mergedMinor, roadMinorMat);
    mMesh.receiveShadow = true;
    mMesh.frustumCulled = false;
    worldGroup.add(mMesh);
  }

  const roadMajorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      map: textures.asphaltMap,
      bumpMap: textures.asphaltBump,
      bumpScale: 0.22,
      roughnessMap: textures.asphaltRoughness,
      roughness: 0.82,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  if (roadMajorGeos.length > 0) {
    const mergedMajor = track(mergeGeometries(roadMajorGeos, false));
    roadMajorGeos.forEach((g) => g.dispose());
    const majMesh = new THREE.Mesh(mergedMajor, roadMajorMat);
    majMesh.receiveShadow = true;
    majMesh.frustumCulled = false;
    worldGroup.add(majMesh);
  }

  const capMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.asphaltPlainMap,
      bumpMap: textures.asphaltBump,
      bumpScale: 0.2,
      roughnessMap: textures.asphaltRoughness,
      roughness: 0.84,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
  );
  if (capGeos.length > 0) {
    const mergedCaps = track(mergeGeometries(capGeos, false));
    capGeos.forEach((g) => g.dispose());
    const capMesh = new THREE.Mesh(mergedCaps, capMat);
    capMesh.receiveShadow = true;
    capMesh.frustumCulled = false;
    worldGroup.add(capMesh);
  }

  // ---------------------------------------------------------------------------
  // 3. REAL 1:1 PARKS, PLAZAS & SPORTS FIELDS (47 real Caldas polygons)
  // ---------------------------------------------------------------------------
  const plazaGeos: THREE.BufferGeometry[] = [];
  const parkGeos: THREE.BufferGeometry[] = [];
  const pitchGeos: THREE.BufferGeometry[] = [];

  for (let i = 0; i < REAL_GREEN_AREAS.length; i++) {
    const [kind, , flat] = REAL_GREEN_AREAS[i];
    const pts: Array<[number, number]> = [];
    for (let j = 0; j < flat.length; j += 2) pts.push([flat[j], flat[j + 1]]);
    const geo = buildGroundPolygonGeometry(pts, kind === 0 ? 0.14 : 0.085, kind === 0 ? 8 : 14);
    if (!geo) continue;
    if (kind === 0) plazaGeos.push(geo);
    else if (kind === 2) pitchGeos.push(geo);
    else parkGeos.push(geo);
  }

  const stoneMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf4ede0,
      map: textures.cobbleMap,
      bumpMap: textures.cobbleBump,
      bumpScale: 0.18,
      roughnessMap: textures.cobbleRoughness,
      roughness: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  if (plazaGeos.length > 0) {
    const mergedPlazas = track(mergeGeometries(plazaGeos, false));
    plazaGeos.forEach((g) => g.dispose());
    const pMesh = new THREE.Mesh(mergedPlazas, stoneMat);
    pMesh.receiveShadow = true;
    pMesh.frustumCulled = false;
    worldGroup.add(pMesh);
  }

  const gardenMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b7a44,
      roughness: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  if (parkGeos.length > 0) {
    const mergedParks = track(mergeGeometries(parkGeos, false));
    parkGeos.forEach((g) => g.dispose());
    const gMesh = new THREE.Mesh(mergedParks, gardenMat);
    gMesh.receiveShadow = true;
    gMesh.frustumCulled = false;
    worldGroup.add(gMesh);
  }

  const pitchMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2f855a,
      roughness: 0.85,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  if (pitchGeos.length > 0) {
    const mergedPitches = track(mergeGeometries(pitchGeos, false));
    pitchGeos.forEach((g) => g.dispose());
    const piMesh = new THREE.Mesh(mergedPitches, pitchMat);
    piMesh.receiveShadow = true;
    piMesh.frustumCulled = false;
    worldGroup.add(piMesh);
  }

  // ---------------------------------------------------------------------------
  // 4. SPATIALLY CHUNKED 1:1 EXTRUDED POLYGON BUILDINGS (1,782 REAL BUILDINGS)
  //    220m spatial grid cells with Frustum Culling + 2-tier LOD + Shadow Culling
  // ---------------------------------------------------------------------------
  const BLDG_CHUNK_SIZE = 220;
  interface BuildingChunkBuffers {
    wallPos: number[];
    wallNorm: number[];
    wallUv: number[];
    wallCol: number[];
    zocPos: number[];
    zocNorm: number[];
    zocUv: number[];
    zocCol: number[];
    roofPos: number[];
    roofNorm: number[];
    roofUv: number[];
    roofCol: number[];
    winPos: number[];
    winNorm: number[];
    winUv: number[];
    winCol: number[];
    lod1Pos: number[];
    lod1Norm: number[];
    lod1Col: number[];
  }
  const chunkBufferMap = new Map<string, BuildingChunkBuffers>();
  const getChunkBuffers = (x: number, z: number): BuildingChunkBuffers => {
    const cx = Math.floor(x / BLDG_CHUNK_SIZE);
    const cz = Math.floor(z / BLDG_CHUNK_SIZE);
    const key = `${cx},${cz}`;
    let buf = chunkBufferMap.get(key);
    if (!buf) {
      buf = {
        wallPos: [], wallNorm: [], wallUv: [], wallCol: [],
        zocPos: [], zocNorm: [], zocUv: [], zocCol: [],
        roofPos: [], roofNorm: [], roofUv: [], roofCol: [],
        winPos: [], winNorm: [], winUv: [], winCol: [],
        lod1Pos: [], lod1Norm: [], lod1Col: [],
      };
      chunkBufferMap.set(key, buf);
    }
    return buf;
  };

  const zocaloHexes = ['#047857', '#1d4ed8', '#b45309', '#be123c', '#0f766e', '#9a3412', '#334155'];
  const cWall = new THREE.Color();
  const cZoc = new THREE.Color();
  const cRoof = new THREE.Color();

  for (let i = 0; i < CALDAS_BUILDINGS.length; i++) {
    const b = CALDAS_BUILDINGS[i];
    const rawPts = b.polygon;
    if (!rawPts || rawPts.length < 3) continue;

    const cb = getChunkBuffers(b.x, b.z);

    // Normalize polygon winding in (x, z) so shoelace signedArea > 0 -> (dz/L, -dx/L) is ALWAYS outward!
    let area2 = 0;
    for (let j = 0; j < rawPts.length; j++) {
      const a = rawPts[j];
      const c = rawPts[(j + 1) % rawPts.length];
      area2 += a[0] * c[1] - c[0] * a[1];
    }
    const pts = area2 < 0 ? [...rawPts].reverse() : rawPts;

    // Ground the entire building cleanly below the lowest terrain vertex so zero floating edges ever appear on slopes
    let minGy = Infinity;
    let maxGy = -Infinity;
    for (let j = 0; j < pts.length; j++) {
      const gy = groundHeightAtXZ(pts[j][0], pts[j][1]);
      if (gy < minGy) minGy = gy;
      if (gy > maxGy) maxGy = gy;
    }
    const baseY = minGy - 0.6;
    const topY = maxGy + b.height;
    const zocTopY = maxGy + 1.55;

    cWall.set(b.wallColor);
    cZoc.set(b.style === 'modern' || b.style === 'hospital' ? '#475569' : zocaloHexes[i % zocaloHexes.length]);
    cRoof.set(b.roofColor);

    const n = pts.length;
    for (let j = 0; j < n; j++) {
      const a = pts[j];
      const c = pts[(j + 1) % n];
      const dx = c[0] - a[0];
      const dz = c[1] - a[1];
      const edgeLen = Math.hypot(dx, dz);
      if (edgeLen < 0.2) continue;

      const nx = dz / edgeLen;
      const nz = -dx / edgeLen;

      // LOD0 Main wall facade
      const uSpan = edgeLen / 5.2;
      const vSpan = (topY - baseY) / 5.2;
      pushQuad(
        cb.wallPos, cb.wallNorm, cb.wallUv, cb.wallCol,
        a[0], baseY, a[1],
        c[0], baseY, c[1],
        topY, topY,
        nx, nz,
        0, uSpan, 0, vSpan,
        cWall.r, cWall.g, cWall.b
      );

      // LOD1 lightweight combined wall silhouette (no UVs/texture maps)
      cb.lod1Pos.push(
        a[0], baseY, a[1],
        c[0], topY, c[1],
        c[0], baseY, c[1],
        a[0], baseY, a[1],
        a[0], topY, a[1],
        c[0], topY, c[1]
      );
      for (let q = 0; q < 6; q++) {
        cb.lod1Norm.push(nx, 0, nz);
        cb.lod1Col.push(cWall.r, cWall.g, cWall.b);
      }

      // LOD0 Paisa ground-floor zócalo wainscot offset 0.05m outward
      const ox = nx * 0.05;
      const oz = nz * 0.05;
      pushQuad(
        cb.zocPos, cb.zocNorm, cb.zocUv, cb.zocCol,
        a[0] + ox, baseY, a[1] + oz,
        c[0] + ox, baseY, c[1] + oz,
        zocTopY, zocTopY,
        nx, nz,
        0, uSpan, 0, 1,
        cZoc.r, cZoc.g, cZoc.b
      );

      // LOD0 Architectural paned window strips
      if (edgeLen >= 2.8) {
        const wOx = nx * 0.075;
        const wOz = nz * 0.075;
        const padT = Math.min(0.16, 0.55 / edgeLen);
        const wx1 = a[0] + dx * padT + wOx;
        const wz1 = a[1] + dz * padT + wOz;
        const wx2 = a[0] + dx * (1 - padT) + wOx;
        const wz2 = a[1] + dz * (1 - padT) + wOz;
        const usableLen = edgeLen * (1 - padT * 2);
        const uRepeat = Math.max(1, Math.round(usableLen / 3.0));
        const totalFloors = Math.min(Math.max(1, b.floors), 6);
        for (let fl = 0; fl < totalFloors; fl++) {
          const wy0 = fl === 0 ? maxGy + 1.15 : maxGy + 3.0 + (fl - 1) * 3.0;
          const wy1 = wy0 + (fl === 0 ? 1.55 : 1.45);
          if (wy1 > topY - 0.35) break;
          pushQuad(
            cb.winPos, cb.winNorm, cb.winUv, cb.winCol,
            wx1, wy0, wz1,
            wx2, wy0, wz2,
            wy1, wy1,
            nx, nz,
            0, uRepeat, 0, 1,
            1, 1, 1
          );
        }
      }
    }

    // Triangulated exact-footprint roof cap (pitched for colonial/brick, flat slab for modern)
    const contour = pts.map(([px, pz]) => new THREE.Vector2(px, pz));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const isPitched = b.style === 'brick' || b.style === 'colonial' || b.style === 'church';
    const roofPeakY = topY + (isPitched ? Math.min(2.8, Math.max(1.1, Math.min(b.width, b.depth) * 0.16)) : 0.35);

    if (isPitched && pts.length <= 8) {
      for (let j = 0; j < n; j++) {
        const a = pts[j];
        const c = pts[(j + 1) % n];
        const ax = a[0], az = a[1];
        const cx = c[0], cz = c[1];
        const mx = b.x, mz = b.z;
        const ux = cx - ax, uy = 0, uz = cz - az;
        const vx = mx - ax, vy = roofPeakY - topY, vz = mz - az;
        let rnx = uy * vz - uz * vy;
        let rny = uz * vx - ux * vz;
        let rnz = ux * vy - uy * vx;
        if (rny < 0) { rnx = -rnx; rny = -rny; rnz = -rnz; }
        const rLen = Math.hypot(rnx, rny, rnz) || 1;
        rnx /= rLen; rny /= rLen; rnz /= rLen;

        const crossY = (cx - ax) * (mz - az) - (cz - az) * (mx - ax);
        if (crossY < 0) {
          cb.roofPos.push(ax, topY, az, cx, topY, cz, mx, roofPeakY, mz);
          cb.roofUv.push(ax / 4, az / 4, cx / 4, cz / 4, mx / 4, mz / 4);
          cb.lod1Pos.push(ax, topY, az, cx, topY, cz, mx, roofPeakY, mz);
        } else {
          cb.roofPos.push(ax, topY, az, mx, roofPeakY, mz, cx, topY, cz);
          cb.roofUv.push(ax / 4, az / 4, mx / 4, mz / 4, cx / 4, cz / 4);
          cb.lod1Pos.push(ax, topY, az, mx, roofPeakY, mz, cx, topY, cz);
        }
        for (let k = 0; k < 3; k++) {
          cb.roofNorm.push(rnx, rny, rnz);
          cb.roofCol.push(cRoof.r, cRoof.g, cRoof.b);
          cb.lod1Norm.push(rnx, rny, rnz);
          cb.lod1Col.push(cRoof.r, cRoof.g, cRoof.b);
        }
      }
    } else {
      for (let t = 0; t < tris.length; t++) {
        const [ia, ib, ic] = tris[t];
        const pa = pts[ia];
        const pb = pts[ib];
        const pc = pts[ic];
        const crossY = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
        const order = crossY < 0 ? [pa, pb, pc] : [pa, pc, pb];
        for (let k = 0; k < 3; k++) {
          const [px, pz] = order[k];
          cb.roofPos.push(px, roofPeakY, pz);
          cb.roofNorm.push(0, 1, 0);
          cb.roofUv.push(px / 5, pz / 5);
          cb.roofCol.push(cRoof.r, cRoof.g, cRoof.b);
          cb.lod1Pos.push(px, roofPeakY, pz);
          cb.lod1Norm.push(0, 1, 0);
          cb.lod1Col.push(cRoof.r, cRoof.g, cRoof.b);
        }
      }
    }
  }

  const wallMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: textures.facadeMap,
      bumpMap: textures.facadeBump,
      bumpScale: 0.22,
      roughnessMap: textures.facadeRoughness,
      roughness: 0.86,
      metalness: 0.02,
    })
  );
  const zocMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.02,
    })
  );
  const roofMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: textures.roofMap,
      bumpMap: textures.roofBump,
      bumpScale: 0.24,
      roughnessMap: textures.roofRoughness,
      roughness: 0.78,
      metalness: 0.05,
    })
  );
  const windowInstMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.windowMap,
      emissive: 0xfbbf24,
      emissiveIntensity: 0.06,
      roughness: 0.24,
      metalness: 0.28,
    })
  );
  const buildingLod1Mat = track(
    new THREE.MeshLambertMaterial({
      color: 0xffffff,
      vertexColors: true,
    })
  );

  interface BuildingChunkRig {
    group: THREE.Group;
    lod0Group: THREE.Group;
    lod1Mesh: THREE.Mesh;
    shadowMeshes: THREE.Mesh[];
    centerX: number;
    centerZ: number;
    radius: number;
  }
  const buildingChunks: BuildingChunkRig[] = [];

  const makeChunkMesh = (
    pos: number[],
    norm: number[],
    uv: number[] | null,
    col: number[],
    mat: THREE.Material,
    castShadow: boolean,
    receiveShadow: boolean
  ): THREE.Mesh => {
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    if (uv) {
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.frustumCulled = true;
    return mesh;
  };

  for (const cb of chunkBufferMap.values()) {
    if (cb.wallPos.length === 0) continue;
    const chunkGroup = new THREE.Group();
    const lod0Group = new THREE.Group();
    const shadowMeshes: THREE.Mesh[] = [];

    const wallMesh = makeChunkMesh(cb.wallPos, cb.wallNorm, cb.wallUv, cb.wallCol, wallMat, true, true);
    lod0Group.add(wallMesh);
    shadowMeshes.push(wallMesh);

    if (cb.zocPos.length > 0) {
      lod0Group.add(makeChunkMesh(cb.zocPos, cb.zocNorm, cb.zocUv, cb.zocCol, zocMat, false, true));
    }
    if (cb.roofPos.length > 0) {
      const roofMesh = makeChunkMesh(cb.roofPos, cb.roofNorm, cb.roofUv, cb.roofCol, roofMat, true, true);
      lod0Group.add(roofMesh);
      shadowMeshes.push(roofMesh);
    }
    if (cb.winPos.length > 0) {
      lod0Group.add(makeChunkMesh(cb.winPos, cb.winNorm, cb.winUv, cb.winCol, windowInstMat, false, false));
    }

    const lod1Mesh = makeChunkMesh(cb.lod1Pos, cb.lod1Norm, null, cb.lod1Col, buildingLod1Mat, false, false);
    lod1Mesh.visible = false;

    const bs = wallMesh.geometry.boundingSphere;
    chunkGroup.add(lod0Group, lod1Mesh);
    worldGroup.add(chunkGroup);

    buildingChunks.push({
      group: chunkGroup,
      lod0Group,
      lod1Mesh,
      shadowMeshes,
      centerX: bs ? bs.center.x : 0,
      centerZ: bs ? bs.center.z : 0,
      radius: bs ? bs.radius : BLDG_CHUNK_SIZE * 0.75,
    });
  }

  // ---------------------------------------------------------------------------
  // 5. HERO 1:1 CALDAS LANDMARKS (EXACT REAL LOCATIONS)
  // ---------------------------------------------------------------------------
  const ringMat = track(new THREE.MeshStandardMaterial({ color: 0xd6c7b2, roughness: 0.8 }));
  const curbMat = track(new THREE.MeshStandardMaterial({ color: 0xc8b9a3, roughness: 0.78 }));
  const whiteStuccoMat = track(new THREE.MeshStandardMaterial({ color: 0xf8f4ec, roughness: 0.65 }));
  const terracottaMat = track(new THREE.MeshStandardMaterial({ color: 0xb4532a, roughness: 0.68 }));
  const darkWoodMat = track(new THREE.MeshStandardMaterial({ color: 0x5c2c16, roughness: 0.76 }));
  const ironMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.68 }));
  const goldMat = track(new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.25, metalness: 0.8 }));
  const clayRoofMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.roofMap,
      bumpMap: textures.roofBump,
      bumpScale: 0.22,
      roughness: 0.72,
    })
  );

  // 5A. Central Kiosco / Bandstand at exact real Parque Principal spot (-1, 2)
  const parkGroup = new THREE.Group();
  worldGroup.add(parkGroup);
  const kx = CALDAS_KIOSCO_XZ.x;
  const kz = CALDAS_KIOSCO_XZ.z;
  const ky = groundHeightAtXZ(kx, kz);

  const podium = new THREE.Mesh(track(new THREE.CylinderGeometry(4.8, 5.2, 0.72, 8)), ringMat);
  podium.position.set(kx, ky + 0.48, kz);
  podium.castShadow = true;
  podium.receiveShadow = true;
  parkGroup.add(podium);

  const balustrade = new THREE.Mesh(track(new THREE.TorusGeometry(4.4, 0.1, 6, 8)), whiteStuccoMat);
  balustrade.rotation.x = Math.PI / 2;
  balustrade.position.set(kx, ky + 1.38, kz);
  parkGroup.add(balustrade);

  const colGeo = track(new THREE.CylinderGeometry(0.18, 0.22, 3.4, 8));
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const col = new THREE.Mesh(colGeo, whiteStuccoMat);
    col.position.set(kx + Math.cos(ang) * 3.9, ky + 2.45, kz + Math.sin(ang) * 3.9);
    col.castShadow = true;
    parkGroup.add(col);
  }
  const kioskRoof = new THREE.Mesh(track(new THREE.ConeGeometry(5.5, 2.8, 8)), clayRoofMat);
  kioskRoof.position.set(kx, ky + 5.5, kz);
  kioskRoof.castShadow = true;
  const kioskFinial = new THREE.Mesh(track(new THREE.SphereGeometry(0.35, 10, 8)), goldMat);
  kioskFinial.position.set(kx, ky + 7.05, kz);
  parkGroup.add(kioskRoof, kioskFinial);

  // Tiered stone fountain in southern quadrant of Parque Principal
  const fGroup = new THREE.Group();
  fGroup.position.set(9.5, groundHeightAtXZ(9.5, 12.5) + 0.14, 12.5);
  const fBasin = new THREE.Mesh(track(new THREE.CylinderGeometry(2.3, 2.6, 0.65, 16)), curbMat);
  fBasin.position.y = 0.34;
  const fWater = new THREE.Mesh(track(new THREE.CylinderGeometry(2.05, 2.05, 0.1, 16)), riverWaterMat);
  fWater.position.y = 0.66;
  const fPed = new THREE.Mesh(track(new THREE.CylinderGeometry(0.35, 0.5, 1.5, 10)), whiteStuccoMat);
  fPed.position.y = 1.05;
  const fBowl = new THREE.Mesh(track(new THREE.CylinderGeometry(1.1, 0.45, 0.35, 14)), whiteStuccoMat);
  fBowl.position.y = 1.75;
  fGroup.add(fBasin, fWater, fPed, fBowl);
  parkGroup.add(fGroup);

  // Colorful "CALDAS" plaza landmark monument along north edge of Parque Principal
  const signTex = track(makeCaldasSignTexture());
  const signBoardMat = track(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45 }));
  const signGroup = new THREE.Group();
  signGroup.position.set(10.5, groundHeightAtXZ(10.5, -21.5) + 0.15, -21.5);
  signGroup.rotation.y = -0.14;
  const signPlinth = new THREE.Mesh(track(new THREE.BoxGeometry(5.8, 0.55, 1.2)), curbMat);
  signPlinth.position.y = 0.28;
  const signBoard = new THREE.Mesh(track(new THREE.BoxGeometry(5.4, 1.4, 0.28)), [
    curbMat, curbMat, curbMat, curbMat, signBoardMat, signBoardMat,
  ]);
  signBoard.position.y = 1.26;
  signBoard.castShadow = true;
  signGroup.add(signPlinth, signBoard);
  parkGroup.add(signGroup);

  // Park wooden benches around Kiosco ring (12 instanced)
  const benchGeo = track(new THREE.BoxGeometry(2.0, 0.52, 0.68));
  const benchMat = track(new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.8 }));
  const benchesInst = new THREE.InstancedMesh(benchGeo, benchMat, 12);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    const bx = kx + Math.cos(ang) * 9.5;
    const bz = kz + Math.sin(ang) * 9.5;
    dummy.position.set(bx, groundHeightAtXZ(bx, bz) + 0.44, bz);
    dummy.rotation.set(0, -ang + Math.PI / 2, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    benchesInst.setMatrixAt(i, dummy.matrix);
  }
  benchesInst.instanceMatrix.needsUpdate = true;
  parkGroup.add(benchesInst);

  // 5B. Catedral Nuestra Señora de las Mercedes Twin Bell Towers on its REAL footprint (-80, 8)
  const catedralBldg = CALDAS_BUILDINGS.find((b) => b.id === 'bldg-catedral');
  if (catedralBldg) {
    const cx = catedralBldg.x;
    const cz = catedralBldg.z;
    const cy = groundHeightAtXZ(cx, cz);
    const catGroup = new THREE.Group();
    catGroup.position.set(cx, cy, cz);

    const catTrimMat = track(new THREE.MeshStandardMaterial({ color: 0xd6c3a5, roughness: 0.62 }));
    const darkArchMat = track(new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.85 }));

    for (const tz of [-9.5, 9.5]) {
      const tower = new THREE.Mesh(track(new THREE.BoxGeometry(6.2, 26, 6.2)), whiteStuccoMat);
      tower.position.set(11.5, 13.0, tz);
      tower.castShadow = true;
      const belfry = new THREE.Mesh(track(new THREE.BoxGeometry(5.0, 5.8, 5.0)), catTrimMat);
      belfry.position.set(11.5, 28.2, tz);
      const arch = new THREE.Mesh(track(new THREE.BoxGeometry(5.2, 2.8, 2.0)), darkArchMat);
      arch.position.set(11.5, 28.0, tz);
      const spire = new THREE.Mesh(track(new THREE.ConeGeometry(2.7, 5.5, 8)), clayRoofMat);
      spire.position.set(11.5, 33.8, tz);
      const crossV = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, 2.4, 0.3)), goldMat);
      crossV.position.set(11.5, 37.4, tz);
      const crossH = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, 0.3, 1.4)), goldMat);
      crossH.position.set(11.5, 37.9, tz);
      catGroup.add(tower, belfry, arch, spire, crossV, crossH);
    }

    const roseWin = new THREE.Mesh(
      track(new THREE.CylinderGeometry(2.2, 2.2, 0.5, 16)),
      track(new THREE.MeshStandardMaterial({ color: 0x1e3a8a, emissive: 0x2563eb, emissiveIntensity: 0.45 }))
    );
    roseWin.rotation.z = Math.PI / 2;
    roseWin.position.set(14.6, 13.5, 0);
    catGroup.add(roseWin);
    worldGroup.add(catGroup);
  }

  // 5C. Colombia & Antioquia Flagpoles at real Plazoleta Centro Administrativo / Alcaldía (74, 5)
  {
    const fx = 74;
    const fz = 5;
    const fy = groundHeightAtXZ(fx, fz);
    const flagGroup = new THREE.Group();
    flagGroup.position.set(fx, fy, fz);
    const poleGeo = track(new THREE.CylinderGeometry(0.07, 0.1, 8.5, 8));
    const colPole = new THREE.Mesh(poleGeo, ironMat);
    colPole.position.set(-2.2, 4.25, 0);
    const antPole = new THREE.Mesh(poleGeo, ironMat);
    antPole.position.set(2.2, 4.25, 0);
    const fYellow = new THREE.Mesh(track(new THREE.BoxGeometry(2.0, 0.6, 0.06)), track(new THREE.MeshStandardMaterial({ color: 0xfacc15 })));
    fYellow.position.set(-1.2, 8.0, 0);
    const fBlue = new THREE.Mesh(track(new THREE.BoxGeometry(2.0, 0.3, 0.06)), track(new THREE.MeshStandardMaterial({ color: 0x1d4ed8 })));
    fBlue.position.set(-1.2, 7.55, 0);
    const fRed = new THREE.Mesh(track(new THREE.BoxGeometry(2.0, 0.3, 0.06)), track(new THREE.MeshStandardMaterial({ color: 0xdc2626 })));
    fRed.position.set(-1.2, 7.25, 0);
    const aWhite = new THREE.Mesh(track(new THREE.BoxGeometry(2.0, 0.58, 0.06)), whiteStuccoMat);
    aWhite.position.set(3.2, 7.9, 0);
    const aGreen = new THREE.Mesh(track(new THREE.BoxGeometry(2.0, 0.58, 0.06)), track(new THREE.MeshStandardMaterial({ color: 0x15803d })));
    aGreen.position.set(3.2, 7.32, 0);
    flagGroup.add(colPole, antPole, fYellow, fBlue, fRed, aWhite, aGreen);
    worldGroup.add(flagGroup);
  }

  // ---------------------------------------------------------------------------
  // 6. INSTANCED PAISA VEGETATION, STREETLIGHTS & FUNCTIONAL TRAFFIC SIGNALS
  // ---------------------------------------------------------------------------
  const rng = makeRng(20261213);
  const treeSpots: Array<{ x: number; y: number; z: number; scale: number; isPalm: boolean }> = [];

  // Place lush trees inside Parque Principal perimeter corners (strictly clear of spawn & Kiosco)
  const parqueTrees: Array<[number, number, boolean]> = [
    [-16, -16, false], [16, -16, true], [-16, 16, false], [16, 16, false],
    [-20, 0, true], [20, 0, false], [-8, 18, false], [-18, -8, true],
    [18, 8, true], [-6, -18, false],
  ];
  for (const [tx, tz, isPalm] of parqueTrees) {
    treeSpots.push({ x: tx, y: groundHeightAtXZ(tx, tz), z: tz, scale: 0.9 + rng() * 0.3, isPalm });
  }

  // Scatter trees cleanly across real Caldas green spaces & Andean slopes (never inside buildings or roads!)
  for (let attempt = 0; attempt < 950 && treeSpots.length < 340; attempt++) {
    const tx = -620 + rng() * 1240;
    const tz = -620 + rng() * 1240;
    if (Math.abs(tx) < 35 && Math.abs(tz) < 35) continue;
    if (isNearAnyRoadXZ(tx, tz, 3.2)) continue;
    const nearCols = queryStaticCollidersNear(tx, tz, 4.5);
    let blocked = false;
    for (let k = 0; k < nearCols.length; k++) {
      const col = nearCols[k];
      const rad = col.kind === 'box' ? Math.max(col.halfW, col.halfD) + 2.5 : col.radius + 2.5;
      const dx = tx - col.x;
      const dz = tz - col.z;
      if (dx * dx + dz * dz < rad * rad) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    treeSpots.push({
      x: tx,
      y: groundHeightAtXZ(tx, tz),
      z: tz,
      scale: 0.8 + rng() * 0.55,
      isPalm: rng() < 0.25,
    });
  }

  const trunkGeo = track(new THREE.CylinderGeometry(0.18, 0.32, 3.8, 7));
  const trunkMat = track(new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.9 }));
  // Sculpted 4-cluster tropical canopy (LOD0) + single low-poly icosahedron crown (LOD1)
  const crownParts: THREE.BufferGeometry[] = [];
  const cMain = new THREE.DodecahedronGeometry(2.15, 1);
  cMain.translate(0, 0.15, 0);
  crownParts.push(normalizeForMerge(cMain));
  const cSub1 = new THREE.DodecahedronGeometry(1.55, 1);
  cSub1.translate(1.25, -0.25, 0.75);
  crownParts.push(normalizeForMerge(cSub1));
  const cSub2 = new THREE.DodecahedronGeometry(1.45, 1);
  cSub2.translate(-1.15, -0.15, -0.85);
  crownParts.push(normalizeForMerge(cSub2));
  const cTop = new THREE.DodecahedronGeometry(1.35, 1);
  cTop.translate(-0.3, 1.15, 0.4);
  crownParts.push(normalizeForMerge(cTop));
  const crownGeo = track(mergeGeometries(crownParts, false));
  crownParts.forEach((g) => g.dispose());
  const crownLoGeo = track(new THREE.IcosahedronGeometry(2.35, 0));

  const crownMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84 }));
  const leafColors = [
    new THREE.Color('#2d6a4f'),
    new THREE.Color('#3b875e'),
    new THREE.Color('#386641'),
    new THREE.Color('#4d8b56'),
    new THREE.Color('#5f9347'),
  ];

  const PROP_CELL_SIZE = 280;
  interface TreeCellRig {
    group: THREE.Group;
    trunksInst: THREE.InstancedMesh;
    crownsHiInst: THREE.InstancedMesh;
    crownsLoInst: THREE.InstancedMesh;
    centerX: number;
    centerZ: number;
    radius: number;
  }
  const treeCellsMap = new Map<string, typeof treeSpots>();
  for (let i = 0; i < treeSpots.length; i++) {
    const t = treeSpots[i];
    const key = `${Math.floor(t.x / PROP_CELL_SIZE)},${Math.floor(t.z / PROP_CELL_SIZE)}`;
    let list = treeCellsMap.get(key);
    if (!list) {
      list = [];
      treeCellsMap.set(key, list);
    }
    list.push(t);
  }
  const treeCells: TreeCellRig[] = [];
  for (const list of treeCellsMap.values()) {
    const cellGroup = new THREE.Group();
    const trunksInst = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length);
    const crownsHiInst = new THREE.InstancedMesh(crownGeo, crownMat, list.length);
    const crownsLoInst = new THREE.InstancedMesh(crownLoGeo, crownMat, list.length);
    let sumX = 0;
    let sumZ = 0;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      sumX += t.x;
      sumZ += t.z;
      const hScale = t.isPalm ? t.scale * 1.35 : t.scale;
      dummy.position.set(t.x, t.y + 1.9 * hScale, t.z);
      dummy.rotation.set(0, i * 0.7, 0);
      dummy.scale.set(t.scale * (t.isPalm ? 0.78 : 1), hScale, t.scale * (t.isPalm ? 0.78 : 1));
      dummy.updateMatrix();
      trunksInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(t.x, t.y + 4.15 * hScale, t.z);
      dummy.scale.set(t.scale * (t.isPalm ? 1.1 : 1.0), t.scale * (t.isPalm ? 0.78 : 0.95), t.scale * (t.isPalm ? 1.1 : 1.0));
      dummy.updateMatrix();
      crownsHiInst.setMatrixAt(i, dummy.matrix);
      crownsLoInst.setMatrixAt(i, dummy.matrix);
      const col = leafColors[i % leafColors.length];
      crownsHiInst.setColorAt(i, col);
      crownsLoInst.setColorAt(i, col);
    }
    trunksInst.instanceMatrix.needsUpdate = true;
    crownsHiInst.instanceMatrix.needsUpdate = true;
    crownsLoInst.instanceMatrix.needsUpdate = true;
    if (crownsHiInst.instanceColor) crownsHiInst.instanceColor.needsUpdate = true;
    if (crownsLoInst.instanceColor) crownsLoInst.instanceColor.needsUpdate = true;
    trunksInst.computeBoundingSphere();
    crownsHiInst.computeBoundingSphere();
    crownsLoInst.computeBoundingSphere();
    crownsLoInst.visible = false;

    const cx = sumX / list.length;
    const cz = sumZ / list.length;
    let maxR2 = 30 * 30;
    for (let i = 0; i < list.length; i++) {
      const dx = list[i].x - cx;
      const dz = list[i].z - cz;
      const d2 = dx * dx + dz * dz + 100;
      if (d2 > maxR2) maxR2 = d2;
    }

    cellGroup.add(trunksInst, crownsHiInst, crownsLoInst);
    worldGroup.add(cellGroup);
    treeCells.push({
      group: cellGroup,
      trunksInst,
      crownsHiInst,
      crownsLoInst,
      centerX: cx,
      centerZ: cz,
      radius: Math.sqrt(maxR2),
    });
  }

  // Streetlights along real Caldas main streets & Parque Principal (spatially chunked)
  const lampPositions: Array<{ x: number; y: number; z: number; rotY: number }> = [];
  for (let i = 0; i < CALDAS_ROAD_NODES.length && lampPositions.length < 130; i += 3) {
    const node = CALDAS_ROAD_NODES[i];
    if (!node.isMain && i % 6 !== 0) continue;
    const nx = lngToX(node.lng);
    const nz = latToZ(node.lat);
    if (Math.abs(nx) > 560 || Math.abs(nz) > 560) continue;
    const lx = nx + 4.8;
    const lz = nz + 3.2;
    lampPositions.push({ x: lx, y: groundHeightAtXZ(lx, lz), z: lz, rotY: (i * 1.1) % (Math.PI * 2) });
  }

  const lampPoleGeo = track(new THREE.CylinderGeometry(0.08, 0.12, 5.8, 6));
  const lampBulbGeo = track(new THREE.SphereGeometry(0.24, 8, 8));
  const bulbMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xfbbf24,
      emissiveIntensity: 0.35,
      roughness: 0.25,
    })
  );
  interface LampCellRig {
    group: THREE.Group;
    centerX: number;
    centerZ: number;
    radius: number;
  }
  const lampCellsMap = new Map<string, typeof lampPositions>();
  for (let i = 0; i < lampPositions.length; i++) {
    const lp = lampPositions[i];
    const key = `${Math.floor(lp.x / PROP_CELL_SIZE)},${Math.floor(lp.z / PROP_CELL_SIZE)}`;
    let list = lampCellsMap.get(key);
    if (!list) {
      list = [];
      lampCellsMap.set(key, list);
    }
    list.push(lp);
  }
  const lampCells: LampCellRig[] = [];
  for (const list of lampCellsMap.values()) {
    const cellGroup = new THREE.Group();
    const lampsInst = new THREE.InstancedMesh(lampPoleGeo, ironMat, list.length);
    const bulbsInst = new THREE.InstancedMesh(lampBulbGeo, bulbMat, list.length);
    let sumX = 0;
    let sumZ = 0;
    for (let i = 0; i < list.length; i++) {
      const lp = list[i];
      sumX += lp.x;
      sumZ += lp.z;
      dummy.position.set(lp.x, lp.y + 2.9, lp.z);
      dummy.rotation.set(0, lp.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lampsInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(lp.x, lp.y + 5.85, lp.z);
      dummy.updateMatrix();
      bulbsInst.setMatrixAt(i, dummy.matrix);
    }
    lampsInst.instanceMatrix.needsUpdate = true;
    bulbsInst.instanceMatrix.needsUpdate = true;
    lampsInst.computeBoundingSphere();
    bulbsInst.computeBoundingSphere();

    const cx = sumX / list.length;
    const cz = sumZ / list.length;
    let maxR2 = 25 * 25;
    for (let i = 0; i < list.length; i++) {
      const dx = list[i].x - cx;
      const dz = list[i].z - cz;
      const d2 = dx * dx + dz * dz + 64;
      if (d2 > maxR2) maxR2 = d2;
    }

    cellGroup.add(lampsInst, bulbsInst);
    worldGroup.add(cellGroup);
    lampCells.push({
      group: cellGroup,
      centerX: cx,
      centerZ: cz,
      radius: Math.sqrt(maxR2),
    });
  }

  // Functional Instanced Traffic Signals at Real Caldas Intersections
  interface TrafficSignalRig {
    nodeId: string;
    x: number;
    y: number;
    z: number;
    nsLensStart: number;
    ewLensStart: number;
    lastNs: SignalColor | '';
    lastEw: SignalColor | '';
  }
  const trafficSignalRigs: TrafficSignalRig[] = [];

  const sigIronParts: THREE.BufferGeometry[] = [];
  const sPost = new THREE.CylinderGeometry(0.11, 0.15, 5.4, 8);
  sPost.translate(0, 2.7, 0);
  sigIronParts.push(normalizeForMerge(sPost));
  const sArm = new THREE.BoxGeometry(3.2, 0.14, 0.14);
  sArm.translate(-1.55, 5.25, 0);
  sigIronParts.push(normalizeForMerge(sArm));
  const sHousing = new THREE.BoxGeometry(0.46, 1.32, 0.34);
  sHousing.translate(-2.65, 4.82, 0);
  sigIronParts.push(normalizeForMerge(sHousing));
  const sigPostIronGeo = track(mergeGeometries(sigIronParts, false));
  sigIronParts.forEach((g) => g.dispose());

  const sigTrimGeo = track(new THREE.BoxGeometry(0.52, 1.38, 0.06));
  sigTrimGeo.translate(-2.65, 4.82, -0.15);
  const sigYellowFrameMat = track(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45 }));
  const sigLensGeo = track(new THREE.SphereGeometry(0.135, 8, 8));
  const sigLensMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff }));

  const signalPostPlacements: Array<{ px: number; py: number; pz: number; rotY: number }> = [];
  for (const cfg of CALDAS_SIGNALIZED_NODES) {
    const node = getRoadNodeById(cfg.nodeId);
    if (!node) continue;
    const xz = latLngToMetersXZ(node.lat, node.lng);
    const offset = node.isMain ? 6.2 : 5.2;

    const nsLensStart = signalPostPlacements.length * 6;
    const sx1 = xz.x + offset;
    const sz1 = xz.z + offset;
    signalPostPlacements.push({ px: sx1, py: groundHeightAtXZ(sx1, sz1), pz: sz1, rotY: 0 });

    const ewLensStart = signalPostPlacements.length * 6;
    const sx2 = xz.x - offset;
    const sz2 = xz.z - offset;
    signalPostPlacements.push({ px: sx2, py: groundHeightAtXZ(sx2, sz2), pz: sz2, rotY: Math.PI / 2 });

    trafficSignalRigs.push({
      nodeId: cfg.nodeId,
      x: xz.x,
      y: groundHeightAtXZ(xz.x, xz.z),
      z: xz.z,
      nsLensStart,
      ewLensStart,
      lastNs: '',
      lastEw: '',
    });
  }

  const totalSignalPosts = Math.max(1, signalPostPlacements.length);
  const sigPostsIronInst = new THREE.InstancedMesh(sigPostIronGeo, ironMat, totalSignalPosts);
  const sigBackingsInst = new THREE.InstancedMesh(sigTrimGeo, sigYellowFrameMat, totalSignalPosts);
  const sigLensesInst = new THREE.InstancedMesh(sigLensGeo, sigLensMat, totalSignalPosts * 6);
  sigPostsIronInst.count = signalPostPlacements.length;
  sigBackingsInst.count = signalPostPlacements.length;
  sigLensesInst.count = signalPostPlacements.length * 6;

  const _postMat4 = new THREE.Matrix4();
  const _lensLocalMat4 = new THREE.Matrix4();
  const _lensWorldMat4 = new THREE.Matrix4();
  const _initLensCol = new THREE.Color(0x222222);
  const lensLocalYs = [0.38, 0.0, -0.38];

  for (let p = 0; p < signalPostPlacements.length; p++) {
    const pl = signalPostPlacements[p];
    dummy.position.set(pl.px, pl.py, pl.pz);
    dummy.rotation.set(0, pl.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    _postMat4.copy(dummy.matrix);
    sigPostsIronInst.setMatrixAt(p, _postMat4);
    sigBackingsInst.setMatrixAt(p, _postMat4);

    let lIdx = p * 6;
    for (let li = 0; li < 3; li++) {
      const ly = 4.82 + lensLocalYs[li];
      _lensLocalMat4.makeTranslation(-2.65, ly, 0.17);
      _lensWorldMat4.multiplyMatrices(_postMat4, _lensLocalMat4);
      sigLensesInst.setMatrixAt(lIdx, _lensWorldMat4);
      sigLensesInst.setColorAt(lIdx, _initLensCol);
      lIdx++;
      _lensLocalMat4.makeTranslation(-2.65, ly, -0.17);
      _lensWorldMat4.multiplyMatrices(_postMat4, _lensLocalMat4);
      sigLensesInst.setMatrixAt(lIdx, _lensWorldMat4);
      sigLensesInst.setColorAt(lIdx, _initLensCol);
      lIdx++;
    }
  }
  sigPostsIronInst.instanceMatrix.needsUpdate = true;
  sigBackingsInst.instanceMatrix.needsUpdate = true;
  sigLensesInst.instanceMatrix.needsUpdate = true;
  if (sigLensesInst.instanceColor) sigLensesInst.instanceColor.needsUpdate = true;
  sigPostsIronInst.computeBoundingSphere();
  sigBackingsInst.computeBoundingSphere();
  sigLensesInst.computeBoundingSphere();
  worldGroup.add(sigPostsIronInst, sigBackingsInst, sigLensesInst);

  // Pool of dynamic warm streetlight & colored signal PointLights
  const pooledLights: THREE.PointLight[] = [];
  for (let i = 0; i < 6; i++) {
    const pt = new THREE.PointLight(0xffcb6b, 0, 38, 1.55);
    worldGroup.add(pt);
    pooledLights.push(pt);
  }
  const pooledSignalLights: THREE.PointLight[] = [];
  for (let i = 0; i < 2; i++) {
    const sl = new THREE.PointLight(0x22c55e, 0, 26, 1.6);
    worldGroup.add(sl);
    pooledSignalLights.push(sl);
  }

  // ---------------------------------------------------------------------------
  // 7. DYNAMIC GPS CHEVRONS, PULSING BEACON & PROXIMITY RING
  // ---------------------------------------------------------------------------
  const chevronMax = 140;
  const chevronGeo = track(new THREE.ConeGeometry(0.85, 1.9, 4));
  chevronGeo.rotateX(Math.PI / 2);
  chevronGeo.scale(1, 0.25, 1);
  const chevronMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    })
  );
  const routeChevrons = new THREE.InstancedMesh(chevronGeo, chevronMat, chevronMax);
  routeChevrons.count = 0;
  routeChevrons.frustumCulled = false;
  worldGroup.add(routeChevrons);

  const beaconMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const beaconBeam = new THREE.Mesh(track(new THREE.CylinderGeometry(1.15, 1.5, 42, 16, 1, true)), beaconMat);
  beaconBeam.visible = false;
  worldGroup.add(beaconBeam);

  const ringGeo = track(new THREE.RingGeometry(2.1, 2.75, 28));
  ringGeo.rotateX(-Math.PI / 2);
  const nearbyRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    })
  );
  const nearbyRing = new THREE.Mesh(ringGeo, nearbyRingMat);
  nearbyRing.visible = false;
  worldGroup.add(nearbyRing);

  const beaconRing = new THREE.Mesh(ringGeo, beaconMat);
  beaconRing.visible = false;
  worldGroup.add(beaconRing);

  // Freeze static world matrices once so Three.js skips per-frame updates
  const dynamicObjects = new Set<THREE.Object3D>([
    routeChevrons,
    beaconBeam,
    beaconRing,
    nearbyRing,
    ...pooledLights,
    ...pooledSignalLights,
  ]);
  worldGroup.updateMatrixWorld(true);
  worldGroup.traverse((obj) => {
    if (obj !== worldGroup && !dynamicObjects.has(obj)) {
      obj.matrixAutoUpdate = false;
    }
  });

  // Pre-allocated lens colors & lamp-search buffers
  const _lensRedOn = new THREE.Color();
  const _lensYellowOn = new THREE.Color();
  const _lensGreenOn = new THREE.Color();
  const _lensRedOff = new THREE.Color(0x2e1212);
  const _lensYellowOff = new THREE.Color(0x2f230a);
  const _lensGreenOff = new THREE.Color(0x0d2917);

  const _bestLampIdx = new Int32Array(pooledLights.length);
  const _bestLampDist = new Float64Array(pooledLights.length);
  let lastLampRefX = 1e9;
  let lastLampRefZ = 1e9;
  let lastLampActive = false;
  let lastSigBoostBucket = -1;
  let lastRainBucket = -1;
  let lastNightBucket = -1;

  const setPostLensColors = (startIdx: number, active: SignalColor) => {
    const rCol = active === 'red' ? _lensRedOn : _lensRedOff;
    const yCol = active === 'yellow' ? _lensYellowOn : _lensYellowOff;
    const gCol = active === 'green' ? _lensGreenOn : _lensGreenOff;
    sigLensesInst.setColorAt(startIdx, rCol);
    sigLensesInst.setColorAt(startIdx + 1, rCol);
    sigLensesInst.setColorAt(startIdx + 2, yCol);
    sigLensesInst.setColorAt(startIdx + 3, yCol);
    sigLensesInst.setColorAt(startIdx + 4, gCol);
    sigLensesInst.setColorAt(startIdx + 5, gCol);
  };

  const signalHex = (c: SignalColor) => (c === 'green' ? 0x22c55e : c === 'yellow' ? 0xf59e0b : 0xef4444);

  const updateDynamicMarkers = (
    timeSec: number,
    activeRoute: LatLng[],
    beaconTarget: LatLng | null,
    beaconColor: string,
    nearbyRingXZ: { x: number; z: number } | null,
    nightAmount: number,
    playerXZ?: { x: number; z: number },
    rainAmount = 0,
    maxStreetLights = 6
  ) => {
    const nightBucket = Math.round(nightAmount * 50);
    if (nightBucket !== lastNightBucket) {
      lastNightBucket = nightBucket;
      windowInstMat.emissiveIntensity = 0.08 + nightAmount * 1.15;
      bulbMat.emissiveIntensity = 0.35 + nightAmount * 3.4;
    }

    const rainBucket = Math.round(rainAmount * 50);
    if (rainBucket !== lastRainBucket) {
      lastRainBucket = rainBucket;
      const dynamicAsphaltRough = Math.max(0.24, 0.85 - rainAmount * 0.56);
      roadMinorMat.roughness = dynamicAsphaltRough;
      roadMajorMat.roughness = dynamicAsphaltRough;
      capMat.roughness = dynamicAsphaltRough;
      sidewalkMat.roughness = Math.max(0.36, 0.9 - rainAmount * 0.44);
    }

    const refX = playerXZ?.x ?? 0;
    const refZ = playerXZ?.z ?? 0;

    const sigBoost = 1.0 + nightAmount * 0.55;
    const sigBoostBucket = Math.round(sigBoost * 20);
    const forceLensRefresh = sigBoostBucket !== lastSigBoostBucket;
    if (forceLensRefresh) {
      lastSigBoostBucket = sigBoostBucket;
      _lensRedOn.setRGB(2.45 * sigBoost, 0.28 * sigBoost, 0.22 * sigBoost);
      _lensYellowOn.setRGB(2.45 * sigBoost, 1.55 * sigBoost, 0.14 * sigBoost);
      _lensGreenOn.setRGB(0.22 * sigBoost, 2.35 * sigBoost, 0.65 * sigBoost);
    }

    let bestSig0 = -1;
    let bestSig1 = -1;
    let bestSigD0 = Infinity;
    let bestSigD1 = Infinity;
    let lensesDirty = false;

    for (let i = 0; i < trafficSignalRigs.length; i++) {
      const rig = trafficSignalRigs[i];
      const st = getSignalStateAt(rig.nodeId, timeSec);
      if (forceLensRefresh || rig.lastNs !== st.ns) {
        rig.lastNs = st.ns;
        setPostLensColors(rig.nsLensStart, st.ns);
        lensesDirty = true;
      }
      if (forceLensRefresh || rig.lastEw !== st.ew) {
        rig.lastEw = st.ew;
        setPostLensColors(rig.ewLensStart, st.ew);
        lensesDirty = true;
      }

      const dx = rig.x - refX;
      const dz = rig.z - refZ;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestSigD0) {
        bestSigD1 = bestSigD0;
        bestSig1 = bestSig0;
        bestSigD0 = d2;
        bestSig0 = i;
      } else if (d2 < bestSigD1) {
        bestSigD1 = d2;
        bestSig1 = i;
      }
    }

    if (lensesDirty && sigLensesInst.instanceColor) {
      sigLensesInst.instanceColor.needsUpdate = true;
    }

    const dynamicLightsOn = maxStreetLights > 0;
    const sigIntensity = 2.8 + nightAmount * 12.0 + rainAmount * 4.5;
    for (let k = 0; k < 2; k++) {
      const idx = k === 0 ? bestSig0 : bestSig1;
      const distSq = k === 0 ? bestSigD0 : bestSigD1;
      const sl = pooledSignalLights[k];
      if (dynamicLightsOn && idx >= 0 && distSq < 95 * 95) {
        const rig = trafficSignalRigs[idx];
        const st = getSignalStateAt(rig.nodeId, timeSec);
        sl.position.set(rig.x, rig.y + 5.2, rig.z);
        sl.color.setHex(signalHex(st.ns));
        sl.intensity = sigIntensity;
      } else {
        sl.intensity = 0;
      }
    }

    const lampStrength = Math.max(nightAmount, rainAmount * 0.45);
    const activeLightBudget = Math.max(0, Math.min(pooledLights.length, maxStreetLights));
    const lampsActive = activeLightBudget > 0 && lampStrength > 0.1 && lampPositions.length > 0;
    if (lampsActive) {
      const movedSq = (refX - lastLampRefX) * (refX - lastLampRefX) + (refZ - lastLampRefZ) * (refZ - lastLampRefZ);
      const lightCount = activeLightBudget;
      if (!lastLampActive || movedSq > 6.25) {
        lastLampRefX = refX;
        lastLampRefZ = refZ;
        for (let k = 0; k < pooledLights.length; k++) {
          _bestLampIdx[k] = -1;
          _bestLampDist[k] = Infinity;
        }
        for (let i = 0; i < lampPositions.length; i++) {
          const lp = lampPositions[i];
          const dx = lp.x - refX;
          const dz = lp.z - refZ;
          const d2 = dx * dx + dz * dz;
          if (d2 >= _bestLampDist[lightCount - 1]) continue;
          for (let k = 0; k < lightCount; k++) {
            if (d2 < _bestLampDist[k]) {
              for (let m = lightCount - 1; m > k; m--) {
                _bestLampDist[m] = _bestLampDist[m - 1];
                _bestLampIdx[m] = _bestLampIdx[m - 1];
              }
              _bestLampDist[k] = d2;
              _bestLampIdx[k] = i;
              break;
            }
          }
        }
        for (let k = 0; k < lightCount; k++) {
          const idx = _bestLampIdx[k];
          if (idx >= 0) {
            const lp = lampPositions[idx];
            pooledLights[k].position.set(lp.x, lp.y + 5.4, lp.z);
          }
        }
      }
      const lampIntensity = lampStrength * 24;
      for (let k = 0; k < pooledLights.length; k++) {
        pooledLights[k].intensity = k < lightCount && _bestLampIdx[k] >= 0 ? lampIntensity : 0;
      }
      lastLampActive = true;
    } else if (lastLampActive || activeLightBudget === 0) {
      for (let k = 0; k < pooledLights.length; k++) pooledLights[k].intensity = 0;
      lastLampActive = false;
    }

    if (activeRoute.length >= 2) {
      chevronMat.color.set(beaconColor);
      let placed = 0;
      for (let i = 0; i < activeRoute.length - 1 && placed < chevronMax; i++) {
        const ax = lngToX(activeRoute[i].lng);
        const az = latToZ(activeRoute[i].lat);
        const bx = lngToX(activeRoute[i + 1].lng);
        const bz = latToZ(activeRoute[i + 1].lat);
        const segLen = Math.hypot(bx - ax, bz - az);
        if (segLen < 1) continue;
        const steps = Math.max(1, Math.floor(segLen / 9));
        const yaw = Math.atan2(bx - ax, bz - az);
        for (let s = 0; s < steps && placed < chevronMax; s++) {
          const t = (s + ((timeSec * 0.9) % 1)) / steps;
          if (t > 1) continue;
          const cx = ax + (bx - ax) * t;
          const cz = az + (bz - az) * t;
          const gy = groundHeightAtXZ(cx, cz);
          dummy.position.set(cx, gy + 0.34, cz);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          routeChevrons.setMatrixAt(placed++, dummy.matrix);
        }
      }
      routeChevrons.count = placed;
      routeChevrons.instanceMatrix.needsUpdate = true;
      routeChevrons.visible = placed > 0;
    } else if (routeChevrons.visible) {
      routeChevrons.count = 0;
      routeChevrons.visible = false;
    }

    if (beaconTarget) {
      const bx = lngToX(beaconTarget.lng);
      const bz = latToZ(beaconTarget.lat);
      const bgy = groundHeightAtXZ(bx, bz);
      beaconMat.color.set(beaconColor);
      const pulse = 1 + Math.sin(timeSec * 4.5) * 0.14;
      beaconBeam.position.set(bx, bgy + 21, bz);
      beaconBeam.scale.set(pulse, 1, pulse);
      beaconBeam.visible = true;
      beaconRing.position.set(bx, bgy + 0.25, bz);
      beaconRing.scale.setScalar(1.35 * pulse);
      beaconRing.visible = true;
    } else if (beaconBeam.visible) {
      beaconBeam.visible = false;
      beaconRing.visible = false;
    }

    if (nearbyRingXZ) {
      const rgy = groundHeightAtXZ(nearbyRingXZ.x, nearbyRingXZ.z);
      const pulse = 1 + Math.sin(timeSec * 6) * 0.1;
      nearbyRing.position.set(nearbyRingXZ.x, rgy + 0.22, nearbyRingXZ.z);
      nearbyRing.scale.setScalar(pulse);
      nearbyRing.visible = true;
    } else if (nearbyRing.visible) {
      nearbyRing.visible = false;
    }
  };

  // ---------------------------------------------------------------------------
  // 8. 3D LANDMARK & STOREFRONT PLAQUES (1:1 REAL CALDAS PLACES)
  // ---------------------------------------------------------------------------
  const livePlacesGroup = new THREE.Group();
  worldGroup.add(livePlacesGroup);
  const livePlaceDisposables: Array<{ dispose: () => void }> = [];

  const clearLivePlaces = () => {
    while (livePlacesGroup.children.length > 0) {
      livePlacesGroup.remove(livePlacesGroup.children[0]);
    }
    for (const d of livePlaceDisposables) d.dispose();
    livePlaceDisposables.length = 0;
  };

  const makePlacePlaqueTexture = (name: string, category: string): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, 0, 512, 10);
    ctx.fillRect(0, 118, 512, 10);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 16, 496, 96);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const trimmed = name.length > 24 ? `${name.slice(0, 23)}…` : name;
    ctx.fillText(trimmed, 256, 54);

    ctx.fillStyle = '#fbbf24';
    ctx.font = '600 20px sans-serif';
    ctx.fillText((category || 'LUGAR DE CALDAS').toUpperCase().slice(0, 26), 256, 92);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(4, maxAnisotropy);
    return tex;
  };

  const setLivePlaces = (places: CaldasPlace[]) => {
    clearLivePlaces();
    if (!places.length) return;
    const postGeo = new THREE.CylinderGeometry(0.08, 0.11, 4.6, 8);
    const boardGeo = new THREE.BoxGeometry(4.2, 1.05, 0.18);
    livePlaceDisposables.push(postGeo, boardGeo);

    const limited = places.slice(0, 16);
    for (let i = 0; i < limited.length; i++) {
      const p = limited[i];
      const px = lngToX(p.lng);
      const pz = latToZ(p.lat);
      if (Math.hypot(px, pz) < 20 || Math.abs(px) > 540 || Math.abs(pz) > 540) continue;

      const gy = groundHeightAtXZ(px, pz);
      const tex = makePlacePlaqueTexture(p.name, p.category);
      const faceMat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.42,
        metalness: 0.15,
        emissive: 0x1e293b,
        emissiveIntensity: 0.25,
      });
      livePlaceDisposables.push(tex, faceMat);

      const plaqueGroup = new THREE.Group();
      plaqueGroup.position.set(px, gy, pz);
      plaqueGroup.rotation.y = Math.atan2(-px, -pz);

      const post = new THREE.Mesh(postGeo, ironMat);
      post.position.y = 2.3;
      const board = new THREE.Mesh(boardGeo, [ironMat, ironMat, ironMat, ironMat, faceMat, faceMat]);
      board.position.y = 4.6;
      plaqueGroup.add(post, board);
      plaqueGroup.updateMatrixWorld(true);
      plaqueGroup.traverse((o) => {
        o.matrixAutoUpdate = false;
      });
      livePlacesGroup.add(plaqueGroup);
    }
  };

  // Unused import guard for PARQUE_PRINCIPAL_POLY (already rendered via REAL_GREEN_AREAS plaza layer)
  void PARQUE_PRINCIPAL_POLY;

  const updateWorldStreaming = (
    cameraPos: THREE.Vector3,
    budgets: EffectiveRenderBudgets,
    shadowsEnabled: boolean
  ): { visibleChunks: number; totalChunks: number } => {
    const camX = cameraPos.x;
    const camZ = cameraPos.z;
    let visibleChunks = 0;

    for (let i = 0; i < buildingChunks.length; i++) {
      const ch = buildingChunks[i];
      const dx = ch.centerX - camX;
      const dz = ch.centerZ - camZ;
      const dist = Math.hypot(dx, dz) - ch.radius;

      if (dist > budgets.viewDistanceM) {
        if (ch.group.visible) ch.group.visible = false;
        continue;
      }
      if (!ch.group.visible) ch.group.visible = true;
      visibleChunks++;

      const useLod0 = dist <= budgets.buildingLod0DistM;
      if (ch.lod0Group.visible !== useLod0) {
        ch.lod0Group.visible = useLod0;
        ch.lod1Mesh.visible = !useLod0;
      }

      const castSh = useLod0 && shadowsEnabled && dist <= budgets.shadowCastChunkDistM;
      for (let s = 0; s < ch.shadowMeshes.length; s++) {
        if (ch.shadowMeshes[s].castShadow !== castSh) {
          ch.shadowMeshes[s].castShadow = castSh;
        }
      }
    }

    for (let i = 0; i < treeCells.length; i++) {
      const tc = treeCells[i];
      const dx = tc.centerX - camX;
      const dz = tc.centerZ - camZ;
      const dist = Math.hypot(dx, dz) - tc.radius;

      if (dist > budgets.treeCullDistM) {
        if (tc.group.visible) tc.group.visible = false;
        continue;
      }
      if (!tc.group.visible) tc.group.visible = true;

      const useHi = dist <= budgets.treeLod1DistM;
      if (tc.crownsHiInst.visible !== useHi) {
        tc.crownsHiInst.visible = useHi;
        tc.crownsLoInst.visible = !useHi;
      }

      const castSh = useHi && shadowsEnabled && dist <= budgets.shadowCastChunkDistM;
      if (tc.trunksInst.castShadow !== castSh) {
        tc.trunksInst.castShadow = castSh;
        tc.crownsHiInst.castShadow = castSh;
      }
    }

    for (let i = 0; i < lampCells.length; i++) {
      const lc = lampCells[i];
      const dx = lc.centerX - camX;
      const dz = lc.centerZ - camZ;
      const dist = Math.hypot(dx, dz) - lc.radius;
      const vis = dist <= budgets.lampCullDistM;
      if (lc.group.visible !== vis) lc.group.visible = vis;
    }

    return { visibleChunks, totalChunks: buildingChunks.length };
  };

  const setTextureAnisotropy = (anisotropy: number) => {
    textures.setAnisotropy(anisotropy);
  };

  const setPrewarmVisibility = (active: boolean) => {
    routeChevrons.count = active ? 1 : 0;
    routeChevrons.visible = active;
    beaconBeam.visible = active;
    beaconRing.visible = active;
    nearbyRing.visible = active;

    if (buildingChunks.length > 0) {
      const ch = buildingChunks[0];
      if (active) {
        ch.group.visible = true;
        ch.lod0Group.visible = true;
        ch.lod1Mesh.visible = true;
      } else {
        ch.lod1Mesh.visible = false;
      }
    }
    if (treeCells.length > 0) {
      const tc = treeCells[0];
      if (active) {
        tc.group.visible = true;
        tc.crownsHiInst.visible = true;
        tc.crownsLoInst.visible = true;
      } else {
        tc.crownsLoInst.visible = false;
      }
    }
  };

  const dispose = () => {
    clearLivePlaces();
    scene.remove(worldGroup);
    textures.dispose();
    for (const d of disposables) d.dispose();
  };

  return {
    updateDynamicMarkers,
    updateWorldStreaming,
    setTextureAnisotropy,
    setLivePlaces,
    setPrewarmVisibility,
    dispose,
  };
}
