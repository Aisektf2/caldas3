import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CALDAS_BUILDINGS,
  CALDAS_CENTER,
  CALDAS_KIOSCO_XZ,
  CALDAS_OFFLINE_PLACES,
  CALDAS_ROAD_NODES,
  CALDAS_ROAD_SEGMENTS,
  CALDAS_STATIC_COLLIDERS,
  CALDAS_URBAN_BOUNDS,
  elevationMetersAtXZ,
  findNearestRoadNodeXZ,
  findPursuitRoadNodeChain,
  findShortestRoadPath,
  getRightLaneOffsetForSegment,
  getRoadNameAtXZ,
  getRoadNodeById,
  getRoadSegmentBetween,
  getSectorName,
  getSurfaceAtXZ,
  groundHeightAtXZ,
  haversineMeters,
  isInsideParquePlazaXZ,
  isOnAsphaltRoadXZ,
  latLngToMetersXZ,
  latToZ,
  lngToX,
  metersXZToLatLng,
  pickVehicleKindForRoadClass,
} from './geo.ts';
import {
  startHijackSequence,
  stepHijackSequence,
} from './hijack.ts';
import {
  activateMission,
  buildMissionsFromAnchors,
  findNearestAvailableMission,
  stepActiveMission,
} from './missions.ts';
import {
  canPoliceSeePlayer,
  computePolicePursuitSpeedCap,
  exitVehicle,
  findNearestStealableVehicle,
  getPoliceTacticalTargetXZ,
  hijackVehicle,
  pushPointOutOfWorld,
  resolveCollisions,
  stepPedestrians,
  stepPlayerOnFoot,
  stepPolicePursuitAndEscape,
  stepTrafficAI,
  stepVehiclePhysics,
  triggerCrimeAlert,
} from './physics.ts';
import {
  CALDAS_SIGNALIZED_NODES,
  getSignalStateAt,
  mustStopForSignal,
} from './trafficSignals.ts';
import type { InputSnapshot, Vehicle } from './types.ts';
import {
  createInitialWeather,
  cycleWeather,
  getWeatherDurationSec,
  getWeatherModifiers,
  pickRandomNextWeather,
  stepWeather,
} from './weather.ts';
import { createChaseCameraState, stepChaseCamera } from './camera.ts';
import {
  applyRadialDeadzone,
  computeVehicleSurfaceRumble,
  createGamepadEdgeTracker,
  decodeGamepad,
  detectGamepadProfile,
  EMPTY_GAMEPAD_READOUT,
  getGamepadLabels,
  stepGamepadEdges,
  type GamepadLike,
} from './gamepad.ts';
import {
  createGamepadMenuRepeater,
  getGamepadMenuHints,
  selectNextSpatialIndex,
  stepGamepadMenuNav,
} from './gamepadMenu.ts';
import {
  createInitialPedestrians,
  createInitialPlayer,
  createInitialVehicles,
  VEHICLE_SPECS,
} from './worldInit.ts';
import {
  computeEffectiveBudgets,
  getPresetSettings,
  sanitizeGraphicsSettings,
} from './graphicsSettings.ts';
import { syncWorldPopulationBubble } from './populationStreaming.ts';

test('geo: latLng <-> metersXZ round-trips cleanly and keeps Parque Principal flat', () => {
  const sample = { lat: 6.0935, lng: -75.6321 };
  const xz = latLngToMetersXZ(sample.lat, sample.lng);
  const back = metersXZToLatLng(xz.x, xz.z);
  assert.ok(Math.abs(back.lat - sample.lat) < 1e-7);
  assert.ok(Math.abs(back.lng - sample.lng) < 1e-7);

  assert.equal(groundHeightAtXZ(0, 0), 0);
  assert.equal(elevationMetersAtXZ(0, 0), 1753);
  assert.ok(groundHeightAtXZ(-420, 0) > 2.5, 'Cristo Rey mid-slope rises above center');
  assert.ok(groundHeightAtXZ(-560, 0) > 6, 'Cristo Rey upper ridge rises prominently above center');
});

test('geo: 1:1 real Caldas dataset has >1500 polygon buildings, connected street graph, and real POIs', () => {
  assert.ok(
    CALDAS_BUILDINGS.length >= 1500,
    `Expected >= 1500 real Caldas polygon buildings, got ${CALDAS_BUILDINGS.length}`
  );
  assert.ok(
    CALDAS_ROAD_SEGMENTS.length >= 400,
    `Expected >= 400 real Caldas road segments, got ${CALDAS_ROAD_SEGMENTS.length}`
  );
  assert.ok(
    CALDAS_ROAD_NODES.length >= 250,
    `Expected >= 250 connected drivable road nodes, got ${CALDAS_ROAD_NODES.length}`
  );
  assert.ok(
    CALDAS_OFFLINE_PLACES.length >= 40,
    `Expected >= 40 real offline Caldas POIs, got ${CALDAS_OFFLINE_PLACES.length}`
  );
  assert.ok(
    CALDAS_STATIC_COLLIDERS.length > CALDAS_BUILDINGS.length,
    'Static colliders must include real polygon buildings + Parque Principal landmarks'
  );
  assert.ok(
    CALDAS_STATIC_COLLIDERS.some((c) => c.kind === 'poly'),
    'Buildings must use exact 2D polygon colliders'
  );
});

test('geo: sector labels are concise without redundant Caldas/Antioquia or coordinates', () => {
  const centerLabel = getSectorName(CALDAS_CENTER.lat, CALDAS_CENTER.lng);
  assert.equal(centerLabel, 'Parque Principal');
  const samplePoints = [
    { lat: 6.0928, lng: -75.6355 },
    { lat: 6.0975, lng: -75.634 },
    { lat: 6.086, lng: -75.635 },
    { lat: 6.0918, lng: -75.6395 },
    { lat: 6.0918, lng: -75.631 },
  ];
  for (const pt of samplePoints) {
    const name = getSectorName(pt.lat, pt.lng);
    assert.ok(!/caldas|antioquia|°|·/i.test(name), `Sector name "${name}" must stay concise`);
  }
});

test('geo: 1:1 real Caldas street names and landmark polygons match Caldas geography', () => {
  const northStreet = getRoadNameAtXZ(0, -36);
  const southStreet = getRoadNameAtXZ(0, 38);
  const eastStreet = getRoadNameAtXZ(40, 0);
  assert.ok(
    /129/i.test(northStreet),
    `Expected Calle 129 Sur north of Parque Principal, got "${northStreet}"`
  );
  assert.ok(
    /130/i.test(southStreet),
    `Expected Calle 130 Sur south of Parque Principal, got "${southStreet}"`
  );
  assert.ok(
    /49|50/i.test(eastStreet),
    `Expected Carrera 49/50 east of Parque Principal, got "${eastStreet}"`
  );

  const catedral = CALDAS_BUILDINGS.find((b) => b.id === 'bldg-catedral');
  assert.ok(catedral, 'Real Catedral Nuestra Señora de las Mercedes polygon must exist');
  assert.ok(catedral.x < -40, 'Catedral must sit on the west side of Parque Principal');
  assert.ok(catedral.polygon && catedral.polygon.length >= 4, 'Catedral must have exact polygon vertices');
});

test('trafficSignals: real Caldas intersections cycle NS/EW phases and stop red-light traffic', () => {
  assert.ok(CALDAS_SIGNALIZED_NODES.length >= 8);
  const firstNode = CALDAS_SIGNALIZED_NODES[0].nodeId;
  const s0 = getSignalStateAt(firstNode, 1.0);
  const sMid = getSignalStateAt(firstNode, 16.0);
  assert.notEqual(s0.ns, sMid.ns, 'Signal phase should alternate between NS green and red');
  assert.equal(mustStopForSignal(firstNode, 0, 10, 1.0), s0.ns !== 'green');
  assert.equal(mustStopForSignal(firstNode, 10, 0, 1.0), s0.ew !== 'green');
});

test('physics: exact polygon and landmark colliders block player from entering Kiosco and Catedral', () => {
  const pushedKiosk = pushPointOutOfWorld(CALDAS_KIOSCO_XZ.x + 1.0, CALDAS_KIOSCO_XZ.z, 0.58);
  assert.equal(pushedKiosk.hit, true);
  assert.ok(
    Math.hypot(pushedKiosk.x - CALDAS_KIOSCO_XZ.x, pushedKiosk.z - CALDAS_KIOSCO_XZ.z) >= 5.5,
    'Player must be pushed outside Kiosco podium'
  );

  const catedral = CALDAS_BUILDINGS.find((b) => b.id === 'bldg-catedral');
  assert.ok(catedral);
  const pushedCat = pushPointOutOfWorld(catedral.x, catedral.z, 0.58);
  assert.equal(pushedCat.hit, true, 'Exact polygon collider must block Catedral interior');
});

