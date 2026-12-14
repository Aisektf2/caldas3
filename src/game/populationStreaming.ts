import {
  CALDAS_ROAD_SEGMENTS,
  getRightLaneOffsetForSegment,
  getRoadNodeById,
  isOnAsphaltRoadXZ,
  latToZ,
  lngToX,
  metersXZToLatLng,
  pickVehicleKindForRoadClass,
  projectToSidewalkXZ,
} from './geo';
import { pushPointOutOfWorld } from './physics';
import type { Pedestrian, PlayerState, RoadSegment, Vehicle, VehicleKind } from './types';
import { VEHICLE_SPECS } from './worldInit';

export interface PopulationStreamConfig {
  targetNpcVehicles: number;
  targetPeds: number;
  vehicleDespawnDistM: number;
  vehicleSpawnMinM: number;
  vehicleSpawnMaxM: number;
  pedDespawnDistM: number;
  pedSpawnMinM: number;
  pedSpawnMaxM: number;
}

export interface PopulationStreamResult {
  recycledVehicles: number;
  recycledPeds: number;
}

const STREAM_SHIRT_COLORS = [
  '#0284c7',
  '#e11d48',
  '#d97706',
  '#059669',
  '#7c3aed',
  '#475569',
  '#f59e0b',
];
const STREAM_HAIR_COLORS = ['#111827', '#3f2e21', '#27272a', '#78350f'];
const STREAM_CITIZEN_QUOTES = [
  '¡Qué chimba de clima hoy en Caldas!',
  '¿Va pa’ La Inmaculada o pa’l Estadio?',
  'Cuidado bajando por la Carrera 50.',
  'Un tintico en el Parque Principal cae perfecto.',
  'Ojo pues que la patrulla está rondando.',
  'Por la Calle 129 Sur hay buen comercio.',
];
const STREAM_VENDOR_QUOTES = [
  '¡Empanaditas calientes y tinto!',
  '¡Arepas de chócolo recién hechas!',
  '¡Frutica fresca del sur del valle!',
];
const STREAM_POLICE_QUOTES = [
  'Circular con precaución por el centro.',
  'Patrullaje preventivo en Parque Santander.',
];

// Precomputed drivable road segments connected to the main road graph (fixes sparse outer-zone gaps!)
interface DrivableSegEntry {
  seg: RoadSegment;
  midX: number;
  midZ: number;
  dirX: number;
  dirZ: number;
  len: number;
}

const DRIVABLE_SEGMENTS: DrivableSegEntry[] = (() => {
  const list: DrivableSegEntry[] = [];
  for (let i = 0; i < CALDAS_ROAD_SEGMENTS.length; i++) {
    const seg = CALDAS_ROAD_SEGMENTS[i];
    if (seg.roadClass >= 5) continue;
    if (!getRoadNodeById(seg.aId) || !getRoadNodeById(seg.bId)) continue;
    const dx = seg.bx - seg.ax;
    const dz = seg.bz - seg.az;
    const len = Math.hypot(dx, dz);
    if (len < 1.2) continue;
    list.push({
      seg,
      midX: (seg.ax + seg.bx) * 0.5,
      midZ: (seg.az + seg.bz) * 0.5,
      dirX: dx / len,
      dirZ: dz / len,
      len,
    });
  }
  return list;
})();

function isClearOfActors(
  x: number,
  z: number,
  avoidXZ: Array<{ x: number; z: number }>,
  minClearanceM: number
): boolean {
  const clear2 = minClearanceM * minClearanceM;
  for (let a = 0; a < avoidXZ.length; a++) {
    const adx = x - avoidXZ[a].x;
    const adz = z - avoidXZ[a].z;
    if (adx * adx + adz * adz < clear2) {
      return false;
    }
  }
  return true;
}

interface SegmentSpawnCandidate {
  segEntry: DrivableSegEntry;
  baseX: number;
  baseZ: number;
  forwardDir: boolean;
}

/**
 * Picks a drivable road segment point inside [minR, maxR] around (px, pz),
 * scanning every drivable segment (not only sparse nodes) and widening gracefully if outer zones are sparse.
 */
