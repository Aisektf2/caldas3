import {
  REAL_BUILDING_POLYS,
  REAL_CALDAS_BOUNDS_XZ,
  REAL_CALDAS_POIS,
  REAL_GREEN_AREAS,
  REAL_ROAD_WAYS,
  REAL_WATERWAYS,
} from './caldasRealMapData';
import type {
  BuildingFootprint,
  BuildingStyle,
  CaldasPlace,
  DrivingSurface,
  LatLng,
  RoadNode,
  RoadSegment,
  StaticCollider,
  UrbanBounds,
} from './types';

export const CALDAS_CENTER: LatLng = { lat: 6.09185, lng: -75.63567 };

const METERS_PER_DEG_LAT = 110574;
const METERS_PER_DEG_LNG = 111320 * Math.cos((CALDAS_CENTER.lat * Math.PI) / 180);

export function lngToX(lng: number): number {
  return (lng - CALDAS_CENTER.lng) * METERS_PER_DEG_LNG;
}

export function latToZ(lat: number): number {
  return -(lat - CALDAS_CENTER.lat) * METERS_PER_DEG_LAT;
}

export function xToLng(x: number): number {
  return CALDAS_CENTER.lng + x / METERS_PER_DEG_LNG;
}

export function zToLat(z: number): number {
  return CALDAS_CENTER.lat - z / METERS_PER_DEG_LAT;
}

export function latLngToMetersXZ(lat: number, lng: number): { x: number; z: number } {
  return {
    x: (lng - CALDAS_CENTER.lng) * METERS_PER_DEG_LNG,
    z: -(lat - CALDAS_CENTER.lat) * METERS_PER_DEG_LAT,
  };
}

export function metersXZToLatLng(x: number, z: number): LatLng {
  return {
    lat: CALDAS_CENTER.lat - z / METERS_PER_DEG_LAT,
    lng: CALDAS_CENTER.lng + x / METERS_PER_DEG_LNG,
  };
}

export const CALDAS_URBAN_BOUNDS: UrbanBounds = {
  north: zToLat(REAL_CALDAS_BOUNDS_XZ.minZ + 12),
  south: zToLat(REAL_CALDAS_BOUNDS_XZ.maxZ - 12),
  west: xToLng(REAL_CALDAS_BOUNDS_XZ.minX + 12),
  east: xToLng(REAL_CALDAS_BOUNDS_XZ.maxX - 12),
};

/** Exact real Parque Principal Santander Kiosco coordinates from 10cm orthophoto */
export const CALDAS_KIOSCO_XZ = { x: -1.0, z: 2.0 } as const;

/** Real Southwest Parque El Carrusel / Roundabout zone */
export const CALDAS_GLORIETA = {
  x: -120,
  z: 229,
  roadRadius: 22,
  islandRadius: 11.5,
} as const;

export function clampToBounds(pos: LatLng, bounds: UrbanBounds = CALDAS_URBAN_BOUNDS): LatLng {
  return {
    lat: Math.min(bounds.north, Math.max(bounds.south, pos.lat)),
    lng: Math.min(bounds.east, Math.max(bounds.west, pos.lng)),
  };
}

export function haversineMeters(a: LatLng, b: LatLng): number {
  const dx = (b.lng - a.lng) * METERS_PER_DEG_LNG;
  const dz = -(b.lat - a.lat) * METERS_PER_DEG_LAT;
  return Math.hypot(dx, dz);
}

/**
 * Smooth rolling topography of Caldas in the Southern Aburrá Valley:
 * - Central Parque Principal plateau stays flat (~1753 m a.s.l.)
 * - Gentle valley dip toward Río Medellín on the east
 * - Rising Andean slopes toward Cristo Rey (-X) and La Valeria (+Z)
 */
export function groundHeightAtXZ(x: number, z: number): number {
  const distCenter = Math.hypot(x, z);
  const flatBlend = Math.min(1, Math.max(0, (distCenter - 115) / 180));

  const westHill = Math.max(0, (-x - 210) * 0.026);
  const southHill = Math.max(0, (z - 260) * 0.018);
  const northDip = Math.min(0, (z + 280) * 0.006);
  const eastHill = Math.max(0, (x - 420) * 0.016);
  const undulation =
    (Math.sin(x * 0.0065) * Math.cos(z * 0.0075) * 2.2 +
      Math.sin((x + z) * 0.0038) * 1.4) *
    flatBlend;

  return (westHill + southHill + northDip + eastHill + undulation) * flatBlend;
}

export function elevationMetersAtXZ(x: number, z: number): number {
  return 1753 + groundHeightAtXZ(x, z);
}

export function getTerrainSlopeXZ(
  x: number,
  z: number,
  heading: number
): { pitch: number; roll: number } {
  const eps = 1.8;
  const fx = Math.cos(heading);
  const fz = Math.sin(heading);
  const rx = -fz;
  const rz = fx;

  const hFront = groundHeightAtXZ(x + fx * eps, z + fz * eps);
  const hBack = groundHeightAtXZ(x - fx * eps, z - fz * eps);
  const hRight = groundHeightAtXZ(x + rx * eps, z + rz * eps);
  const hLeft = groundHeightAtXZ(x - rx * eps, z - rz * eps);

  return {
    pitch: Math.atan2(hFront - hBack, eps * 2),
    roll: Math.atan2(hLeft - hRight, eps * 2),
  };
}

/**
 * Clean, concise Caldas neighborhood names mapped 1:1 to real local coordinates.
 */