test('physics: NPC vehicle stops politely and honks instead of running over stationary player', () => {
  const player = createInitialPlayer();
  const vehicles = createInitialVehicles();
  const peds = createInitialPedestrians();

  // Pick a real connected road edge with >= 25m straight run
  let fromNode = CALDAS_ROAD_NODES[0];
  let toNode = getRoadNodeById(fromNode.neighbors[0])!;
  for (const n of CALDAS_ROAD_NODES) {
    for (const nbId of n.neighbors) {
      const nb = getRoadNodeById(nbId);
      if (nb && haversineMeters(n, nb) >= 28) {
        fromNode = n;
        toNode = nb;
        break;
      }
    }
    if (haversineMeters(fromNode, toNode) >= 28) break;
  }

  const fx = lngToX(fromNode.lng);
  const fz = latToZ(fromNode.lat);
  const tx = lngToX(toNode.lng);
  const tz = latToZ(toNode.lat);
  const dx = tx - fx;
  const dz = tz - fz;
  const edgeLen = Math.hypot(dx, dz);
  const ux = dx / edgeLen;
  const uz = dz / edgeLen;

  // Place NPC at start of edge heading toward toNode, and player standing 15m ahead along the exact road
  const playerLL = metersXZToLatLng(fx + ux * 15, fz + uz * 15);
  player.lat = playerLL.lat;
  player.lng = playerLL.lng;
  player.hp = 100;

  const npcTaxi = vehicles.find((v) => v.occupiedBy === 'npc' && v.kind !== 'police');
  assert.ok(npcTaxi);
  npcTaxi.lat = fromNode.lat;
  npcTaxi.lng = fromNode.lng;
  npcTaxi.heading = Math.atan2(uz, ux);
  npcTaxi.speed = 11;
  npcTaxi.aiTargetNodeId = toNode.id;

  let honkCount = 0;
  for (let i = 0; i < 90; i++) {
    stepTrafficAI([npcTaxi], player, 1.0, 0.05, 5.0, {
      onNpcHonk: () => {
        honkCount += 1;
      },
    });
    resolveCollisions([npcTaxi], player, peds, 0.05);
  }

  assert.equal(player.hp, 100, 'Polite NPC must never injure stationary player');
  assert.ok(npcTaxi.speed < 0.8, `Expected NPC to brake to a stop, got speed=${npcTaxi.speed}`);
  assert.ok(honkCount >= 1, 'Stopped NPC should honk at player blocking the street');
});

test('geo: A* shortest road path connects Parque Principal to Estadio Municipal across real streets', () => {
  const estadioNode = findNearestRoadNodeXZ(360, 290, 1);
  assert.ok(estadioNode);
  const path = findShortestRoadPath(CALDAS_CENTER, estadioNode);
  assert.ok(path.length >= 6, `Expected multi-segment real street path, got ${path.length} points`);
  assert.ok(haversineMeters(path[path.length - 1], estadioNode) < 2);
});

test('physics: player walks on foot, enters vehicle, drives, and exits safely', () => {
  const player = createInitialPlayer();
  const vehicles = createInitialVehicles();
  const peds = createInitialPedestrians();

  const walkInput: InputSnapshot = {
    up: true,
    down: false,
    left: false,
    right: false,
    sprintOrBrake: true,
    interactJustPressed: false,
    honkJustPressed: false,
    missionJustPressed: false,
  };

  const startPos = { lat: player.lat, lng: player.lng };
  for (let i = 0; i < 20; i++) {
    stepPlayerOnFoot(player, walkInput, 0.05, CALDAS_URBAN_BOUNDS, -Math.PI / 2);
  }
  assert.ok(haversineMeters(startPos, player) > 3.5);
  assert.ok(player.stamina < 100);

  const heroTaxi = vehicles.find((v) => v.id === 'veh-hero-taxi');
  assert.ok(heroTaxi);
  player.lat = heroTaxi.lat;
  player.lng = heroTaxi.lng;

  const nearest = findNearestStealableVehicle(player.lat, player.lng, vehicles);
  assert.equal(nearest?.id, heroTaxi.id);

  const boarded = hijackVehicle(player, heroTaxi, peds);
  assert.equal(boarded, true);
  assert.equal(player.vehicleId, heroTaxi.id);
  assert.equal(heroTaxi.occupiedBy, 'player');

  const beforeDrive = { lat: heroTaxi.lat, lng: heroTaxi.lng };
  for (let i = 0; i < 40; i++) {
    stepVehiclePhysics(
      heroTaxi,
      1,
      0.2,
      false,
      1,
      0.05,
      CALDAS_URBAN_BOUNDS
    );
  }
  assert.ok(heroTaxi.speed > 10);
  assert.ok(haversineMeters(beforeDrive, heroTaxi) > 8);

  exitVehicle(player, vehicles);
  assert.equal(player.vehicleId, null);
  assert.equal(heroTaxi.occupiedBy, 'none');
});

test('physics: police escape clears wanted stars and awards bonus cash', () => {
  const player = createInitialPlayer();
  player.wantedLevel = 2;
  player.cash = 250;

  // Move all police far away (> 200m)
  const vehicles = createInitialVehicles().map((v) =>
    v.kind === 'police' ? { ...v, lat: 6.101, lng: -75.644 } : v
  );
  const peds = createInitialPedestrians().map((p) =>
    p.role === 'police' ? { ...p, lat: 6.101, lng: -75.644 } : p
  );

  let escaped = false;
  for (let i = 0; i < 120; i++) {
    const res = stepPolicePursuitAndEscape(player, vehicles, peds, 0.1);
    if (res.escaped) {
      escaped = true;
      break;
    }
  }
  assert.equal(escaped, true);
  assert.equal(player.wantedLevel, 0);
  assert.equal(player.cash, 350);
});

test('missions: activates nearest mission and awards cash on reaching target', () => {
  const player = createInitialPlayer();
  const missions = buildMissionsFromAnchors(CALDAS_OFFLINE_PLACES);
  assert.ok(missions.length >= 5);

  const first = missions[0];
  player.lat = first.pickupLat;
  player.lng = first.pickupLng;
  const near = findNearestAvailableMission(player, missions);
  assert.equal(near?.id, first.id);

  const route = findShortestRoadPath(player, {
    lat: first.targetLat,
    lng: first.targetLng,
  });
  activateMission(first, missions, route);
  assert.equal(first.status, 'active');

  player.lat = first.targetLat;
  player.lng = first.targetLng;
  const result = stepActiveMission(missions, player, 0.1);
  assert.equal(result.completedMission?.id, first.id);
  assert.equal(first.status, 'completed');
  assert.equal(player.cash, 250 + first.rewardCash);
});

test('weather: cycles states, transitions smoothly, and triggers thunder in storm', () => {
  let weather = createInitialWeather();
  assert.equal(weather.current, 'clear');

  weather = cycleWeather(weather);
  assert.equal(weather.next, 'rain');
  for (let i = 0; i < 60; i++) {
    stepWeather(weather, 0.1);
  }
  assert.equal(weather.current, 'rain');
  const rainMods = getWeatherModifiers(weather);
  assert.equal(rainMods.headlightsOn, true);
  assert.ok(rainMods.gripMultiplier < 1);

  weather = cycleWeather(weather);
  assert.equal(weather.next, 'storm');
  weather.nextLightningDelay = 0.05;
  const stormStep = stepWeather(weather, 0.1);
  assert.equal(stormStep.thunderTriggered, true);
});

test('camera: high-speed driving stays smooth without backward snap pulses under erratic frame times', () => {
  const cam = createChaseCameraState(0);
  const frameDeltas = [0.016, 0.016, 0.048, 0.016, 0.033, 0.016, 0.05, 0.016, 0.016, 0.042];
  let x = 0;
  let prevDist = 0;

  // Warm up camera at cruising speed 40 m/s (144 km/h)
  for (let i = 0; i < 60; i++) {
    x += 40 * 0.016;
    const out = stepChaseCamera(cam, {
      targetX: x,
      targetY: 0,
      targetZ: 0,
      heading: 0,
      speed: 40,
      lateralSpeed: 0,
      inVehicle: true,
      isMoto: false,
      preset: 'chase',
      userOrbitOffset: 0,
      cameraPitch: 0.24,
      draggingLook: false,
      trauma: 0,
      timeSec: i * 0.016,
      dt: 0.016,
      groundHeightFn: () => 0,
    });
    prevDist = Math.hypot(x - out.camX, out.camZ);
  }

  // Now inject erratic 16ms..50ms frame spikes while travelling 40 m/s
  for (let i = 0; i < frameDeltas.length; i++) {
    const dt = frameDeltas[i];
    x += 40 * dt;
    const out = stepChaseCamera(cam, {
      targetX: x,
      targetY: 0,
      targetZ: 0,
      heading: 0,
      speed: 40,
      lateralSpeed: 0,
      inVehicle: true,
      isMoto: false,
      preset: 'chase',
      userOrbitOffset: 0,
      cameraPitch: 0.24,
      draggingLook: false,
      trauma: 0,
      timeSec: 1 + i * 0.03,
      dt,
      groundHeightFn: () => 0,
    });
    const dist = Math.hypot(x - out.camX, out.camZ);
    assert.ok(
      Math.abs(dist - prevDist) < 0.08,
      `Camera distance pulsed by ${Math.abs(dist - prevDist).toFixed(3)}m on erratic dt=${dt}`
    );
    prevDist = dist;
  }
});

