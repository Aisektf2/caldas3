import type { GamepadProfile } from './gamepad';

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type WeatherType = 'clear' | 'rain' | 'storm' | 'fog' | 'night';

export type CameraPreset = 'chase' | 'far' | 'hood';

export type VehicleKind = 'taxi' | 'sedan' | 'suv' | 'police' | 'chiva' | 'moto';

export type DrivingSurface =
  | 'asphalt_smooth'
  | 'asphalt_urban'
  | 'asphalt_rough'
  | 'cobblestone'
  | 'grass'
  | 'offroad';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface UrbanBounds {
  north: number;
  south: number;
  west: number;
  east: number;
}

export interface RoadNode {
  id: string;
  lat: number;
  lng: number;
  neighbors: string[];
  roadName: string;
  isMain?: boolean;
}

export interface RoadSegment {
  id: string;
  aId: string;
  bId: string;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  widthM: number;
  roadClass: number; // 0=trunk, 1=primary/secondary, 2=tertiary, 3=residential, 4=service, 5=pedestrian
  isMain: boolean;
  roadName: string;
}

export type BuildingStyle = 'colonial' | 'brick' | 'modern' | 'church' | 'kiosk' | 'industrial' | 'hospital';

export interface BuildingFootprint {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  floors: number;
  rotationY: number;
  style: BuildingStyle;
  wallColor: string;
  roofColor: string;
  accentColor: string;
  name?: string;
  polygon?: ReadonlyArray<readonly [number, number]>;
}

export type StaticCollider =
  | {
      kind: 'box';
      id: string;
      x: number;
      z: number;
      halfW: number;
      halfD: number;
      height?: number;
    }
  | {
      kind: 'circle';
      id: string;
      x: number;
      z: number;
      radius: number;
      height?: number;
    }
  | {
      kind: 'poly';
      id: string;
      x: number;
      z: number;
      radius: number;
      pts: ReadonlyArray<readonly [number, number]>;
      height?: number;
    };

export interface CaldasPlace {
  id: string;
  name: string;
  lat: number;
  lng: number;
  address: string;
  category: string;
}

export type WantedState = 'none' | 'active' | 'passive';

export interface PlayerState {
  lat: number;
  lng: number;
  heading: number;
  speed: number;
  hp: number;
  maxHp: number;
  stamina: number;
  cash: number;
  wantedLevel: number;
  wantedState: WantedState;
  wantedTimer: number;
  wantedEscaping: boolean;
  wantedEvadeProgress: number;
  wantedCooldownLeft: number;
  wantedSightLostTimer: number;
  wantedDispatchLeft: number;
  policeCatchupLeft: number;
  crimeLat: number | null;
  crimeLng: number | null;
  crimeRadiusM: number;
  bustedProgress: number;
  vehicleId: string | null;
  walkPhase: number;
  hitFlash: number;
  verticalY?: number;
  verticalVel?: number;
}

export interface Vehicle {
  id: string;
  kind: VehicleKind;
  name: string;
  lat: number;
  lng: number;
  heading: number;
  speed: number;
  lateralSpeed: number;
  steerAngle: number;
  pitchImpulse: number;
  rollAngle?: number;
  suspOffset?: number;
  suspVel?: number;
  braking?: boolean;
  reversing?: boolean;
  handbraking?: boolean;
  gear?: number;
  rpmNorm?: number;
  maxSpeed: number;
  accel: number;
  turnRate: number;
  lengthM: number;
  widthM: number;
  mass: number;
  hp: number;
  maxHp: number;
  frontDamage: number;
  rearDamage: number;
  sideDamage: number;
  smokeTimer: number;
  color: string;
  accentColor: string;
  occupiedBy: 'none' | 'npc' | 'player';
  sirenOn: boolean;
  hitFlash: number;
  doorOpenAngle?: number;
  aiTargetNodeId: string;
  aiPrevNodeId: string;
  aiWaitTimer: number;
  aiPursuitRole?: 'direct' | 'intercept_ahead' | 'flank_left' | 'flank_right' | 'rear_left' | 'rear_right';
  aiPursuitRouteIds?: string[];
  aiPursuitRouteTimer?: number;
}

export interface Pedestrian {
  id: string;
  lat: number;
  lng: number;
  heading: number;
  speed: number;
  shirtColor: string;
  hairColor: string;
  role: 'citizen' | 'vendor' | 'police';
  state: 'walk' | 'flee' | 'ko';
  koTimer: number;
  walkPhase: number;
  hitFlash: number;
  targetNodeId: string;
  prevNodeId?: string;
  sidewalkSide?: 1 | -1;
  isCrossing?: boolean;
  crossingCooldown?: number;
  waitAtSignal?: boolean;
  dialogueText: string | null;
  dialogueTimer: number;
}

export interface SideMission {
  id: string;
  title: string;
  pickupName: string;
  targetName: string;
  pickupLat: number;
  pickupLng: number;
  targetLat: number;
  targetLng: number;
  rewardCash: number;
  timeLimitSec: number;
  timeLeftSec: number;
  status: 'available' | 'active' | 'completed';
  stage: 'to_pickup' | 'to_target';
  routePath: LatLng[];
}

export interface CustomWaypoint {
  lat: number;
  lng: number;
  label: string;
  routePath: LatLng[];
}

export interface WeatherState {
  current: WeatherType;
  next: WeatherType;
  blend: number;
  cycleTimer: number;
  lightningFlash: number;
  nextLightningDelay: number;
}

export interface InputSnapshot {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  analogMoveX?: number;
  analogMoveY?: number;
  sprintOrBrake: boolean;
  sprint?: boolean;
  handbrake?: boolean;
  jumpJustPressed?: boolean;
  interactJustPressed: boolean;
  honkJustPressed: boolean;
  missionJustPressed: boolean;
}

export interface VehicleBannerInfo {
  name: string;
  kind: VehicleKind;
  color: string;
  accentColor: string;
  maxSpeedKmh: number;
}

export interface ZoneBannerInfo {
  title: string;
  altitudeM: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  hp: number;
  maxHp: number;
  stamina: number;
  cash: number;
  wantedLevel: number;
  wantedState: WantedState;
  wantedDispatching?: boolean;
  wantedEscaping: boolean;
  wantedEvadeProgress: number;
  wantedCooldownLeft: number;
  bustedProgress: number;
  speedKmh: number;
  inVehicle: boolean;
  vehicleName: string;
  vehicleHp: number;
  vehicleMaxHp: number;
  vehicleGear?: number;
  vehicleRpmNorm?: number;
  vehicleBraking?: boolean;
  vehicleHandbraking?: boolean;
  vehicleDrifting?: boolean;
  gamepadConnected?: boolean;
  gamepadProfile?: GamepadProfile;
  gamepadLabel?: string;
  nearbyVehicleName: string | null;
  nearbyMissionTitle: string | null;
  activeMission: {
    title: string;
    objectiveText: string;
    timeLeftSec: number;
    distanceM: number;
    rewardCash: number;
  } | null;
  customWaypoint: {
    label: string;
    distanceM: number;
  } | null;
  availableMissionsCount: number;
  completedMissionsCount: number;
  stolenVehiclesCount: number;
  weather: WeatherType;
  weatherLabel: string;
  sectorName: string;
  roadName: string;
  altitudeM: number;
  mapType: 'hybrid';
  cameraMode: CameraPreset;
  muted: boolean;
  placesLoadedCount: number;
  elapsedSec: number;
  endReason: 'wasted' | 'busted' | null;
  toastText: string | null;
  vehicleBanner: VehicleBannerInfo | null;
  zoneBanner: ZoneBannerInfo | null;
}