export function getSectorName(lat: number, lng: number): string {
  const x = (lng - CALDAS_CENTER.lng) * METERS_PER_DEG_LNG;
  const z = -(lat - CALDAS_CENTER.lat) * METERS_PER_DEG_LAT;
  if (x > -55 && x < 60 && z > -55 && z < 55) return 'Parque Principal';
  if (Math.hypot(x - 355, z - 295) < 115) return 'Unidad Deportiva';
  if (Math.hypot(x + 120, z - 229) < 65) return 'Parque El Carrusel';
  if (x < -310 && z < -280) return 'La Inmaculada';
  if (x < -270 && z < -60) return 'La Locería';
  if (x < -340) return 'Cristo Rey';
  if (x > 260 && z < -80) return 'Andalucía';
  if (x > 330) return 'Variante Sur';
  if (z < -340) return 'La Inmaculada';
  if (z > 420) return 'Felipe Echavarría';
  if (x > 95 && z > 60 && z < 230) return 'La Playita';
  if (x < -140 && z > 110) return 'El Triángulo';
  if (x > 90 && z < -30) return 'Brisas del Río';
  return 'Centro Urbano';
}

/**
 * Real Río Medellín centerline extracted directly from OSM waterway data.
 */
const MAIN_RIVER_PTS: Array<[number, number]> = (() => {
  let longest: number[] = [];
  for (const [, name, flat] of REAL_WATERWAYS) {
    if (name.toLowerCase().includes('medellín') && flat.length > longest.length) {
      longest = flat;
    }
  }
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < longest.length; i += 2) {
    pts.push([longest[i], longest[i + 1]]);
  }
  return pts;
})();

export function riverCenterXAtZ(z: number): number {
  if (MAIN_RIVER_PTS.length >= 2) {
    let bestX = 240;
    let bestDz = Infinity;
    for (let i = 0; i < MAIN_RIVER_PTS.length; i++) {
      const dz = Math.abs(MAIN_RIVER_PTS[i][1] - z);
      if (dz < bestDz) {
        bestDz = dz;
        bestX = MAIN_RIVER_PTS[i][0];
      }
    }
    return bestX;
  }
  return 240 + Math.sin(z * 0.0075) * 24;
}

// =============================================================================
// 1:1 REAL CALDAS ROAD GRAPH (Built directly from 353 real Caldas road ways)
// =============================================================================
interface InternalNode {
  id: string;
  x: number;
  z: number;
  lat: number;
  lng: number;
  neighbors: string[];
  drivableNeighbors: string[];
  roadName: string;
  isMain: boolean;
}

const allNodeLookup = new Map<string, InternalNode>();
const edgeDedup = new Set<string>();
export const CALDAS_ROAD_SEGMENTS: RoadSegment[] = [];

function quantizeKey(x: number, z: number): string {
  const qx = Math.round(x * 2);
  const qz = Math.round(z * 2);
  return `n_${qx}_${qz}`;
}

function getOrCreateNode(x: number, z: number, roadName: string, isMain: boolean): InternalNode {
  const id = quantizeKey(x, z);
  let node = allNodeLookup.get(id);
  if (!node) {
    const ll = metersXZToLatLng(x, z);
    node = {
      id,
      x,
      z,
      lat: ll.lat,
      lng: ll.lng,
      neighbors: [],
      drivableNeighbors: [],
      roadName: roadName || 'Vía Urbana',
      isMain,
    };
    allNodeLookup.set(id, node);
  } else {
    if (isMain) node.isMain = true;
    if (roadName && (node.roadName === 'Vía Urbana' || isMain)) {
      node.roadName = roadName;
    }
  }
  return node;
}

for (let wIdx = 0; wIdx < REAL_ROAD_WAYS.length; wIdx++) {
  const [roadClass, widthM, , rawName, flat] = REAL_ROAD_WAYS[wIdx];
  const isMain = roadClass <= 2;
  const isDrivable = roadClass <= 4;
  const roadName =
    rawName ||
    (roadClass === 0
      ? 'Autopista Conexión Pacífico 1'
      : roadClass === 5
        ? 'Sendero Peatonal'
        : 'Vía Urbana');

  for (let i = 0; i + 3 < flat.length; i += 2) {
    const ax = flat[i];
    const az = flat[i + 1];
    const bx = flat[i + 2];
    const bz = flat[i + 3];
    if (Math.hypot(bx - ax, bz - az) < 0.4) continue;

    const aNode = getOrCreateNode(ax, az, roadName, isMain);
    const bNode = getOrCreateNode(bx, bz, roadName, isMain);
    if (aNode.id === bNode.id) continue;

    const pairKey = aNode.id < bNode.id ? `${aNode.id}__${bNode.id}` : `${bNode.id}__${aNode.id}`;
    if (edgeDedup.has(pairKey)) continue;
    edgeDedup.add(pairKey);

    if (!aNode.neighbors.includes(bNode.id)) aNode.neighbors.push(bNode.id);
    if (!bNode.neighbors.includes(aNode.id)) bNode.neighbors.push(aNode.id);
    if (isDrivable) {
      if (!aNode.drivableNeighbors.includes(bNode.id)) aNode.drivableNeighbors.push(bNode.id);
      if (!bNode.drivableNeighbors.includes(aNode.id)) bNode.drivableNeighbors.push(aNode.id);
    }

    CALDAS_ROAD_SEGMENTS.push({
      id: pairKey,
      aId: aNode.id,
      bId: bNode.id,
      ax: aNode.x,
      az: aNode.z,
      bx: bNode.x,
      bz: bNode.z,
      widthM,
      roadClass,
      isMain,
      roadName,
    });
  }
}