test('physics: GTA brake-before-reverse, 5-speed gearbox, and handbrake drift inertia', () => {
  const vehicles = createInitialVehicles();
  const taxi = vehicles.find((v) => v.id === 'veh-hero-taxi');
  assert.ok(taxi);

  // Place taxi on open straight stretch of Calle 129 Sur (z = -36) facing east (0)
  const openRoad = metersXZToLatLng(0, -36);
  taxi.lat = openRoad.lat;
  taxi.lng = openRoad.lng;
  taxi.heading = 0;
  taxi.speed = 18;
  taxi.lateralSpeed = 0;

  // Pressing S at speed engages service brakes first instead of instant reverse
  stepVehiclePhysics(taxi, -1, 0, false, 1, 0.05, CALDAS_URBAN_BOUNDS);
  assert.equal(taxi.braking, true);
  assert.equal(taxi.reversing, false);
  assert.ok(taxi.speed > 0 && taxi.speed < 18, 'Vehicle should decelerate smoothly under braking');

  // Braking all the way to zero then engages reverse
  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(taxi, -1, 0, false, 1, 0.05, CALDAS_URBAN_BOUNDS);
  }
  assert.equal(taxi.reversing, true);
  assert.equal(taxi.gear, 0);
  assert.ok(taxi.speed < -2, 'Continued reverse input after stop accelerates backward');

  // Handbrake while turning at speed creates lateral drift velocity and skid events
  taxi.lat = openRoad.lat;
  taxi.lng = openRoad.lng;
  taxi.speed = 20;
  taxi.lateralSpeed = 0;
  taxi.heading = 0;
  let skidCalls = 0;
  for (let i = 0; i < 12; i++) {
    stepVehiclePhysics(
      taxi,
      0,
      1,
      true,
      1,
      0.03,
      CALDAS_URBAN_BOUNDS,
      () => {
        skidCalls += 1;
      }
    );
  }
  assert.equal(taxi.handbraking, true);
  assert.ok(Math.abs(taxi.lateralSpeed) > 1.5, 'Handbrake turn must induce real lateral slip');
  assert.ok((taxi.rollAngle ?? 0) !== 0, 'Cornering must roll chassis suspension');
  assert.ok(skidCalls >= 1, 'Drifting with handbrake must emit tire skid events');
});

test('physics: on-foot jump arc lifts player and lands cleanly', () => {
  const player = createInitialPlayer();
  let jumped = 0;
  let landed = 0;

  const jumpInput: InputSnapshot = {
    up: true,
    down: false,
    left: false,
    right: false,
    sprintOrBrake: false,
    sprint: true,
    jumpJustPressed: true,
    interactJustPressed: false,
    honkJustPressed: false,
    missionJustPressed: false,
  };

  stepPlayerOnFoot(player, jumpInput, 0.04, CALDAS_URBAN_BOUNDS, 0, {
    onJump: () => {
      jumped += 1;
    },
    onLand: () => {
      landed += 1;
    },
  });
  assert.equal(jumped, 1);
  assert.ok((player.verticalY ?? 0) > 0.1, 'Jump should lift player off ground');

  const airInput: InputSnapshot = { ...jumpInput, jumpJustPressed: false };
  for (let i = 0; i < 40; i++) {
    stepPlayerOnFoot(player, airInput, 0.04, CALDAS_URBAN_BOUNDS, 0, {
      onLand: () => {
        landed += 1;
      },
    });
  }
  assert.equal(landed, 1, 'Player should trigger landing callback once back on ground');
  assert.equal(player.verticalY, 0);
});

test('physics: mass-based vehicle-vs-vehicle collision transfers momentum', () => {
  const vehicles = createInitialVehicles();
  const chiva = vehicles.find((v) => v.kind === 'chiva');
  const moto = vehicles.find((v) => v.kind === 'moto');
  assert.ok(chiva && moto);

  const player = createInitialPlayer();
  const peds = createInitialPedestrians();

  // Place chiva moving east at 16 m/s overlapping stationary moto within contact radius
  const chivaPos = metersXZToLatLng(0, -36);
  chiva.lat = chivaPos.lat;
  chiva.lng = chivaPos.lng;
  chiva.heading = 0;
  chiva.speed = 16;

  const motoPos = metersXZToLatLng(1.75, -36);
  moto.lat = motoPos.lat;
  moto.lng = motoPos.lng;
  moto.heading = 0;
  moto.speed = 0;

  resolveCollisions([chiva, moto], player, peds, 0.03);
  assert.ok(moto.speed > 8, `Light moto should gain strong forward impulse from heavy chiva, got ${moto.speed}`);
  assert.ok(chiva.speed < 16 && chiva.speed > 10, 'Heavy chiva should retain most of its momentum');
});

test('camera: spring-arm pulls inside building obstruction and honors orbit idle grace', () => {
  const catedral = CALDAS_BUILDINGS.find((b) => b.id === 'bldg-catedral');
  assert.ok(catedral);

  // Place target just outside Catedral's east wall looking east so camera behind it intersects Catedral
  const cam = createChaseCameraState(0);
  const startX = catedral.x + catedral.width * 0.5 + 1.4;
  let pulledDist = 999;

  for (let i = 0; i < 35; i++) {
    const out = stepChaseCamera(cam, {
      targetX: startX,
      targetY: 0,
      targetZ: catedral.z,
      heading: 0,
      speed: 0,
      lateralSpeed: 0,
      inVehicle: true,
      isMoto: false,
      preset: 'chase',
      userOrbitOffset: 0,
      cameraPitch: 0.24,
      zoomOffset: 0,
      lookBehind: false,
      orbitIdleTime: 2.0,
      draggingLook: false,
      trauma: 0,
      timeSec: i * 0.02,
      dt: 0.02,
      groundHeightFn: () => 0,
    });
    pulledDist = Math.hypot(startX - out.camX, catedral.z - out.camZ);
  }
  assert.ok(
    pulledDist < 5.5,
    `Spring-arm should pull camera closer than nominal ~7.1m when Catedral blocks view, got ${pulledDist.toFixed(2)}m`
  );

  // Orbit offset stays put during the 1.35s grace period and recenters smoothly afterward
  const camOrbit = createChaseCameraState(0);
  const duringGrace = stepChaseCamera(camOrbit, {
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    heading: 0,
    speed: 12,
    lateralSpeed: 0,
    inVehicle: true,
    isMoto: false,
    preset: 'chase',
    userOrbitOffset: 0.8,
    cameraPitch: 0.24,
    orbitIdleTime: 0.5,
    draggingLook: false,
    trauma: 0,
    timeSec: 0.1,
    dt: 0.05,
    groundHeightFn: () => 0,
    disableWallCollision: true,
  });
  assert.equal(duringGrace.nextUserOrbitOffset, 0.8);

  const afterGrace = stepChaseCamera(camOrbit, {
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    heading: 0,
    speed: 12,
    lateralSpeed: 0,
    inVehicle: true,
    isMoto: false,
    preset: 'chase',
    userOrbitOffset: 0.8,
    cameraPitch: 0.24,
    orbitIdleTime: 2.2,
    draggingLook: false,
    trauma: 0,
    timeSec: 2.3,
    dt: 0.1,
    groundHeightFn: () => 0,
    disableWallCollision: true,
  });
  assert.ok(afterGrace.nextUserOrbitOffset < 0.8);
});

function makeMockGamepad(overrides: Partial<GamepadLike> = {}): GamepadLike {
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  return {
    id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 02fd)',
    index: 0,
    connected: true,
    mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons,
    ...overrides,
  };
}

test('gamepad: detects Xbox, PlayStation, and Nintendo Switch Pro profiles with accurate button labels', () => {
  assert.equal(detectGamepadProfile('Xbox Wireless Controller (Vendor: 045e Product: 02fd)'), 'xbox');
  assert.equal(detectGamepadProfile('DualSense Wireless Controller (Vendor: 054c Product: 0ce6)'), 'playstation');
  assert.equal(detectGamepadProfile('Nintendo Switch Pro Controller (Vendor: 057e Product: 2009)'), 'switch');
  assert.equal(detectGamepadProfile('USB Generic Gamepad'), 'generic');

  const xbox = getGamepadLabels('xbox');
  assert.equal(xbox.board, 'Y');
  assert.equal(xbox.throttle, 'RT');

  const ps = getGamepadLabels('playstation');
  assert.equal(ps.board, '△');
  assert.equal(ps.jumpOrHandbrake, '✕');
  assert.equal(ps.throttle, 'R2');

  const sw = getGamepadLabels('switch');
  assert.equal(sw.board, 'X');
  assert.equal(sw.jumpOrHandbrake, 'B');
  assert.equal(sw.mission, 'A');
  assert.equal(sw.throttle, 'ZR');
  assert.equal(sw.pause, '+');
});

test('gamepad: radial deadzone filters stick drift and rescales outer range smoothly', () => {
  assert.deepEqual(applyRadialDeadzone(0.08, -0.09, 0.16), { x: 0, y: 0 });
  const mid = applyRadialDeadzone(0.58, 0, 0.16);
  assert.ok(Math.abs(mid.x - 0.5) < 0.01, `Expected scaled 0.5, got ${mid.x}`);
  const full = applyRadialDeadzone(1, 0, 0.16);
  assert.ok(Math.abs(full.x - 1) < 1e-6);
});