function pickBubbleSegmentCandidate(
  px: number,
  pz: number,
  heading: number,
  speed: number,
  minR: number,
  maxR: number,
  avoidXZ: Array<{ x: number; z: number }>,
  minClearanceM: number,
  rng: () => number,
  preferSidewalks = false
): SegmentSpawnCandidate | null {
  const total = DRIVABLE_SEGMENTS.length;
  if (total === 0) return null;

  const fwdX = Math.cos(heading);
  const fwdZ = Math.sin(heading);
  const preferAhead = speed > 4.0;

  // Primary pass at requested annulus, fallback pass with slightly wider annulus for edge neighborhoods
  const passes: Array<[number, number]> = [
    [minR, maxR],
    [Math.max(24, minR * 0.55), maxR * 1.45],
  ];

  for (let passIdx = 0; passIdx < passes.length; passIdx++) {
    const rMin = passes[passIdx][0];
    const rMax = passes[passIdx][1];
    const rMin2 = rMin * rMin;
    const rMax2 = rMax * rMax;

    let best: SegmentSpawnCandidate | null = null;
    let bestScore = -Infinity;
    const start = Math.floor(rng() * total);

    for (let k = 0; k < total; k++) {
      const entry = DRIVABLE_SEGMENTS[(start + k) % total];
      const seg = entry.seg;
      // Quick bounding reject around segment midpoint
      const mdx = entry.midX - px;
      const mdz = entry.midZ - pz;
      const maxReach = rMax + entry.len * 0.55;
      if (mdx * mdx + mdz * mdz > maxReach * maxReach) continue;

      // Sample t along segment (0.25, 0.5, 0.75) so long avenues still yield spawn points inside the ring
      const tOffsets = entry.len > 36 ? [0.22, 0.5, 0.78] : [0.5];
      for (let ti = 0; ti < tOffsets.length; ti++) {
        const t = tOffsets[ti];
        const bx = seg.ax + (seg.bx - seg.ax) * t;
        const bz = seg.az + (seg.bz - seg.az) * t;
        const dx = bx - px;
        const dz = bz - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 < rMin2 || d2 > rMax2) continue;
        if (!isClearOfActors(bx, bz, avoidXZ, minClearanceM)) continue;

        const invD = 1 / Math.sqrt(d2);
        const forwardDot = (dx * fwdX + dz * fwdZ) * invD;
        const classBonus =
          preferSidewalks
            ? seg.roadClass === 0
              ? -0.25
              : seg.roadClass <= 3
              ? 0.25
              : 0.1
            : seg.roadClass <= 1
            ? 0.35
            : seg.roadClass <= 3
            ? 0.2
            : 0.0;
        const score = (preferAhead ? forwardDot * 1.1 : 0) + classBonus + rng() * 0.42;
        if (score > bestScore) {
          bestScore = score;
          best = {
            segEntry: entry,
            baseX: bx,
            baseZ: bz,
            forwardDir: rng() < 0.5,
          };
          if (bestScore > 1.45) return best;
        }
      }
    }

    if (best) return best;
  }

  return null;
}

function applyVehicleSpecToExisting(v: Vehicle, kind: VehicleKind, colorSeed: number): void {
  const spec = VEHICLE_SPECS[kind];
  v.kind = kind;
  v.name = spec.name;
  v.maxSpeed = spec.maxSpeed;
  v.accel = spec.accel;
  v.turnRate = spec.turnRate;
  v.lengthM = spec.lengthM;
  v.widthM = spec.widthM;
  v.mass = spec.mass;
  v.maxHp = spec.hp;
  v.hp = spec.hp;
  v.color = spec.colors[colorSeed % spec.colors.length];
  v.accentColor = spec.accentColor;
}

/**
 * Dynamically maintains an active population bubble of NPC vehicles and pedestrians
 * centered around the player's current location in Caldas.
 * - Spawns vehicles in the right-hand lane according to roadClass (trunk/primary/residential/service).
 * - Guarantees zero same-spot overlap for both NPC vehicles and pedestrians across all neighborhoods.
 */