// Compute the largest connected component of drivable road nodes (anchored at Parque Principal)
// so traffic AI, pedestrians, and Dijkstra GPS routing NEVER get trapped on isolated stubs!
const mainComponentSet = (() => {
  // Find drivable node closest to Calle 129 Sur at Parque Principal (0, -35)
  let seedId: string | null = null;
  let bestD = Infinity;
  for (const n of allNodeLookup.values()) {
    if (n.drivableNeighbors.length === 0) continue;
    const d = Math.hypot(n.x - 0, n.z + 35);
    if (d < bestD) {
      bestD = d;
      seedId = n.id;
    }
  }
  const visited = new Set<string>();
  if (!seedId) return visited;
  const queue: string[] = [seedId];
  visited.add(seedId);
  for (let qi = 0; qi < queue.length; qi++) {
    const curr = allNodeLookup.get(queue[qi]);
    if (!curr) continue;
    for (const nb of curr.drivableNeighbors) {
      if (!visited.has(nb)) {
        visited.add(nb);
        queue.push(nb);
      }
    }
  }
  return visited;
})();

const nodeLookup = new Map<string, RoadNode>();
export const CALDAS_ROAD_NODES: RoadNode[] = [];

for (const id of mainComponentSet) {
  const n = allNodeLookup.get(id)!;
  const cleanNeighbors = n.drivableNeighbors.filter((nb) => mainComponentSet.has(nb));
  if (cleanNeighbors.length === 0) continue;
  const rn: RoadNode = {
    id: n.id,
    lat: n.lat,
    lng: n.lng,
    neighbors: cleanNeighbors,
    roadName: n.roadName,
    isMain: n.isMain,
  };
  nodeLookup.set(rn.id, rn);
  CALDAS_ROAD_NODES.push(rn);
}

export function getRoadNodeById(id: string): RoadNode | undefined {
  return nodeLookup.get(id);
}

export function findNearestRoadNodeXZ(x: number, z: number, minDegree = 1): RoadNode {
  let best = CALDAS_ROAD_NODES[0];
  let bestDistSq = Infinity;
  for (let i = 0; i < CALDAS_ROAD_NODES.length; i++) {
    const node = CALDAS_ROAD_NODES[i];
    if (node.neighbors.length < minDegree) continue;
    const nx = lngToX(node.lng);
    const nz = latToZ(node.lat);
    const dSq = (nx - x) * (nx - x) + (nz - z) * (nz - z);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = node;
    }
  }
  return best;
}

export function findNearestRoadNode(pos: LatLng): RoadNode {
  return findNearestRoadNodeXZ(lngToX(pos.lng), latToZ(pos.lat), 1);
}

export function pointToSegmentDistSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 0.0001) return wx * wx + wz * wz;
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq));
  const dx = px - (ax + t * vx);
  const dz = pz - (az + t * vz);
  return dx * dx + dz * dz;
}

// Fast spatial hash for road segments (used by getRoadNameAtXZ & isNearAnyRoadXZ)
const ROAD_CELL_SIZE = 48;
const roadSegGrid = new Map<number, RoadSegment[]>();

function cellHashKey(cx: number, cz: number): number {
  return ((cx + 2048) << 12) | ((cz + 2048) & 0xfff);
}

for (let i = 0; i < CALDAS_ROAD_SEGMENTS.length; i++) {
  const seg = CALDAS_ROAD_SEGMENTS[i];
  const pad = seg.widthM * 0.5 + 12;
  const minCx = Math.floor((Math.min(seg.ax, seg.bx) - pad) / ROAD_CELL_SIZE);
  const maxCx = Math.floor((Math.max(seg.ax, seg.bx) + pad) / ROAD_CELL_SIZE);
  const minCz = Math.floor((Math.min(seg.az, seg.bz) - pad) / ROAD_CELL_SIZE);
  const maxCz = Math.floor((Math.max(seg.az, seg.bz) + pad) / ROAD_CELL_SIZE);
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const k = cellHashKey(cx, cz);
      let b = roadSegGrid.get(k);
      if (!b) {
        b = [];
        roadSegGrid.set(k, b);
      }
      b.push(seg);
    }
  }
}

/**
 * Returns the real nearest Caldas street name at world (x, z) for live HUD street readout.
 */
export function getRoadNameAtXZ(x: number, z: number): string {
  const cx = Math.floor(x / ROAD_CELL_SIZE);
  const cz = Math.floor(z / ROAD_CELL_SIZE);
  let bestNamedDistSq = 46 * 46;
  let bestNamed = '';
  let bestAnyDistSq = 38 * 38;
  let bestAny = '';

  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const bucket = roadSegGrid.get(cellHashKey(cx + dx, cz + dz));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const seg = bucket[i];
        const d2 = pointToSegmentDistSq(x, z, seg.ax, seg.az, seg.bx, seg.bz);
        const isGeneric = seg.roadName === 'Vía Urbana' || seg.roadName === 'Sendero Peatonal';
        if (!isGeneric && d2 < bestNamedDistSq) {
          bestNamedDistSq = d2;
          bestNamed = seg.roadName;
        }
        if (d2 < bestAnyDistSq) {
          bestAnyDistSq = d2;
          bestAny = seg.roadName;
        }
      }
    }
  }
  return bestNamed || bestAny;
}