test('gamepad: decodes analog triggers, Switch Pro HID axes[5]/axes[9] fallbacks, and rising-edge buttons', () => {
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  buttons[6] = { pressed: false, value: 0.53 }; // ZL
  buttons[7] = { pressed: true, value: 0.85 }; // ZR
  buttons[3] = { pressed: true, value: 1 }; // Switch X (board vehicle)

  const switchNonStd = makeMockGamepad({
    id: 'Nintendo Switch Pro Controller (Vendor: 057e Product: 2009)',
    mapping: '',
    // axes[3] near zero while axes[5] carries right-stick Y; axes[9] = -1.0 encodes D-pad Up
    axes: [0.5, -0.5, 0.6, 0, 0, -0.75, 0, 0, 0, -1.0],
    buttons,
  });

  const readout = decodeGamepad(switchNonStd);
  assert.equal(readout.connected, true);
  assert.equal(readout.profile, 'switch');
  assert.equal(readout.displayName, 'Switch Pro');
  assert.ok(readout.throttle > 0.75, 'Analog ZR trigger must map smoothly');
  assert.ok(readout.brake > 0.45 && readout.brake < 0.6, 'Analog ZL trigger must rescale deadzone');
  assert.ok(readout.lookY < -0.3, 'Non-standard Switch Pro right-stick Y on axis 5 must decode');
  assert.equal(readout.buttons.dpadUp, true, 'HID hat axis[9]=-1.0 must map to D-Pad Up');
  assert.equal(readout.buttons.boardVehicle, true);

  const tracker = createGamepadEdgeTracker();
  const edge1 = stepGamepadEdges(tracker, readout);
  assert.equal(edge1.boardVehicle, true);
  assert.equal(edge1.dpadUp, true);

  // Holding the same buttons on frame 2 must not re-fire rising edges
  const edge2 = stepGamepadEdges(tracker, readout);
  assert.equal(edge2.boardVehicle, false);
  assert.equal(edge2.dpadUp, false);
});

test('physics: analog stick fractional magnitude scales walking speed below full walk', () => {
  const slowPlayer = createInitialPlayer();
  const fastPlayer = createInitialPlayer();

  const slowInput: InputSnapshot = {
    up: false,
    down: false,
    left: false,
    right: false,
    analogMoveX: 0,
    analogMoveY: -0.35,
    sprintOrBrake: false,
    interactJustPressed: false,
    honkJustPressed: false,
    missionJustPressed: false,
  };
  const fastInput: InputSnapshot = {
    ...slowInput,
    analogMoveY: -1.0,
  };

  for (let i = 0; i < 20; i++) {
    stepPlayerOnFoot(slowPlayer, slowInput, 0.05, CALDAS_URBAN_BOUNDS, -Math.PI / 2);
    stepPlayerOnFoot(fastPlayer, fastInput, 0.05, CALDAS_URBAN_BOUNDS, -Math.PI / 2);
  }

  assert.ok(slowPlayer.speed > 0.8 && slowPlayer.speed < 2.2, `Expected gentle walk speed, got ${slowPlayer.speed}`);
  assert.ok(fastPlayer.speed > slowPlayer.speed * 2, 'Full stick deflection should walk significantly faster');
});

test('graphicsSettings: presets, sanitization, and LOD/fog/density budgets scale coherently', () => {
  const low = getPresetSettings('low');
  const ultra = getPresetSettings('ultra');
  assert.ok(low.viewDistanceM < ultra.viewDistanceM);
  assert.equal(low.shadows, 'off');
  assert.equal(ultra.shadows, 'high');

  const lowBudgets = computeEffectiveBudgets(low);
  const ultraBudgets = computeEffectiveBudgets(ultra);
  assert.equal(lowBudgets.shadowMapSize, 0);
  assert.equal(ultraBudgets.shadowMapSize, 2048);
  assert.ok(lowBudgets.buildingLod0DistM < ultraBudgets.buildingLod0DistM);
  assert.ok(lowBudgets.fogScale > ultraBudgets.fogScale, 'Shorter view distance increases fog density so culling blends cleanly');
  assert.ok(lowBudgets.npcVehicleTarget < ultraBudgets.npcVehicleTarget);
  assert.ok(lowBudgets.pedTarget < ultraBudgets.pedTarget);

  const clamped = sanitizeGraphicsSettings(
    { viewDistanceM: 9999, resolutionScale: 0.99, fpsCap: 144 as unknown as 60 },
    low
  );
  assert.equal(clamped.viewDistanceM, 950);
  assert.equal(clamped.resolutionScale, 1.0);
  assert.equal(clamped.fpsCap, low.fpsCap);
});

test('populationStreaming: recycles far NPCs/vehicles around player, preserves hero cars, and scales with density', () => {
  const player = createInitialPlayer();
  const vehicles = createInitialVehicles();
  const peds = createInitialPedestrians();

  // Move player 450m east near edge of town
  const eastSpot = metersXZToLatLng(420, 0);
  player.lat = eastSpot.lat;
  player.lng = eastSpot.lng;

  const counter = { vehicle: 1, ped: 1 };
  const highBudgets = computeEffectiveBudgets(getPresetSettings('high'));
  const res = syncWorldPopulationBubble(
    player,
    vehicles,
    peds,
    {
      targetNpcVehicles: highBudgets.npcVehicleTarget,
      targetPeds: highBudgets.pedTarget,
      vehicleDespawnDistM: highBudgets.vehicleDespawnDistM,
      vehicleSpawnMinM: highBudgets.vehicleSpawnMinM,
      vehicleSpawnMaxM: highBudgets.vehicleSpawnMaxM,
      pedDespawnDistM: highBudgets.pedDespawnDistM,
      pedSpawnMinM: highBudgets.pedSpawnMinM,
      pedSpawnMaxM: highBudgets.pedSpawnMaxM,
    },
    counter
  );
  assert.ok(res.recycledVehicles > 0 || res.recycledPeds > 0, 'Moving far should stream actors into bubble');

  // Hero vehicles parked at Parque Principal must stay untouched
  const heroTaxi = vehicles.find((v) => v.id === 'veh-hero-taxi');
  assert.ok(heroTaxi && haversineMeters(heroTaxi, CALDAS_CENTER) < 60);

  // Ambient vehicles must now exist within the new player bubble
  const nearAmbient = vehicles.filter(
    (v) => v.occupiedBy === 'npc' && haversineMeters(v, player) <= highBudgets.vehicleDespawnDistM + 10
  );
  assert.ok(nearAmbient.length >= 6, `Expected streamed vehicles near player, got ${nearAmbient.length}`);

  // Lowering to low density shrinks population gracefully
  const lowBudgets = computeEffectiveBudgets(getPresetSettings('low'));
  syncWorldPopulationBubble(
    player,
    vehicles,
    peds,
    {
      targetNpcVehicles: lowBudgets.npcVehicleTarget,
      targetPeds: lowBudgets.pedTarget,
      vehicleDespawnDistM: lowBudgets.vehicleDespawnDistM,
      vehicleSpawnMinM: lowBudgets.vehicleSpawnMinM,
      vehicleSpawnMaxM: lowBudgets.vehicleSpawnMaxM,
      pedDespawnDistM: lowBudgets.pedDespawnDistM,
      pedSpawnMinM: lowBudgets.pedSpawnMinM,
      pedSpawnMaxM: lowBudgets.pedSpawnMaxM,
    },
    counter
  );
  assert.ok(peds.length <= lowBudgets.pedTarget + 1);
});

test('pedestrians: spawn and walk on sidewalks or inside Parque plaza rather than asphalt lanes', () => {
  const player = createInitialPlayer();
  const vehicles = createInitialVehicles();
  const peds = createInitialPedestrians();

  // Move player to sample street streaming bubble too
  const roadSpot = metersXZToLatLng(120, -40);
  player.lat = roadSpot.lat;
  player.lng = roadSpot.lng;
  const highBudgets = computeEffectiveBudgets(getPresetSettings('high'));
  syncWorldPopulationBubble(
    player,
    vehicles,
    peds,
    {
      targetNpcVehicles: highBudgets.npcVehicleTarget,
      targetPeds: highBudgets.pedTarget,
      vehicleDespawnDistM: highBudgets.vehicleDespawnDistM,
      vehicleSpawnMinM: highBudgets.vehicleSpawnMinM,
      vehicleSpawnMaxM: highBudgets.vehicleSpawnMaxM,
      pedDespawnDistM: highBudgets.pedDespawnDistM,
      pedSpawnMinM: highBudgets.pedSpawnMinM,
      pedSpawnMaxM: highBudgets.pedSpawnMaxM,
    },
    { vehicle: 10, ped: 10 }
  );

  // Check spawned street/plaza pedestrians sit off drivable road centerlines
  let onRoadCount = 0;
  for (const ped of peds) {
    const px = lngToX(ped.lng);
    const pz = latToZ(ped.lat);
    if (!isInsideParquePlazaXZ(px, pz) && isOnAsphaltRoadXZ(px, pz, 0.05)) {
      onRoadCount++;
    }
  }
  assert.equal(onRoadCount, 0, `Expected 0 initial/streamed pedestrians on asphalt, found ${onRoadCount}`);

  // Step pedestrians for 3 seconds along sidewalks (vehicles far away so nobody panics into traffic)
  const calmVehicles = vehicles.map((v) => ({ ...v, speed: 0 }));
  for (let i = 0; i < 60; i++) {
    stepPedestrians(peds, player, calmVehicles, 0.05);
  }
  let postWalkOnRoad = 0;
  for (const ped of peds) {
    if (ped.state !== 'walk') continue;
    const px = lngToX(ped.lng);
    const pz = latToZ(ped.lat);
    if (!isInsideParquePlazaXZ(px, pz) && isOnAsphaltRoadXZ(px, pz, 0.05)) {
      postWalkOnRoad++;
    }
  }
  assert.ok(
    postWalkOnRoad <= Math.max(2, Math.floor(peds.length * 0.1)),
    `Almost all calm walking pedestrians must stay on sidewalks/plaza, got ${postWalkOnRoad}/${peds.length} on asphalt`
  );
});