export function syncWorldPopulationBubble(
  player: PlayerState,
  vehicles: Vehicle[],
  peds: Pedestrian[],
  config: PopulationStreamConfig,
  nextIdCounter: { vehicle: number; ped: number },
  rng: () => number = Math.random
): PopulationStreamResult {
  const px = lngToX(player.lng);
  const pz = latToZ(player.lat);
  const vehDespawn2 = config.vehicleDespawnDistM * config.vehicleDespawnDistM;
  const pedDespawn2 = config.pedDespawnDistM * config.pedDespawnDistM;

  let recycledVehicles = 0;
  let recycledPeds = 0;

  // Track occupied positions so newly streamed vehicles never overlap existing cars or the player
  const avoidVehXZ: Array<{ x: number; z: number }> = [{ x: px, z: pz }];
  const ambientIndices: Array<{ idx: number; dist2: number; wreckedOrFar: boolean }> = [];

  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    const vx = lngToX(v.lng);
    const vz = latToZ(v.lat);
    avoidVehXZ.push({ x: vx, z: vz });

    if (v.occupiedBy === 'player' || v.id.startsWith('veh-hero-')) continue;
    // Keep pursuing police units active while player is wanted within chase range
    if (v.kind === 'police' && player.wantedLevel > 0 && v.hp > 0) continue;

    const dx = vx - px;
    const dz = vz - pz;
    const dist2 = dx * dx + dz * dz;
    const isWreckedFar = v.hp <= 0 && dist2 > 65 * 65;
    const isTooFar = dist2 > vehDespawn2;
    if (v.occupiedBy === 'npc' || isWreckedFar || isTooFar) {
      ambientIndices.push({ idx: i, dist2, wreckedOrFar: isWreckedFar || isTooFar });
    }
  }

  // Prune excess ambient NPC vehicles if density setting was lowered
  if (ambientIndices.length > config.targetNpcVehicles) {
    ambientIndices.sort((a, b) => b.dist2 - a.dist2);
    const toRemove = ambientIndices.length - config.targetNpcVehicles;
    const removeSet = new Set<number>();
    for (let r = 0; r < toRemove; r++) {
      if (ambientIndices[r].dist2 > 85 * 85 || vehicles[ambientIndices[r].idx].hp <= 0) {
        removeSet.add(ambientIndices[r].idx);
      }
    }
    if (removeSet.size > 0) {
      let write = 0;
      for (let i = 0; i < vehicles.length; i++) {
        if (!removeSet.has(i)) {
          vehicles[write++] = vehicles[i];
        }
      }
      vehicles.length = write;
    }
  }

  // Helper to compute exact right-lane spawn position & direction on a chosen segment
  const buildRightLaneSpawn = (cand: SegmentSpawnCandidate, vehWidthM: number) => {
    const { seg, dirX, dirZ } = cand.segEntry;
    const travelSign = cand.forwardDir ? 1 : -1;
    const travelDirX = dirX * travelSign;
    const travelDirZ = dirZ * travelSign;
    // Right-hand perpendicular vector relative to travel heading
    const rightX = -travelDirZ;
    const rightZ = travelDirX;
    const laneOffset = getRightLaneOffsetForSegment(seg);
    const laneX = cand.baseX + rightX * laneOffset;
    const laneZ = cand.baseZ + rightZ * laneOffset;
    const safe = pushPointOutOfWorld(laneX, laneZ, vehWidthM * 0.55);
    const heading = Math.atan2(travelDirZ, travelDirX);
    const prevNodeId = cand.forwardDir ? seg.aId : seg.bId;
    const targetNodeId = cand.forwardDir ? seg.bId : seg.aId;
    return { safe, heading, prevNodeId, targetNodeId, seg };
  };

  // Recycle out-of-bubble or far wrecked ambient vehicles into right-hand lanes around the player
  let currentAmbientCount = 0;
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (v.occupiedBy === 'player' || v.id.startsWith('veh-hero-')) continue;
    if (v.kind === 'police' && player.wantedLevel > 0 && v.hp > 0) continue;
    currentAmbientCount++;

    const vx = lngToX(v.lng);
    const vz = latToZ(v.lat);
    const dx = vx - px;
    const dz = vz - pz;
    const dist2 = dx * dx + dz * dz;
    const needsRecycle = dist2 > vehDespawn2 || (v.hp <= 0 && dist2 > 65 * 65);
    if (!needsRecycle) continue;

    const cand = pickBubbleSegmentCandidate(
      px,
      pz,
      player.heading,
      player.speed,
      config.vehicleSpawnMinM,
      config.vehicleSpawnMaxM,
      avoidVehXZ,
      14,
      rng,
      false
    );
    if (!cand) continue;

    const nextKind = pickVehicleKindForRoadClass(cand.segEntry.seg.roadClass, rng());
    applyVehicleSpecToExisting(v, nextKind, nextIdCounter.vehicle++);
    const spawn = buildRightLaneSpawn(cand, v.widthM);
    if (!isClearOfActors(spawn.safe.x, spawn.safe.z, avoidVehXZ, 12.5)) continue;

    const ll = metersXZToLatLng(spawn.safe.x, spawn.safe.z);
    v.lat = ll.lat;
    v.lng = ll.lng;
    v.heading = spawn.heading;
    v.speed = v.maxSpeed * 0.34;
    v.lateralSpeed = 0;
    v.steerAngle = 0;
    v.pitchImpulse = 0;
    v.rollAngle = 0;
    v.suspOffset = 0;
    v.suspVel = 0;
    v.hp = v.maxHp;
    v.frontDamage = 0;
    v.rearDamage = 0;
    v.sideDamage = 0;
    v.occupiedBy = 'npc';
    v.sirenOn = false;
    v.hitFlash = 0;
    v.aiTargetNodeId = spawn.targetNodeId;
    v.aiPrevNodeId = spawn.prevNodeId;
    v.aiWaitTimer = 0;
    avoidVehXZ.push({ x: spawn.safe.x, z: spawn.safe.z });
    recycledVehicles++;
  }

  // Spawn additional NPC vehicles when target density exceeds current ambient pool
  let vehSpawnFailures = 0;
  while (currentAmbientCount < config.targetNpcVehicles && vehSpawnFailures < 10) {
    const cand = pickBubbleSegmentCandidate(
      px,
      pz,
      player.heading,
      player.speed,
      config.vehicleSpawnMinM,
      config.vehicleSpawnMaxM,
      avoidVehXZ,
      14,
      rng,
      false
    );
    if (!cand) break;

    const idx = nextIdCounter.vehicle++;
    const kind = pickVehicleKindForRoadClass(cand.segEntry.seg.roadClass, rng());
    const spec = VEHICLE_SPECS[kind];
    const spawn = buildRightLaneSpawn(cand, spec.widthM);
    if (!isClearOfActors(spawn.safe.x, spawn.safe.z, avoidVehXZ, 12.5)) {
      vehSpawnFailures++;
      continue;
    }

    const ll = metersXZToLatLng(spawn.safe.x, spawn.safe.z);
    vehicles.push({
      id: `veh-ai-stream-${idx}`,
      kind,
      name: spec.name,
      lat: ll.lat,
      lng: ll.lng,
      heading: spawn.heading,
      speed: spec.maxSpeed * 0.34,
      lateralSpeed: 0,
      steerAngle: 0,
      pitchImpulse: 0,
      rollAngle: 0,
      suspOffset: 0,
      suspVel: 0,
      braking: false,
      reversing: false,
      handbraking: false,
      gear: 1,
      rpmNorm: 0.18,
      maxSpeed: spec.maxSpeed,
      accel: spec.accel,
      turnRate: spec.turnRate,
      lengthM: spec.lengthM,
      widthM: spec.widthM,
      mass: spec.mass,
      hp: spec.hp,
      maxHp: spec.hp,
      frontDamage: 0,
      rearDamage: 0,
      sideDamage: 0,
      smokeTimer: 0,
      color: spec.colors[idx % spec.colors.length],
      accentColor: spec.accentColor,
      occupiedBy: 'npc',
      sirenOn: false,
      hitFlash: 0,
      aiTargetNodeId: spawn.targetNodeId,
      aiPrevNodeId: spawn.prevNodeId,
      aiWaitTimer: 0,
    });
    avoidVehXZ.push({ x: spawn.safe.x, z: spawn.safe.z });
    currentAmbientCount++;
    recycledVehicles++;
  }

  // --- PEDESTRIAN BUBBLE STREAMING ---
  if (peds.length > config.targetPeds) {
    const scored = peds.map((ped, idx) => {
      const dx = lngToX(ped.lng) - px;
      const dz = latToZ(ped.lat) - pz;
      return { idx, dist2: dx * dx + dz * dz };
    });
    scored.sort((a, b) => b.dist2 - a.dist2);
    const removeCount = peds.length - config.targetPeds;
    const dropSet = new Set<number>();
    for (let r = 0; r < removeCount; r++) {
      dropSet.add(scored[r].idx);
    }
    let write = 0;
    for (let i = 0; i < peds.length; i++) {
      if (!dropSet.has(i)) peds[write++] = peds[i];
    }
    peds.length = write;
  }

  // Prevent pedestrians from ever spawning on top of another pedestrian, the player, or any vehicle
  const avoidPedXZ: Array<{ x: number; z: number }> = [{ x: px, z: pz }];
  for (let i = 0; i < vehicles.length; i++) {
    avoidPedXZ.push({ x: lngToX(vehicles[i].lng), z: latToZ(vehicles[i].lat) });
  }
  for (let i = 0; i < peds.length; i++) {
    const ped = peds[i];
    const pdx = lngToX(ped.lng);
    const pdz = latToZ(ped.lat);
    const dx = pdx - px;
    const dz = pdz - pz;
    const dist2 = dx * dx + dz * dz;
    const needsRecycle = dist2 > pedDespawn2 || (ped.state === 'ko' && dist2 > 55 * 55);

    if (!needsRecycle) {
      avoidPedXZ.push({ x: pdx, z: pdz });
      continue;
    }

    let chosenSafe: { x: number; z: number } | null = null;
    let chosenSw: ReturnType<typeof projectToSidewalkXZ> | null = null;
    let chosenPrevId = '';
    let chosenTargetId = '';
    for (let attempt = 0; attempt < 6; attempt++) {
      const cand = pickBubbleSegmentCandidate(
        px,
        pz,
        player.heading,
        player.speed,
        config.pedSpawnMinM,
        config.pedSpawnMaxM,
        avoidPedXZ,
        5.0,
        rng,
        true
      );
      if (!cand) break;
      const seg = cand.segEntry.seg;
      const sw = projectToSidewalkXZ(cand.baseX, cand.baseZ, rng() < 0.5 ? 1 : -1);
      if (!sw.onSidewalk) continue;
      const safe = pushPointOutOfWorld(sw.x, sw.z, 0.48);
      if (isOnAsphaltRoadXZ(safe.x, safe.z, 0.1)) continue;
      if (!isClearOfActors(safe.x, safe.z, avoidPedXZ, 4.5)) continue;
      chosenSafe = safe;
      chosenSw = sw;
      chosenPrevId = cand.forwardDir ? seg.aId : seg.bId;
      chosenTargetId = cand.forwardDir ? seg.bId : seg.aId;
      break;
    }
    if (!chosenSafe || !chosenSw) continue;

    const ll = metersXZToLatLng(chosenSafe.x, chosenSafe.z);
    ped.lat = ll.lat;
    ped.lng = ll.lng;
    ped.heading = chosenSw.heading;
    ped.state = 'walk';
    ped.koTimer = 0;
    ped.hitFlash = 0;
    ped.prevNodeId = chosenPrevId;
    ped.targetNodeId = chosenTargetId;
    ped.sidewalkSide = chosenSw.side;
    ped.isCrossing = false;
    ped.crossingCooldown = 2 + rng() * 4;
    ped.waitAtSignal = false;
    avoidPedXZ.push({ x: chosenSafe.x, z: chosenSafe.z });
    recycledPeds++;
  }

  let spawnFailures = 0;
  while (peds.length < config.targetPeds && spawnFailures < 12) {
    const cand = pickBubbleSegmentCandidate(
      px,
      pz,
      player.heading,
      player.speed,
      config.pedSpawnMinM,
      config.pedSpawnMaxM,
      avoidPedXZ,
      5.0,
      rng,
      true
    );
    if (!cand) break;

    const idx = nextIdCounter.ped++;
    const seg = cand.segEntry.seg;
    const sw = projectToSidewalkXZ(cand.baseX, cand.baseZ, idx % 2 === 0 ? 1 : -1);
    const safe = pushPointOutOfWorld(sw.x, sw.z, 0.48);
    if (
      !sw.onSidewalk ||
      isOnAsphaltRoadXZ(safe.x, safe.z, 0.1) ||
      !isClearOfActors(safe.x, safe.z, avoidPedXZ, 4.5)
    ) {
      spawnFailures++;
      continue;
    }
    const ll = metersXZToLatLng(safe.x, safe.z);
    const role: Pedestrian['role'] =
      idx % 9 === 0 ? 'police' : idx % 4 === 0 ? 'vendor' : 'citizen';
    const quotes =
      role === 'police'
        ? STREAM_POLICE_QUOTES
        : role === 'vendor'
        ? STREAM_VENDOR_QUOTES
        : STREAM_CITIZEN_QUOTES;

    peds.push({
      id: `ped-stream-${idx}`,
      lat: ll.lat,
      lng: ll.lng,
      heading: sw.heading,
      speed: role === 'vendor' ? 0.55 : 1.45 + (idx % 3) * 0.25,
      shirtColor: role === 'police' ? '#15803d' : STREAM_SHIRT_COLORS[idx % STREAM_SHIRT_COLORS.length],
      hairColor: STREAM_HAIR_COLORS[idx % STREAM_HAIR_COLORS.length],
      role,
      state: 'walk',
      koTimer: 0,
      walkPhase: rng() * Math.PI * 2,
      hitFlash: 0,
      targetNodeId: cand.forwardDir ? seg.bId : seg.aId,
      prevNodeId: cand.forwardDir ? seg.aId : seg.bId,
      sidewalkSide: sw.side,
      isCrossing: false,
      crossingCooldown: 2 + rng() * 5,
      waitAtSignal: false,
      dialogueText: idx % 2 === 0 ? quotes[idx % quotes.length] : null,
      dialogueTimer: 4 + (idx % 6) * 1.5,
    });
    avoidPedXZ.push({ x: safe.x, z: safe.z });
    recycledPeds++;
  }

  return { recycledVehicles, recycledPeds };
}