export function isNearAnyRoadXZ(x: number, z: number, marginM = 5.5): boolean {
  const cx = Math.floor(x / ROAD_CELL_SIZE);
  const cz = Math.floor(z / ROAD_CELL_SIZE);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const bucket = roadSegGrid.get(cellHashKey(cx + dx, cz + dz));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const seg = bucket[i];
        const threshold = seg.widthM * 0.5 + marginM;
        if (pointToSegmentDistSq(x, z, seg.ax, seg.az, seg.bx, seg.bz) < threshold * threshold) {
          return true;
        }
      }
    }
  }
  return false;
}

const roadSegmentLookup = new Map<string, RoadSegment>();
for (let i = 0; i < CALDAS_ROAD_SEGMENTS.length; i++) {
  roadSegmentLookup.set(CALDAS_ROAD_SEGMENTS[i].id, CALDAS_ROAD_SEGMENTS[i]);
}

export function getRoadSegmentBetween(aId: string, bId: string): RoadSegment | undefined {
  const key = aId < bId ? `${aId}__${bId}` : `${bId}__${aId}`;
  return roadSegmentLookup.get(key);
}

/**
 * Computes the right-hand lane centerline offset (in meters to the right of travel heading)
 * for a given road segment so vehicles spawn and drive cleanly in their right lane.
 */
export function getRightLaneOffsetForSegment(seg?: RoadSegment): number {
  if (seg && seg.roadClass === 5) return 0;
  const w = seg?.widthM ?? 7.6;
  return Math.min(2.35, Math.max(1.35, w * 0.24));
}

/**
 * Selects an appropriate vehicle kind for the street hierarchy:
 * - 0/1 (trunk/primary/secondary): full mix including buses/chivas, taxis, SUVs, sedans, police, motos
 * - 2/3 (tertiary/residential): urban mix of sedans, taxis, motos, SUVs, occasional chiva
 * - 4 (service/narrow): agile motos, sedans, and taxis only (no oversized chivas)
 */
export function pickVehicleKindForRoadClass(
  roadClass: number,
  randVal: number
): 'taxi' | 'sedan' | 'suv' | 'police' | 'chiva' | 'moto' {
  const r = Math.min(0.9999, Math.max(0, randVal));
  if (roadClass <= 1) {
    if (r < 0.24) return 'taxi';
    if (r < 0.50) return 'sedan';
    if (r < 0.67) return 'suv';
    if (r < 0.81) return 'chiva';
    if (r < 0.92) return 'moto';
    return 'police';
  }
  if (roadClass <= 3) {
    if (r < 0.25) return 'sedan';
    if (r < 0.48) return 'taxi';
    if (r < 0.70) return 'moto';
    if (r < 0.86) return 'suv';
    if (r < 0.93) return 'chiva';
    return 'police';
  }
  // Narrow service streets
  if (r < 0.45) return 'moto';
  if (r < 0.78) return 'sedan';
  return 'taxi';
}

/**
 * Returns true if (x, z) lies inside the open cobblestone Parque Principal Santander plaza
 * (safely inside the perimeter asphalt streets).
 */
export function isInsideParquePlazaXZ(x: number, z: number): boolean {
  return x >= -21.5 && x <= 21.5 && z >= -22.5 && z <= 22.5;
}

/**
 * Returns true if (x, z) is on drivable street asphalt (excluding pedestrian-only paths).
 */
export function isOnAsphaltRoadXZ(x: number, z: number, marginM = 0.25): boolean {
  const cx = Math.floor(x / ROAD_CELL_SIZE);
  const cz = Math.floor(z / ROAD_CELL_SIZE);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const bucket = roadSegGrid.get(cellHashKey(cx + dx, cz + dz));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const seg = bucket[i];
        if (seg.roadClass === 5) continue;
        const threshold = seg.widthM * 0.5 + marginM;
        if (pointToSegmentDistSq(x, z, seg.ax, seg.az, seg.bx, seg.bz) < threshold * threshold) {
          return true;
        }
      }
    }
  }
  return false;
}

interface GreenAreaPoly {
  kind: number; // 0=plaza, 1=park, 2=pitch
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  pts: Array<[number, number]>;
}

const GREEN_AREA_POLYS: GreenAreaPoly[] = (() => {
  const out: GreenAreaPoly[] = [];
  for (let i = 0; i < REAL_GREEN_AREAS.length; i++) {
    const [kind, , flat] = REAL_GREEN_AREAS[i];
    if (flat.length < 6) continue;
    const pts: Array<[number, number]> = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let j = 0; j < flat.length; j += 2) {
      const px = flat[j];
      const pz = flat[j + 1];
      pts.push([px, pz]);
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
    }
    out.push({ kind, minX, maxX, minZ, maxZ, pts });
  }
  return out;
})();