test('hijack: parked car triggers door-forcing animation before entering; occupied car pulls owner out', () => {
  const player = createInitialPlayer();
  const vehicles = createInitialVehicles();
  const peds = createInitialPedestrians();

  // 1. Parked unoccupied car -> force_door -> open_door -> enter_seat -> close_door
  const parked = vehicles.find((v) => v.occupiedBy === 'none' && v.kind !== 'moto');
  assert.ok(parked);
  player.lat = parked.lat;
  player.lng = parked.lng;

  const seqParked = startHijackSequence(player, parked);
  assert.ok(seqParked);
  assert.equal(seqParked.hadDriver, false);

  const phasesSeen = new Set<string>();
  let forceCount = 0;
  let forcedOpen = false;
  let closed = false;
  let completed = false;
  let maxDoorRattleDuringForce = 0;

  for (let i = 0; i < 120; i++) {
    const res = stepHijackSequence(seqParked, player, parked, peds, 0.025, {
      onDoorForce: () => {
        forceCount++;
      },
      onDoorOpen: (_v, forced) => {
        if (forced) forcedOpen = true;
      },
      onDoorClose: () => {
        closed = true;
      },
      onComplete: () => {
        completed = true;
      },
    });
    phasesSeen.add(seqParked.phase);
    if (seqParked.phase === 'force_door') {
      maxDoorRattleDuringForce = Math.max(maxDoorRattleDuringForce, parked.doorOpenAngle ?? 0);
    }
    if (res.done) break;
  }

  assert.equal(completed, true);
  assert.equal(phasesSeen.has('force_door'), true, 'Parked car must play force_door phase');
  assert.equal(phasesSeen.has('open_door'), true);
  assert.equal(phasesSeen.has('enter_seat'), true);
  assert.equal(phasesSeen.has('close_door'), true);
  assert.ok(forceCount >= 2, `Expected multiple door yank cues, got ${forceCount}`);
  assert.ok(maxDoorRattleDuringForce > 0.03, 'Locked door should rattle during force_door');
  assert.equal(forcedOpen, true);
  assert.equal(closed, true);
  assert.equal(player.vehicleId, parked.id);
  assert.equal(parked.occupiedBy, 'player');
  assert.equal(parked.doorOpenAngle, 0);

  // 2. Occupied NPC car -> pull_driver -> ejects fleeing owner -> raises wanted -> boards
  exitVehicle(player, vehicles);
  assert.ok((parked.doorOpenAngle ?? 0) > 0.5, 'Exiting vehicle swings door open');

  const npcCar = vehicles.find((v) => v.occupiedBy === 'npc' && v.kind !== 'moto');
  assert.ok(npcCar);
  player.lat = npcCar.lat;
  player.lng = npcCar.lng;
  player.wantedLevel = 0;
  const pedCountBefore = peds.length;

  const seqOcc = startHijackSequence(player, npcCar);
  assert.ok(seqOcc);
  assert.equal(seqOcc.hadDriver, true);

  const occPhases = new Set<string>();
  let sawEjectedVisual = false;
  let ejectedPedId: string | null = null;
  let completedOcc = false;

  for (let i = 0; i < 120; i++) {
    const res = stepHijackSequence(seqOcc, player, npcCar, peds, 0.025, {
      onOwnerEjected: (_v, ped) => {
        ejectedPedId = ped.id;
      },
      onComplete: () => {
        completedOcc = true;
      },
    });
    occPhases.add(seqOcc.phase);
    if (seqOcc.ejectedDriver?.active) sawEjectedVisual = true;
    if (res.done) break;
  }

  assert.equal(completedOcc, true);
  assert.equal(occPhases.has('pull_driver'), true, 'Occupied car must play pull_driver phase');
  assert.equal(occPhases.has('force_door'), false, 'Occupied car does not play locked force_door');
  assert.equal(sawEjectedVisual, true, 'Driver ejection visual must appear during pull_driver');
  assert.ok(ejectedPedId && peds.length === pedCountBefore + 1, 'Ejected owner must spawn as fleeing ped');
  const spawnedOwner = peds.find((p) => p.id === ejectedPedId);
  assert.ok(spawnedOwner && spawnedOwner.state === 'flee');
  assert.ok(player.wantedLevel >= 1, 'Carjacking occupied vehicle must trigger wanted level');
  assert.equal(player.vehicleId, npcCar.id);
});

test('police: crime area stays fixed at incident location, transitions to passive, stops homing, and re-aggros only on visual contact', () => {
  const player = createInitialPlayer();
  const vehicles = createInitialVehicles();
  const peds = createInitialPedestrians().map((p) =>
    p.role === 'police' ? { ...p, lat: 6.101, lng: -75.644 } : p
  );

  // Trigger crime at Parque Principal (0, 0)
  const incidentLL = metersXZToLatLng(0, 0);
  player.lat = incidentLL.lat;
  player.lng = incidentLL.lng;
  triggerCrimeAlert(player, incidentLL.lat, incidentLL.lng, 1, 1);

  assert.equal(player.wantedLevel, 1);
  assert.equal(player.wantedState, 'active');
  assert.ok(player.wantedDispatchLeft >= 2.0, 'Alert must appear before patrols mobilize');
  assert.ok(player.crimeLat !== null && player.crimeLng !== null);
  const fixedCrimeLat = player.crimeLat!;
  const fixedCrimeLng = player.crimeLng!;
  assert.ok(player.crimeRadiusM >= 80);

  // Move player 140m east — crime area must remain fixed at original incident spot!
  const escapedSpot = metersXZToLatLng(140, -36);
  player.lat = escapedSpot.lat;
  player.lng = escapedSpot.lng;

  // Move all police vehicles away from player so no unit has LOS
  for (const v of vehicles) {
    if (v.kind === 'police') {
      const farLL = metersXZToLatLng(-350, -350);
      v.lat = farLL.lat;
      v.lng = farLL.lng;
      v.sirenOn = true;
    }
  }

  let enteredPassive = false;
  for (let i = 0; i < 48; i++) {
    const res = stepPolicePursuitAndEscape(player, vehicles, peds, 0.1);
    if (res.enteredPassive) {
      enteredPassive = true;
      break;
    }
  }
  assert.equal(enteredPassive, true, 'Police must transition to passive after dispatch + out of sight');
  assert.equal(player.wantedState, 'passive');
  assert.equal(player.crimeLat, fixedCrimeLat, 'Crime circle latitude must stay fixed');
  assert.equal(player.crimeLng, fixedCrimeLng, 'Crime circle longitude must stay fixed');

  // In passive mode, police cars must disable sirens and patrol road nodes without magically homing onto player
  stepTrafficAI(vehicles, player, 1.0, 0.05, 1.0);
  const policeVeh = vehicles.find((v) => v.kind === 'police');
  assert.ok(policeVeh);
  assert.equal(policeVeh.sirenOn, false, 'Passive patrol must turn off pursuit sirens');

  // Place player inside crime area edge and put a police car in the crime area facing away -> must NOT spot player
  const checkSpot = metersXZToLatLng(25, -36);
  player.lat = checkSpot.lat;
  player.lng = checkSpot.lng;
  const copPos = metersXZToLatLng(0, -36);
  policeVeh.lat = copPos.lat;
  policeVeh.lng = copPos.lng;
  policeVeh.heading = Math.PI; // Facing west, away from player at x=+25
  assert.equal(
    canPoliceSeePlayer(policeVeh.lat, policeVeh.lng, policeVeh.heading, player, 44, 12),
    false,
    'Police facing away beyond close radius should not spot player'
  );

  // Building occlusion: Catedral sits between x=-60 and x=-45 around z=0; verify occlusion blocks LOS
  const catedral = CALDAS_BUILDINGS.find((b) => b.id === 'bldg-catedral');
  assert.ok(catedral);
  const westOfCat = metersXZToLatLng(catedral.x - catedral.width * 0.6 - 8, catedral.z);
  const eastOfCat = metersXZToLatLng(catedral.x + catedral.width * 0.6 + 8, catedral.z);
  player.lat = eastOfCat.lat;
  player.lng = eastOfCat.lng;
  assert.equal(
    canPoliceSeePlayer(westOfCat.lat, westOfCat.lng, 0, player, 60, 12),
    false,
    'Solid building between patrol and player must block visual detection'
  );

  // Now put player in open street inside crime area and police patrol driving toward player in plain sight -> spottedAgain!
  player.lat = checkSpot.lat;
  player.lng = checkSpot.lng;
  policeVeh.lat = copPos.lat;
  policeVeh.lng = copPos.lng;
  policeVeh.heading = 0; // Facing east directly toward player at +25m
  const reAggro = stepPolicePursuitAndEscape(player, vehicles, peds, 0.05);
  assert.equal(reAggro.spottedAgain, true, 'Police passing through crime area with clear LOS must re-trigger pursuit');
  assert.equal(player.wantedState, 'active');

  // Finally move police far away and let passive cooldown clear completely
  const farAway = metersXZToLatLng(-380, -380);
  policeVeh.lat = farAway.lat;
  policeVeh.lng = farAway.lng;
  player.lat = escapedSpot.lat;
  player.lng = escapedSpot.lng;
  let cleared = false;
  for (let i = 0; i < 120; i++) {
    const r = stepPolicePursuitAndEscape(player, vehicles, peds, 0.1);
    if (r.escaped) {
      cleared = true;
      break;
    }
  }
  assert.equal(cleared, true, 'Alert should clear automatically after passive cooldown');
  assert.equal(player.wantedState, 'none');
  assert.equal(player.wantedLevel, 0);
  assert.equal(player.crimeLat, null);
});