function pointInPolyXZ(x: number, z: number, pts: ReadonlyArray<readonly [number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const zi = pts[i][1];
    const xj = pts[j][0];
    const zj = pts[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Classifies the physical ground/road surface under world coordinates (x, z):
 * - asphalt_smooth: trunk / primary / secondary highways & main avenues
 * - asphalt_urban: tertiary / residential paved city streets
 * - asphalt_rough: narrow service lanes / patched alleys
 * - cobblestone: sidewalks, pedestrian walkways, and stone plazas (e.g. Parque Principal)
 * - grass: parks, gardens, and sports fields
 * - offroad: unpaved earth, gravel, or hillside ground outside urban surfaces
 */
export function getSurfaceAtXZ(x: number, z: number): DrivingSurface {
  const cx = Math.floor(x / ROAD_CELL_SIZE);
  const cz = Math.floor(z / ROAD_CELL_SIZE);
  let bestRoadClass = 99;
  let onSidewalk = false;

  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const bucket = roadSegGrid.get(cellHashKey(cx + dx, cz + dz));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const seg = bucket[i];
        const d2 = pointToSegmentDistSq(x, z, seg.ax, seg.az, seg.bx, seg.bz);
        const halfW = seg.widthM * 0.5;
        if (seg.roadClass === 5) {
          const pedThresh = halfW + 0.65;
          if (d2 <= pedThresh * pedThresh) {
            onSidewalk = true;
          }
          continue;
        }
        const asphaltThresh = halfW + 0.15;
        if (d2 <= asphaltThresh * asphaltThresh) {
          if (seg.roadClass < bestRoadClass) {
            bestRoadClass = seg.roadClass;
          }
        } else {
          const swThresh = halfW + 2.85;
          if (d2 <= swThresh * swThresh) {
            onSidewalk = true;
          }
        }
      }
    }
  }

  if (bestRoadClass <= 1) return 'asphalt_smooth';
  if (bestRoadClass <= 3) return 'asphalt_urban';
  if (bestRoadClass <= 4) return 'asphalt_rough';

  let inPark = false;
  for (let i = 0; i < GREEN_AREA_POLYS.length; i++) {
    const area = GREEN_AREA_POLYS[i];
    if (x < area.minX || x > area.maxX || z < area.minZ || z > area.maxZ) continue;
    if (pointInPolyXZ(x, z, area.pts)) {
      if (area.kind === 0) return 'cobblestone';
      inPark = true;
    }
  }

  if (onSidewalk) return 'cobblestone';
  if (inPark) return 'grass';
  return 'offroad';
}

export interface NearestRoadSegmentHit {
  seg: RoadSegment;
  projX: number;
  projZ: number;
  dirX: number;
  dirZ: number;
  normX: number;
  normZ: number;
  dist: number;
  signedSide: 1 | -1;
}

/**
 * Finds the nearest drivable road segment to world (x, z) using the spatial road grid.
 */
export function findNearestDrivableSegmentXZ(x: number, z: number): NearestRoadSegmentHit | null {
  const cx = Math.floor(x / ROAD_CELL_SIZE);
  const cz = Math.floor(z / ROAD_CELL_SIZE);
  let bestSeg: RoadSegment | null = null;
  let bestDistSq = Infinity;
  let bestT = 0;

  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      const bucket = roadSegGrid.get(cellHashKey(cx + dx, cz + dz));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const seg = bucket[i];
        if (seg.roadClass === 5) continue;
        const vx = seg.bx - seg.ax;
        const vz = seg.bz - seg.az;
        const lenSq = vx * vx + vz * vz;
        if (lenSq < 0.2) continue;
        const t = Math.max(0, Math.min(1, ((x - seg.ax) * vx + (z - seg.az) * vz) / lenSq));
        const px = seg.ax + t * vx;
        const pz = seg.az + t * vz;
        const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestSeg = seg;
          bestT = t;
        }
      }
    }
  }

  if (!bestSeg) {
    for (let i = 0; i < CALDAS_ROAD_SEGMENTS.length; i++) {
      const seg = CALDAS_ROAD_SEGMENTS[i];
      if (seg.roadClass === 5) continue;
      const vx = seg.bx - seg.ax;
      const vz = seg.bz - seg.az;
      const lenSq = vx * vx + vz * vz;
      if (lenSq < 0.2) continue;
      const t = Math.max(0, Math.min(1, ((x - seg.ax) * vx + (z - seg.az) * vz) / lenSq));
      const px = seg.ax + t * vx;
      const pz = seg.az + t * vz;
      const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestSeg = seg;
        bestT = t;
      }
    }
  }

  if (!bestSeg) return null;
  const vx = bestSeg.bx - bestSeg.ax;
  const vz = bestSeg.bz - bestSeg.az;
  const len = Math.hypot(vx, vz) || 1;
  const dirX = vx / len;
  const dirZ = vz / len;
  const normX = -dirZ;
  const normZ = dirX;
  const projX = bestSeg.ax + bestT * vx;
  const projZ = bestSeg.az + bestT * vz;
  const signedDist = (x - projX) * normX + (z - projZ) * normZ;
  return {
    seg: bestSeg,
    projX,
    projZ,
    dirX,
    dirZ,
    normX,
    normZ,
    dist: Math.sqrt(bestDistSq),
    signedSide: signedDist >= 0 ? 1 : -1,
  };
}

/**
 * Projects any (x, z) point onto the cobblestone sidewalk of the nearest street,
 * testing the preferred side first and falling back to the opposite side if an intersecting
 * asphalt lane sits on that side.
 */
export function projectToSidewalkXZ(
  x: number,
  z: number,
  preferredSide: 1 | -1 = 1
): { x: number; z: number; heading: number; side: 1 | -1; seg: RoadSegment | null; onSidewalk: boolean } {
  const hit = findNearestDrivableSegmentXZ(x, z);
  if (!hit) {
    return { x, z, heading: 0, side: preferredSide, seg: null, onSidewalk: !isOnAsphaltRoadXZ(x, z, 0.1) };
  }
  const baseOffset = hit.seg.widthM * 0.5 + 1.38;
  const heading = Math.atan2(hit.dirZ, hit.dirX);
  const oppSide: 1 | -1 = preferredSide === 1 ? -1 : 1;
  const midX = (hit.seg.ax + hit.seg.bx) * 0.5;
  const midZ = (hit.seg.az + hit.seg.bz) * 0.5;

  const anchors: Array<[number, number]> = [
    [hit.projX, hit.projZ],
    [midX, midZ],
    [hit.projX + hit.dirX * 4.5, hit.projZ + hit.dirZ * 4.5],
    [hit.projX - hit.dirX * 4.5, hit.projZ - hit.dirZ * 4.5],
  ];
  const offsets = [baseOffset, baseOffset + 0.75];
  const sides: Array<1 | -1> = [preferredSide, oppSide];

  for (let a = 0; a < anchors.length; a++) {
    const [ax, az] = anchors[a];
    for (let o = 0; o < offsets.length; o++) {
      const off = offsets[o];
      for (let s = 0; s < sides.length; s++) {
        const side = sides[s];
        const cx = ax + hit.normX * off * side;
        const cz = az + hit.normZ * off * side;
        if (!isOnAsphaltRoadXZ(cx, cz, 0.25)) {
          return { x: cx, z: cz, heading, side, seg: hit.seg, onSidewalk: true };
        }
      }
    }
  }

  return {
    x: hit.projX + hit.normX * baseOffset * preferredSide,
    z: hit.projZ + hit.normZ * baseOffset * preferredSide,
    heading,
    side: preferredSide,
    seg: hit.seg,
    onSidewalk: false,
  };
}

/**
 * Fast A* shortest road path over the real 1:1 connected Caldas street graph.
 */
export function findShortestRoadPath(origin: LatLng, dest: LatLng): LatLng[] {
  const startNode = findNearestRoadNode(origin);
  const endNode = findNearestRoadNode(dest);
  if (!startNode || !endNode || startNode.id === endNode.id) {
    return [origin, dest];
  }

  const endX = lngToX(endNode.lng);
  const endZ = latToZ(endNode.lat);

  const gScore = new Map<string, number>();
  const fScore = new Map<string, number>();
  const prev = new Map<string, string>();
  const open = new Set<string>([startNode.id]);
  const closed = new Set<string>();

  gScore.set(startNode.id, 0);
  fScore.set(startNode.id, Math.hypot(lngToX(startNode.lng) - endX, latToZ(startNode.lat) - endZ));

  while (open.size > 0) {
    let currId: string | null = null;
    let bestF = Infinity;
    for (const id of open) {
      const f = fScore.get(id) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        currId = id;
      }
    }
    if (!currId || currId === endNode.id) break;
    open.delete(currId);
    closed.add(currId);

    const currNode = nodeLookup.get(currId);
    if (!currNode) continue;
    const currG = gScore.get(currId) ?? Infinity;
    const cx = lngToX(currNode.lng);
    const cz = latToZ(currNode.lat);

    for (let i = 0; i < currNode.neighbors.length; i++) {
      const nId = currNode.neighbors[i];
      if (closed.has(nId)) continue;
      const nNode = nodeLookup.get(nId);
      if (!nNode) continue;
      const nx = lngToX(nNode.lng);
      const nz = latToZ(nNode.lat);
      const stepDist = Math.hypot(nx - cx, nz - cz);
      const tentativeG = currG + stepDist;
      if (tentativeG < (gScore.get(nId) ?? Infinity)) {
        prev.set(nId, currId);
        gScore.set(nId, tentativeG);
        fScore.set(nId, tentativeG + Math.hypot(nx - endX, nz - endZ));
        open.add(nId);
      }
    }
  }

  const chain: LatLng[] = [];
  let step: string | undefined = endNode.id;
  while (step) {
    const n = nodeLookup.get(step);
    if (n) chain.push({ lat: n.lat, lng: n.lng });
    step = prev.get(step);
  }
  chain.reverse();

  return [origin, ...chain, dest];
}

/**
 * Computes a street-node route from origin to dest while penalizing edges/nodes already
 * claimed by other units so pursuing police spread across separate parallel roads.
 */
export function findPursuitRoadNodeChain(
  origin: LatLng,
  dest: LatLng,
  penalizedEdges?: ReadonlyMap<string, number>,
  penalizedNodes?: ReadonlyMap<string, number>,
  edgePenaltyM = 95,
  nodePenaltyM = 55
): RoadNode[] {
  const startNode = findNearestRoadNode(origin);
  const endNode = findNearestRoadNode(dest);
  if (!startNode || !endNode) return [];
  if (startNode.id === endNode.id) return [startNode];

  const endX = lngToX(endNode.lng);
  const endZ = latToZ(endNode.lat);

  const gScore = new Map<string, number>();
  const fScore = new Map<string, number>();
  const prev = new Map<string, string>();
  const open = new Set<string>([startNode.id]);
  const closed = new Set<string>();

  gScore.set(startNode.id, 0);
  fScore.set(startNode.id, Math.hypot(lngToX(startNode.lng) - endX, latToZ(startNode.lat) - endZ));

  while (open.size > 0) {
    let currId: string | null = null;
    let bestF = Infinity;
    for (const id of open) {
      const f = fScore.get(id) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        currId = id;
      }
    }
    if (!currId || currId === endNode.id) break;
    open.delete(currId);
    closed.add(currId);

    const currNode = nodeLookup.get(currId);
    if (!currNode) continue;
    const currG = gScore.get(currId) ?? Infinity;
    const cx = lngToX(currNode.lng);
    const cz = latToZ(currNode.lat);

    for (let i = 0; i < currNode.neighbors.length; i++) {
      const nId = currNode.neighbors[i];
      if (closed.has(nId)) continue;
      const nNode = nodeLookup.get(nId);
      if (!nNode) continue;
      const nx = lngToX(nNode.lng);
      const nz = latToZ(nNode.lat);
      const stepDist = Math.hypot(nx - cx, nz - cz);

      let extraPenalty = 0;
      if (nId !== endNode.id) {
        if (penalizedEdges) {
          const edgeKey = currId < nId ? `${currId}__${nId}` : `${nId}__${currId}`;
          extraPenalty += (penalizedEdges.get(edgeKey) ?? 0) * edgePenaltyM;
        }
        if (penalizedNodes) {
          extraPenalty += (penalizedNodes.get(nId) ?? 0) * nodePenaltyM;
        }
      }

      const tentativeG = currG + stepDist + extraPenalty;
      if (tentativeG < (gScore.get(nId) ?? Infinity)) {
        prev.set(nId, currId);
        gScore.set(nId, tentativeG);
        fScore.set(nId, tentativeG + Math.hypot(nx - endX, nz - endZ));
        open.add(nId);
      }
    }
  }

  const chain: RoadNode[] = [];
  let step: string | undefined = endNode.id;
  while (step) {
    const n = nodeLookup.get(step);
    if (n) chain.push(n);
    step = prev.get(step);
  }
  chain.reverse();
  return chain;
}