test('police: player reaching vehicle max speed artificially slows pursuing police so escape is possible', () => {
  const policeMax = VEHICLE_SPECS.police.maxSpeed; // 40 m/s
  const taxiMax = VEHICLE_SPECS.taxi.maxSpeed; // 34 m/s
  const chivaMax = VEHICLE_SPECS.chiva.maxSpeed; // 26 m/s

  // At medium/cruising speed (< 84%), police keep full top speed
  assert.equal(computePolicePursuitSpeedCap(policeMax, 20, taxiMax), policeMax);

  // At max speed in Taxi or Chiva, police cap drops measurably below player speed
  const taxiEscapeCap = computePolicePursuitSpeedCap(policeMax, taxiMax, taxiMax);
  assert.ok(
    taxiEscapeCap < taxiMax - 2.5,
    `Expected police cap (${taxiEscapeCap.toFixed(2)}) clearly below taxi max (${taxiMax})`
  );
  const chivaEscapeCap = computePolicePursuitSpeedCap(policeMax, chivaMax, chivaMax);
  assert.ok(
    chivaEscapeCap < chivaMax - 2.0,
    `Expected police cap (${chivaEscapeCap.toFixed(2)}) below chiva max (${chivaMax})`
  );

  // Live simulation check: pursuing police car starting at 39 m/s slows down behind a full-speed taxi
  const player = createInitialPlayer();
  const vehicles = createInitialVehicles().filter((v) => v.id === 'veh-hero-taxi');
  const taxi = vehicles[0];
  assert.ok(taxi);
  const taxiStart = metersXZToLatLng(80, -36);
  taxi.lat = taxiStart.lat;
  taxi.lng = taxiStart.lng;
  taxi.heading = 0;
  taxi.speed = taxi.maxSpeed;
  taxi.occupiedBy = 'player';
  player.vehicleId = taxi.id;
  player.lat = taxi.lat;
  player.lng = taxi.lng;
  player.heading = 0;
  player.speed = taxi.maxSpeed;
  triggerCrimeAlert(player, taxiStart.lat, taxiStart.lng, 1, 1);
  // Skip past initial dispatch and catch-up window to verify sustained top-speed escape cap
  player.wantedDispatchLeft = 0;
  player.policeCatchupLeft = 0;

  const copStart = metersXZToLatLng(20, -36);
  const copSpec = VEHICLE_SPECS.police;
  vehicles.push({
    id: 'veh-cop-speed-test',
    kind: 'police',
    name: copSpec.name,
    lat: copStart.lat,
    lng: copStart.lng,
    heading: 0,
    speed: 39,
    lateralSpeed: 0,
    steerAngle: 0,
    pitchImpulse: 0,
    maxSpeed: copSpec.maxSpeed,
    accel: copSpec.accel,
    turnRate: copSpec.turnRate,
    lengthM: copSpec.lengthM,
    widthM: copSpec.widthM,
    mass: copSpec.mass,
    hp: copSpec.hp,
    maxHp: copSpec.hp,
    frontDamage: 0,
    rearDamage: 0,
    sideDamage: 0,
    smokeTimer: 0,
    color: copSpec.colors[0],
    accentColor: copSpec.accentColor,
    occupiedBy: 'npc',
    sirenOn: true,
    hitFlash: 0,
    aiTargetNodeId: taxi.aiTargetNodeId,
    aiPrevNodeId: taxi.aiPrevNodeId,
    aiWaitTimer: 0,
  });

  const cop = vehicles[1];
  for (let i = 0; i < 30; i++) {
    stepTrafficAI(vehicles, player, 1.0, 0.05, i * 0.05);
  }
  assert.ok(
    cop.speed < taxi.speed - 1.5,
    `Pursuing police (${cop.speed.toFixed(2)} m/s) must drop below full-speed taxi (${taxi.speed} m/s)`
  );
});

test('police: multiple pursuing units split onto separate tactical roles and distinct street routes', () => {
  const player = createInitialPlayer();
  const centerSpot = metersXZToLatLng(10, -36);
  player.lat = centerSpot.lat;
  player.lng = centerSpot.lng;
  player.heading = 0;
  player.speed = 18;
  triggerCrimeAlert(player, centerSpot.lat, centerSpot.lng, 3, 3);
  player.wantedDispatchLeft = 0;

  // Verify tactical target projections spread out around the player
  const directT = getPoliceTacticalTargetXZ('direct', 10, -36, 0, 18);
  const aheadT = getPoliceTacticalTargetXZ('intercept_ahead', 10, -36, 0, 18);
  const leftT = getPoliceTacticalTargetXZ('flank_left', 10, -36, 0, 18);
  const rightT = getPoliceTacticalTargetXZ('flank_right', 10, -36, 0, 18);
  assert.ok(aheadT.x > directT.x + 30, 'Intercept unit projects ahead of player');
  assert.ok(Math.hypot(leftT.x - rightT.x, leftT.z - rightT.z) > 100, 'Left/right flanks project onto opposite sides');

  // Verify penalized A* pathfinder diverges onto an alternate road when primary route edges are penalized
  const startLL = metersXZToLatLng(-180, -36);
  const destLL = metersXZToLatLng(140, -36);
  const baseChain = findPursuitRoadNodeChain(startLL, destLL);
  assert.ok(baseChain.length >= 4);
  const usedEdges = new Map<string, number>();
  const usedNodes = new Map<string, number>();
  for (let i = 0; i < baseChain.length; i++) {
    usedNodes.set(baseChain[i].id, 1);
    if (i + 1 < baseChain.length) {
      const a = baseChain[i].id;
      const b = baseChain[i + 1].id;
      usedEdges.set(a < b ? `${a}__${b}` : `${b}__${a}`, 1);
    }
  }
  const altChain = findPursuitRoadNodeChain(startLL, destLL, usedEdges, usedNodes, 120, 75);
  assert.ok(altChain.length >= 4);
  const baseMid = new Set(baseChain.slice(1, -1).map((n) => n.id));
  const altMid = altChain.slice(1, -1).map((n) => n.id);
  const differentNodes = altMid.filter((id) => !baseMid.has(id));
  assert.ok(
    differentNodes.length >= 1,
    `Second unit route should divert through alternate street nodes, got overlap only`
  );

  // Spawn 3 police vehicles starting from the same general west approach and run stepTrafficAI
  const copSpec = VEHICLE_SPECS.police;
  const cops: Vehicle[] = [0, 1, 2].map((idx) => {
    const ll = metersXZToLatLng(-140 - idx * 8, -36);
    const n = findNearestRoadNodeXZ(-140 - idx * 8, -36, 1);
    return {
      id: `veh-cop-split-${idx}`,
      kind: 'police' as const,
      name: copSpec.name,
      lat: ll.lat,
      lng: ll.lng,
      heading: 0,
      speed: 14,
      lateralSpeed: 0,
      steerAngle: 0,
      pitchImpulse: 0,
      maxSpeed: copSpec.maxSpeed,
      accel: copSpec.accel,
      turnRate: copSpec.turnRate,
      lengthM: copSpec.lengthM,
      widthM: copSpec.widthM,
      mass: copSpec.mass,
      hp: copSpec.hp,
      maxHp: copSpec.hp,
      frontDamage: 0,
      rearDamage: 0,
      sideDamage: 0,
      smokeTimer: 0,
      color: copSpec.colors[0],
      accentColor: copSpec.accentColor,
      occupiedBy: 'npc' as const,
      sirenOn: true,
      hitFlash: 0,
      aiTargetNodeId: n.neighbors[0] ?? n.id,
      aiPrevNodeId: n.id,
      aiWaitTimer: 0,
    };
  });

  stepTrafficAI(cops, player, 1.0, 0.05, 0.1);

  const roles = new Set(cops.map((c) => c.aiPursuitRole));
  assert.equal(roles.size, 3, 'Each active police unit must receive a distinct tactical pursuit role');
  for (const c of cops) {
    assert.ok(c.aiPursuitRouteIds && c.aiPursuitRouteIds.length >= 1, `${c.id} must have an active street route`);
  }
  const routeStrings = new Set(cops.map((c) => (c.aiPursuitRouteIds ?? []).join(',')));
  assert.equal(routeStrings.size, 3, 'All 3 police units must take separate street routes instead of one shared path');
});