// =============================================================================
// 1:1 REAL CALDAS BUILDINGS (Exact polygons from REAL_BUILDING_POLYS)
// =============================================================================
const STYLE_CODES: BuildingStyle[] = [
  'brick',
  'colonial',
  'modern',
  'church',
  'industrial',
  'hospital',
];

const WALL_PALETTES: Record<BuildingStyle, string[]> = {
  colonial: ['#f4ede0', '#ede0ca', '#f6f1e7', '#e9d6b8', '#f0e4d2'],
  brick: ['#c36443', '#b35536', '#cc734f', '#9f4a30', '#bc5d3c'],
  modern: ['#d7dfe8', '#c7d2df', '#e3ddd4', '#cfd7df', '#dde3ea'],
  church: ['#f3ead9'],
  kiosk: ['#f8f4ec'],
  industrial: ['#cfd6df', '#cbd5e1', '#b8c4d0'],
  hospital: ['#eef3f8'],
};

const ROOF_PALETTES = ['#b44c31', '#9a3d27', '#c25738', '#7d3423', '#a8452c'];
const ACCENT_PALETTES = ['#1e3a5f', '#14532d', '#7c2d12', '#334155', '#854d0e', '#991b1b'];

function buildRealCaldasBuildings(): BuildingFootprint[] {
  const list: BuildingFootprint[] = [];

  for (let i = 0; i < REAL_BUILDING_POLYS.length; i++) {
    const [osmId, styleCode, floors, height, name, flat] = REAL_BUILDING_POLYS[i];
    const pts: Array<[number, number]> = [];
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    let sumX = 0,
      sumZ = 0;

    for (let j = 0; j < flat.length; j += 2) {
      const px = flat[j];
      const pz = flat[j + 1];
      pts.push([px, pz]);
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
      sumX += px;
      sumZ += pz;
    }
    if (pts.length < 3) continue;

    const cx = sumX / pts.length;
    const cz = sumZ / pts.length;
    const width = Math.max(2, maxX - minX);
    const depth = Math.max(2, maxZ - minZ);

    // Dominant wall orientation from longest polygon edge
    let bestEdgeLenSq = 0;
    let rotY = 0;
    for (let j = 0; j < pts.length; j++) {
      const a = pts[j];
      const b = pts[(j + 1) % pts.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const lenSq = dx * dx + dz * dz;
      if (lenSq > bestEdgeLenSq) {
        bestEdgeLenSq = lenSq;
        rotY = Math.atan2(dz, dx);
      }
    }

    const style = STYLE_CODES[styleCode] ?? 'brick';
    const palette = WALL_PALETTES[style];
    const hash = Math.abs(osmId) % 997;

    const id =
      name.toLowerCase().includes('catedral')
        ? 'bldg-catedral'
        : name.toLowerCase().includes('concejo municipal')
          ? 'bldg-alcaldia'
          : name.toLowerCase().includes('comfama')
            ? 'bldg-comfama'
            : `bldg-${osmId}`;

    list.push({
      id,
      x: cx,
      z: cz,
      width,
      depth,
      height,
      floors,
      rotationY: rotY,
      style,
      wallColor: palette[hash % palette.length],
      roofColor:
        style === 'industrial' || style === 'modern'
          ? '#64748b'
          : ROOF_PALETTES[hash % ROOF_PALETTES.length],
      accentColor: ACCENT_PALETTES[hash % ACCENT_PALETTES.length],
      name: name || undefined,
      polygon: pts,
    });
  }

  return list;
}

export const CALDAS_BUILDINGS: BuildingFootprint[] = buildRealCaldasBuildings();

/**
 * Real offline 1:1 Caldas POIs & landmarks built directly from REAL_CALDAS_POIS.
 */
export const CALDAS_OFFLINE_PLACES: CaldasPlace[] = REAL_CALDAS_POIS.map(
  ([name, x, z, category], idx) => {
    const ll = metersXZToLatLng(x, z);
    const street = getRoadNameAtXZ(x, z);
    return {
      id: `caldas-poi-${idx}`,
      name,
      lat: ll.lat,
      lng: ll.lng,
      address: street ? `${street} · ${getSectorName(ll.lat, ll.lng)}` : getSectorName(ll.lat, ll.lng),
      category,
    };
  }
);

/**
 * Exact Parque Principal Santander polygon vertices (from 10cm orthophoto).
 */
export const PARQUE_PRINCIPAL_POLY: ReadonlyArray<readonly [number, number]> = (() => {
  for (const [kind, name, flat] of REAL_GREEN_AREAS) {
    if (kind === 0 && name.toLowerCase().includes('parque principal')) {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
      return pts;
    }
  }
  return [
    [-25, -26],
    [25, -26],
    [26, 26],
    [-25, 26],
  ];
})();

// =============================================================================
// 1:1 EXACT POLYGON STATIC COLLIDERS (Zero invisible boxes, exact wall sliding)
// =============================================================================
function buildStaticColliders(): StaticCollider[] {
  const colliders: StaticCollider[] = [];

  for (let i = 0; i < CALDAS_BUILDINGS.length; i++) {
    const b = CALDAS_BUILDINGS[i];
    if (b.polygon && b.polygon.length >= 3) {
      let maxRSq = 1;
      for (let j = 0; j < b.polygon.length; j++) {
        const dx = b.polygon[j][0] - b.x;
        const dz = b.polygon[j][1] - b.z;
        const rSq = dx * dx + dz * dz;
        if (rSq > maxRSq) maxRSq = rSq;
      }
      colliders.push({
        kind: 'poly',
        id: b.id,
        x: b.x,
        z: b.z,
        radius: Math.sqrt(maxRSq) + 0.5,
        pts: b.polygon,
        height: b.height,
      });
    } else {
      colliders.push({
        kind: 'box',
        id: b.id,
        x: b.x,
        z: b.z,
        halfW: b.width * 0.5,
        halfD: b.depth * 0.5,
        height: b.height,
      });
    }
  }

  // Real Parque Principal Santander landmarks (Kiosco bandstand at exact (-1, 2), fountain, CALDAS monument)
  colliders.push(
    { kind: 'circle', id: 'prop-kiosco', x: CALDAS_KIOSCO_XZ.x, z: CALDAS_KIOSCO_XZ.z, radius: 5.2, height: 5.0 },
    { kind: 'circle', id: 'prop-fountain', x: 9.5, z: 12.5, radius: 2.7, height: 1.4 },
    { kind: 'box', id: 'prop-caldas-sign', x: 10.5, z: -21.5, halfW: 3.1, halfD: 0.9, height: 2.2 }
  );

  return colliders;
}

export const CALDAS_STATIC_COLLIDERS: StaticCollider[] = buildStaticColliders();

// Fast O(1) zero-allocation spatial hash grid (40m cells) for static colliders
const COLLIDER_CELL_SIZE = 40;
const EMPTY_COLLIDERS: StaticCollider[] = [];
const colliderGrid = new Map<number, StaticCollider[]>();
const colliderIndexGrid = new Map<number, number[]>();

for (let i = 0; i < CALDAS_STATIC_COLLIDERS.length; i++) {
  const col = CALDAS_STATIC_COLLIDERS[i];
  const rx = col.kind === 'box' ? col.halfW : col.radius;
  const rz = col.kind === 'box' ? col.halfD : col.radius;
  const minCx = Math.floor((col.x - rx) / COLLIDER_CELL_SIZE);
  const maxCx = Math.floor((col.x + rx) / COLLIDER_CELL_SIZE);
  const minCz = Math.floor((col.z - rz) / COLLIDER_CELL_SIZE);
  const maxCz = Math.floor((col.z + rz) / COLLIDER_CELL_SIZE);
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const key = cellHashKey(cx, cz);
      let bucket = colliderGrid.get(key);
      let idxBucket = colliderIndexGrid.get(key);
      if (!bucket) {
        bucket = [];
        idxBucket = [];
        colliderGrid.set(key, bucket);
        colliderIndexGrid.set(key, idxBucket);
      }
      bucket.push(col);
      idxBucket!.push(i);
    }
  }
}