test('population & lanes: vehicles spawn/drive in right-hand lane, follow roadClass, and NPCs never stack', () => {
  const player = createInitialPlayer();
  const vehicles = createInitialVehicles();
  const peds = createInitialPedestrians();

  // Verify initial NPCs have zero overlap
  for (let i = 0; i < peds.length; i++) {
    for (let j = i + 1; j < peds.length; j++) {
      const d = haversineMeters(peds[i], peds[j]);
      assert.ok(d >= 1.5, `Initial pedestrians ${i} and ${j} spawned too close (${d.toFixed(2)}m)`);
    }
  }

  // Verify roadClass vehicle selection excludes chiva on narrow service roads (roadClass 4)
  for (let s = 0; s < 50; s++) {
    const k = pickVehicleKindForRoadClass(4, s / 50);
    assert.notEqual(k, 'chiva', 'Narrow service roads must not spawn full-size chivas');
  }

  // Verify right-lane offset & right-lane driving along a straight east-west road segment
  let straightPrev = CALDAS_ROAD_NODES[0];
  let straightTarget = getRoadNodeById(straightPrev.neighbors[0])!;
  for (const n of CALDAS_ROAD_NODES) {
    for (const nbId of n.neighbors) {
      const nb = getRoadNodeById(nbId);
      const seg = nb ? getRoadSegmentBetween(n.id, nb.id) : undefined;
      if (nb && seg && seg.roadClass <= 2 && haversineMeters(n, nb) >= 35) {
        straightPrev = n;
        straightTarget = nb;
        break;
      }
    }
    if (haversineMeters(straightPrev, straightTarget) >= 35) break;
  }

  const seg = getRoadSegmentBetween(straightPrev.id, straightTarget.id);
  const laneOff = getRightLaneOffsetForSegment(seg);
  assert.ok(laneOff >= 1.35 && laneOff <= 2.4);

  const px = lngToX(straightPrev.lng);
  const pz = latToZ(straightPrev.lat);
  const tx = lngToX(straightTarget.lng);
  const tz = latToZ(straightTarget.lat);
  const len = Math.hypot(tx - px, tz - pz) || 1;
  const dirX = (tx - px) / len;
  const dirZ = (tz - pz) / len;
  const rightX = -dirZ;
  const rightZ = dirX;

  const testCar = { ...vehicles.find((v) => v.occupiedBy === 'npc' && v.kind !== 'police')! };
  const startXZ = metersXZToLatLng(px + dirX * 4, pz + dirZ * 4);
  testCar.lat = startXZ.lat;
  testCar.lng = startXZ.lng;
  testCar.heading = Math.atan2(dirZ, dirX);
  testCar.aiPrevNodeId = straightPrev.id;
  testCar.aiTargetNodeId = straightTarget.id;
  testCar.speed = 8;

  // Move player far away so car isn't yielding
  const farPlayer = createInitialPlayer();
  const farLL = metersXZToLatLng(-450, -450);
  farPlayer.lat = farLL.lat;
  farPlayer.lng = farLL.lng;

  for (let i = 0; i < 30; i++) {
    stepTrafficAI([testCar], farPlayer, 1.0, 0.05, 1.0);
  }
  const cx = lngToX(testCar.lng);
  const cz = latToZ(testCar.lat);
  // Signed lateral offset relative to segment centerline along right-hand normal
  const signedLateral = (cx - px) * rightX + (cz - pz) * rightZ;
  assert.ok(
    signedLateral > 0.65,
    `Expected NPC car to steer into the right-hand lane (+normal), got signedLateral=${signedLateral.toFixed(2)}m`
  );

  // Verify outer zones (La Inmaculada & Variante Sur) stream both vehicles and pedestrians with zero overlap
  const highBudgets = computeEffectiveBudgets(getPresetSettings('high'));
  const counter = { vehicle: 100, ped: 100 };
  for (const [zx, zz] of [
    [-340, -300],
    [360, 290],
  ]) {
    const zoneLL = metersXZToLatLng(zx, zz);
    player.lat = zoneLL.lat;
    player.lng = zoneLL.lng;
    syncWorldPopulationBubble(
      player,
      vehicles,
      peds,
      {
        targetNpcVehicles: highBudgets.npcVehicleTarget,
        targetPeds: highBudgets.pedTarget,
        vehicleDespawnDistM: highBudgets.vehicleDespawnDistM,
        vehicleSpawnMinM: highBudgets.vehicleSpawnMinM,
        vehicleSpawnMaxM: highBudgets.vehicleSpawnMaxM,
        pedDespawnDistM: highBudgets.pedDespawnDistM,
        pedSpawnMinM: highBudgets.pedSpawnMinM,
        pedSpawnMaxM: highBudgets.pedSpawnMaxM,
      },
      counter
    );
    const localVehs = vehicles.filter((v) => v.occupiedBy === 'npc' && haversineMeters(v, player) <= highBudgets.vehicleDespawnDistM);
    const localPeds = peds.filter((p) => haversineMeters(p, player) <= highBudgets.pedDespawnDistM);
    assert.ok(localVehs.length >= 6, `Outer zone (${zx},${zz}) must keep streaming vehicles, got ${localVehs.length}`);
    assert.ok(localPeds.length >= 8, `Outer zone (${zx},${zz}) must keep streaming pedestrians, got ${localPeds.length}`);
  }
});

test('pedestrians: solid collision boxes separate NPCs/parked cars, steer around obstacles, and cross on red lights', () => {
  const player = createInitialPlayer();
  const vehicles = createInitialVehicles();
  const parked = vehicles[0];
  const basePeds = createInitialPedestrians();

  // 1. Solid collision box: two overlapping pedestrians and a pedestrian inside a parked car get separated
  const pedA = { ...basePeds[0], id: 'ped-col-a' };
  const pedB = { ...basePeds[1], id: 'ped-col-b' };
  const plazaSpot = metersXZToLatLng(8, -14);
  pedA.lat = plazaSpot.lat;
  pedA.lng = plazaSpot.lng;
  pedB.lat = plazaSpot.lat;
  pedB.lng = plazaSpot.lng;

  const parkedSpot = metersXZToLatLng(-12, -36);
  parked.lat = parkedSpot.lat;
  parked.lng = parkedSpot.lng;
  parked.speed = 0;
  const pedInCar = { ...basePeds[2], id: 'ped-col-car', lat: parkedSpot.lat, lng: parkedSpot.lng };

  resolveCollisions([parked], player, [pedA, pedB, pedInCar], 0.05);
  assert.ok(haversineMeters(pedA, pedB) >= 0.8, 'Solid ped-vs-ped collision box must separate overlapping NPCs');
  assert.ok(haversineMeters(pedInCar, parked) >= 1.2, 'Solid ped-vs-parked-car collision box must push NPC out of car');

  // 2. Obstacle avoidance AI: pedestrian facing Catedral wall steers sideways around it instead of walking straight in
  const catedral = CALDAS_BUILDINGS.find((b) => b.id === 'bldg-catedral')!;
  const nearWall = metersXZToLatLng(catedral.x + catedral.width * 0.5 + 1.0, catedral.z);
  const avoidPed = {
    ...basePeds[3],
    id: 'ped-avoid-test',
    lat: nearWall.lat,
    lng: nearWall.lng,
    heading: Math.PI, // Facing west into Catedral
    targetNodeId: 'plaza',
    speed: 1.8,
  };
  for (let i = 0; i < 6; i++) {
    stepPedestrians([avoidPed], player, [], 0.05, 1.0);
  }
  const postPedDistToWallCenter = Math.hypot(lngToX(avoidPed.lng) - catedral.x, latToZ(avoidPed.lat) - catedral.z);
  assert.ok(
    postPedDistToWallCenter >= catedral.width * 0.45,
    'Obstacle-avoiding pedestrian must stay outside Catedral building footprint'
  );

  // 3. Signalized crosswalk crossing: ped approaches a signalized node when perpendicular traffic has RED light -> crosses street!
  const sigSpec = CALDAS_SIGNALIZED_NODES[0];
  const sigNode = getRoadNodeById(sigSpec.nodeId)!;
  const nbNode = getRoadNodeById(sigNode.neighbors[0])!;
  const seg = getRoadSegmentBetween(sigNode.id, nbNode.id);
  const sx = lngToX(sigNode.lng);
  const sz = latToZ(sigNode.lat);
  const nx = lngToX(nbNode.lng);
  const nz = latToZ(nbNode.lat);
  const sLen = Math.hypot(nx - sx, nz - sz) || 1;
  const dirX = (nx - sx) / sLen;
  const dirZ = (nz - sz) / sLen;
  const roadIsNS = Math.abs(dirZ) >= Math.abs(dirX);

  // Find a timestamp where cars on that street have a RED light
  let redTimeSec = 0;
  for (let t = 0; t < 30; t += 0.5) {
    const st = getSignalStateAt(sigNode.id, t);
    if ((roadIsNS ? st.ns : st.ew) === 'red') {
      redTimeSec = t;
      break;
    }
  }
  const segDx = seg ? seg.bx - seg.ax : nx - sx;
  const segDz = seg ? seg.bz - seg.az : nz - sz;
  const segLen = Math.hypot(segDx, segDz) || 1;
  const segUx = segDx / segLen;
  const segUz = segDz / segLen;
  const swOff = (seg?.widthM ?? 7.6) * 0.5 + 1.38;
  const curbXZ = metersXZToLatLng(sx + (-segUz) * swOff, sz + segUx * swOff);
  const crossPed = {
    ...basePeds[4],
    id: 'ped-cross-1', // charCode '1' % 3 !== 0 -> wants to cross
    lat: curbXZ.lat,
    lng: curbXZ.lng,
    prevNodeId: nbNode.id,
    targetNodeId: sigNode.id,
    sidewalkSide: 1 as const,
    isCrossing: false,
    crossingCooldown: 0,
    waitAtSignal: false,
  };

  stepPedestrians([crossPed], player, [], 0.05, redTimeSec);
  assert.equal(crossPed.isCrossing, true, 'Pedestrian should cross street when traffic signal is RED');
  assert.equal(crossPed.sidewalkSide, -1, 'Crossing should flip target sidewalk side to opposite curb');
});

test('police: delayed dispatch shows alert before mobilizing patrols with initial catch-up speed', () => {
  const player = createInitialPlayer();
  const spot = metersXZToLatLng(10, -36);
  player.lat = spot.lat;
  player.lng = spot.lng;
  player.speed = 32;

  triggerCrimeAlert(player, spot.lat, spot.lng, 1, 1);
  assert.equal(player.wantedState, 'active');
  assert.ok(player.wantedDispatchLeft >= 2.0, 'Alert triggers dispatch delay before patrols spawn');
  assert.ok(player.policeCatchupLeft >= 7.0, 'Patrols receive initial catch-up speed boost window');

  // During dispatch delay, pursuit remains active without entering passive even if no cop sees player
  for (let i = 0; i < 10; i++) {
    const r = stepPolicePursuitAndEscape(player, [], [], 0.15);
    assert.equal(r.enteredPassive, false);
    assert.equal(player.wantedState, 'active');
  }
  assert.ok(player.wantedDispatchLeft > 0.5);

  // Catch-up speed cap exceeds standard policeMaxSpeed so newly deployed patrols can close the gap
  const policeMax = VEHICLE_SPECS.police.maxSpeed;
  const catchupCap = computePolicePursuitSpeedCap(policeMax, 34, 34, true);
  assert.ok(
    catchupCap > policeMax,
    `Catch-up cap (${catchupCap.toFixed(2)}) must exceed standard policeMax (${policeMax}) to start a chase`
  );
});

test('weather: random weighted weather produces longer clear days and substantially less rain', () => {
  const initial = createInitialWeather();
  assert.ok(initial.cycleTimer >= 110, `Initial clear day should last >=110s, got ${initial.cycleTimer}`);
  assert.ok(getWeatherDurationSec('clear', () => 0.5) >= 130);
  assert.ok(getWeatherDurationSec('rain', () => 0.5) < 45);

  // Sample 1000 transitions from 'clear' -> rain+storm should be a clear minority (< 35%) compared to night+fog
  let rainOrStorm = 0;
  for (let i = 0; i < 1000; i++) {
    const picked = pickRandomNextWeather('clear', () => (i + 0.37) / 1000);
    if (picked === 'rain' || picked === 'storm') rainOrStorm++;
  }
  assert.ok(
    rainOrStorm < 320,
    `Expected rain+storm to be minority of transitions from clear, got ${rainOrStorm}/1000`
  );
});

test('surface & vibration: ground surface classifier separates highways, city streets, cobbles, grass, and offroad', () => {
  assert.equal(getSurfaceAtXZ(0, 0), 'cobblestone', 'Parque Principal stone plaza must classify as cobblestone');

  const class0 = CALDAS_ROAD_SEGMENTS.find((s) => s.roadClass === 0 || s.roadClass === 1);
  assert.ok(class0);
  assert.equal(
    getSurfaceAtXZ((class0.ax + class0.bx) * 0.5, (class0.az + class0.bz) * 0.5),
    'asphalt_smooth',
    'Highway / primary avenue must classify as asphalt_smooth'
  );

  const class3 = CALDAS_ROAD_SEGMENTS.find((s) => s.roadClass === 2 || s.roadClass === 3);
  assert.ok(class3);
  const mid3x = (class3.ax + class3.bx) * 0.5;
  const mid3z = (class3.az + class3.bz) * 0.5;
  const mid3Surface = getSurfaceAtXZ(mid3x, mid3z);
  assert.ok(
    mid3Surface === 'asphalt_urban' || mid3Surface === 'asphalt_smooth',
    `Urban street should classify as asphalt_urban (or smoother overlapping primary), got ${mid3Surface}`
  );

  assert.equal(getSurfaceAtXZ(-760, -760), 'offroad', 'Far hillside outside streets must classify as offroad');
});

test('surface & vibration: computeVehicleSurfaceRumble reacts strongly to rough terrain and curb transitions without drifting', () => {
  const stopped = computeVehicleSurfaceRumble({
    surface: 'offroad',
    prevSurface: 'offroad',
    speedMs: 0.2,
    maxSpeedMs: 34,
    lateralSpeedMs: 0,
    handbrake: false,
    vehicleKind: 'taxi',
    distTraveledM: 12,
    suspVel: 0,
  });
  assert.equal(stopped.weakMagnitude, 0);
  assert.equal(stopped.strongMagnitude, 0);

  const smooth = computeVehicleSurfaceRumble({
    surface: 'asphalt_smooth',
    prevSurface: 'asphalt_smooth',
    speedMs: 18,
    maxSpeedMs: 34,
    lateralSpeedMs: 0,
    handbrake: false,
    vehicleKind: 'taxi',
    distTraveledM: 10,
    suspVel: 0,
  });
  const urban = computeVehicleSurfaceRumble({
    surface: 'asphalt_urban',
    prevSurface: 'asphalt_urban',
    speedMs: 18,
    maxSpeedMs: 34,
    lateralSpeedMs: 0,
    handbrake: false,
    vehicleKind: 'taxi',
    distTraveledM: 10,
    suspVel: 0,
  });
  const cobble = computeVehicleSurfaceRumble({
    surface: 'cobblestone',
    prevSurface: 'cobblestone',
    speedMs: 18,
    maxSpeedMs: 34,
    lateralSpeedMs: 0,
    handbrake: false,
    vehicleKind: 'taxi',
    distTraveledM: 10,
    suspVel: 0,
  });
  const offroad = computeVehicleSurfaceRumble({
    surface: 'offroad',
    prevSurface: 'offroad',
    speedMs: 18,
    maxSpeedMs: 34,
    lateralSpeedMs: 0,
    handbrake: false,
    vehicleKind: 'taxi',
    distTraveledM: 10,
    suspVel: 0.8,
  });

  assert.ok(urban.weakMagnitude > smooth.weakMagnitude, 'Urban street must vibrate more than smooth highway');
  assert.ok(cobble.strongMagnitude > urban.strongMagnitude * 2, 'Cobblestone must feel distinctly rougher than asphalt');
  assert.ok(offroad.strongMagnitude > cobble.strongMagnitude, 'Off-road dirt + suspension motion must hit hardest');

  const curb = computeVehicleSurfaceRumble({
    surface: 'cobblestone',
    prevSurface: 'asphalt_urban',
    speedMs: 14,
    maxSpeedMs: 34,
    lateralSpeedMs: 0,
    handbrake: false,
    vehicleKind: 'taxi',
    distTraveledM: 15,
    suspVel: 0,
  });
  assert.equal(curb.curbBump, true, 'Crossing between asphalt and cobblestone must emit curbBump impulse');
  assert.ok(curb.strongMagnitude > cobble.strongMagnitude, 'Curb bump should add a noticeable suspension thud');
});

test('gamepadMenu: spatial 2D grid navigation, repeater timing, and controller hints work across platforms', () => {
  const grid = [
    { x: 0, y: 0, width: 100, height: 40 },    // 0: top-left
    { x: 120, y: 0, width: 100, height: 40 },  // 1: top-right
    { x: 0, y: 60, width: 100, height: 40 },   // 2: bottom-left
    { x: 120, y: 60, width: 100, height: 40 }, // 3: bottom-right
  ];
  assert.equal(selectNextSpatialIndex(grid, 0, 'right'), 1);
  assert.equal(selectNextSpatialIndex(grid, 0, 'down'), 2);
  assert.equal(selectNextSpatialIndex(grid, 3, 'left'), 2);
  assert.equal(selectNextSpatialIndex(grid, 3, 'up'), 1);

  const repeater = createGamepadMenuRepeater();
  const edgeTracker = createGamepadEdgeTracker();
  const readoutStickDown = {
    ...EMPTY_GAMEPAD_READOUT,
    connected: true,
    moveY: 0.85,
  };

  // First stick push emits immediately; holding < 330ms does not spam; holding >= 330ms repeats
  const ev0 = stepGamepadMenuNav(repeater, readoutStickDown, stepGamepadEdges(edgeTracker, readoutStickDown), 1000);
  assert.equal(ev0.dir, 'down');
  const evWait = stepGamepadMenuNav(repeater, readoutStickDown, stepGamepadEdges(edgeTracker, readoutStickDown), 1150);
  assert.equal(evWait.dir, null);
  const evRepeat = stepGamepadMenuNav(repeater, readoutStickDown, stepGamepadEdges(edgeTracker, readoutStickDown), 1350);
  assert.equal(evRepeat.dir, 'down');

  // Switch Pro swaps A/B semantics accurately in menu legends
  const xboxHints = getGamepadMenuHints('xbox');
  const psHints = getGamepadMenuHints('playstation');
  const swHints = getGamepadMenuHints('switch');
  assert.equal(xboxHints.confirm, 'A');
  assert.equal(psHints.confirm, '✕');
  assert.equal(swHints.confirm, 'B');
  assert.equal(swHints.back, 'A');
});