const colliderStamps = new Uint32Array(CALDAS_STATIC_COLLIDERS.length);
let colliderQueryStamp = 0;
const sharedQueryResult: StaticCollider[] = [];

export function queryStaticCollidersNear(x: number, z: number, padRadius: number): StaticCollider[] {
  const minCx = Math.floor((x - padRadius) / COLLIDER_CELL_SIZE);
  const maxCx = Math.floor((x + padRadius) / COLLIDER_CELL_SIZE);
  const minCz = Math.floor((z - padRadius) / COLLIDER_CELL_SIZE);
  const maxCz = Math.floor((z + padRadius) / COLLIDER_CELL_SIZE);

  if (minCx === maxCx && minCz === maxCz) {
    return colliderGrid.get(cellHashKey(minCx, minCz)) ?? EMPTY_COLLIDERS;
  }

  colliderQueryStamp++;
  if (colliderQueryStamp === 0xffffffff) {
    colliderStamps.fill(0);
    colliderQueryStamp = 1;
  }

  sharedQueryResult.length = 0;
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const idxBucket = colliderIndexGrid.get(cellHashKey(cx, cz));
      if (!idxBucket) continue;
      for (let k = 0; k < idxBucket.length; k++) {
        const idx = idxBucket[k];
        if (colliderStamps[idx] !== colliderQueryStamp) {
          colliderStamps[idx] = colliderQueryStamp;
          sharedQueryResult.push(CALDAS_STATIC_COLLIDERS[idx]);
        }
      }
    }
  }
  return sharedQueryResult;
}
