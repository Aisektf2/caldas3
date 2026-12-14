import { queryStaticCollidersNear } from './geo';
import { normalizeAngle } from './physics';
import type { CameraPreset, StaticCollider } from './types';

export interface ChaseCameraState {
  yaw: number;
  dist: number;
  height: number;
  lookAhead: number;
  lookY: number;
  fov: number;
  smoothTargetY: number;
  lateralOffset: number;
  shoulderOffset: number;
  springDist: number;
  smoothSlopePitch: number;
  initialized: boolean;
}

export interface ChaseCameraInput {
  targetX: number;
  targetY: number;
  targetZ: number;
  heading: number;
  speed: number;
  signedSpeed?: number;
  lateralSpeed: number;
  inVehicle: boolean;
  isMoto: boolean;
  preset: CameraPreset;
  userOrbitOffset: number;
  cameraPitch: number;
  zoomOffset?: number;
  lookBehind?: boolean;
  orbitIdleTime?: number;
  slopePitch?: number;
  draggingLook: boolean;
  trauma: number;
  timeSec: number;
  dt: number;
  groundHeightFn: (x: number, z: number) => number;
  disableWallCollision?: boolean;
}

export interface ChaseCameraOutput {
  camX: number;
  camY: number;
  camZ: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  fov: number;
  rollRad: number;
  effectiveYaw: number;
  nextUserOrbitOffset: number;
}

function expDamp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function createChaseCameraState(initialYaw: number): ChaseCameraState {
  return {
    yaw: initialYaw,
    dist: 5.8,
    height: 2.55,
    lookAhead: 2.2,
    lookY: 1.55,
    fov: 56,
    smoothTargetY: 0,
    lateralOffset: 0,
    shoulderOffset: 0.5,
    springDist: 5.8,
    smoothSlopePitch: 0,
    initialized: false,
  };
}

function intersectSegmentCircle(
  ax: number,
  az: number,
  dx: number,
  dz: number,
  cx: number,
  cz: number,
  r: number
): number {
  const fx = ax - cx;
  const fz = az - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-6) return 1;
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - r * r;
  if (c <= 0) return 1; // Origin inside collider: don't collapse to zero
  const disc = b * b - 4 * a * c;
  if (disc < 0) return 1;
  const sqrtD = Math.sqrt(disc);
  const t = (-b - sqrtD) / (2 * a);
  return t >= 0.05 && t <= 1 ? t : 1;
}

function intersectSegmentBox(
  ax: number,
  az: number,
  dx: number,
  dz: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): number {
  // Ignore if origin already inside box
  if (ax >= minX && ax <= maxX && az >= minZ && az <= maxZ) return 1;

  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-6) {
    if (ax < minX || ax > maxX) return 1;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ax) * inv;
    let t2 = (maxX - ax) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return 1;
  }

  if (Math.abs(dz) < 1e-6) {
    if (az < minZ || az > maxZ) return 1;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - az) * inv;
    let t2 = (maxZ - az) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return 1;
  }

  return tMin >= 0.05 && tMin <= 1 ? tMin : 1;
}

function intersectSegmentPoly(
  ax: number,
  az: number,
  dx: number,
  dz: number,
  pts: ReadonlyArray<readonly [number, number]>
): number {
  let bestT = 1;
  const n = pts.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const p1x = pts[j][0];
    const p1z = pts[j][1];
    const p2x = pts[i][0];
    const p2z = pts[i][1];
    const ex = p2x - p1x;
    const ez = p2z - p1z;
    const denom = dx * ez - dz * ex;
    if (Math.abs(denom) < 1e-6) continue;
    const qpx = p1x - ax;
    const qpz = p1z - az;
    const t = (qpx * ez - qpz * ex) / denom;
    const u = (qpx * dz - qpz * dx) / denom;
    if (t >= 0.05 && t <= bestT && u >= 0 && u <= 1) {
      bestT = t;
    }
  }
  return bestT;
}

function computeColliderHitT(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  rayMinY: number,
  col: StaticCollider,
  groundHeightFn: (x: number, z: number) => number
): number {
  const colHeight = col.height ?? 6.0;
  const colTop = groundHeightFn(col.x, col.z) + colHeight;
  if (rayMinY > colTop) return 1;

  const dx = bx - ax;
  const dz = bz - az;
  const pad = 0.55;

  if (col.kind === 'circle') {
    return intersectSegmentCircle(ax, az, dx, dz, col.x, col.z, col.radius + pad);
  }
  if (col.kind === 'box') {
    return intersectSegmentBox(
      ax,
      az,
      dx,
      dz,
      col.x - col.halfW - pad,
      col.x + col.halfW + pad,
      col.z - col.halfD - pad,
      col.z + col.halfD + pad
    );
  }
  // Quick bounding circle reject for polygon buildings
  const maxR = col.radius + pad + 1.0;
  const segMidX = ax + dx * 0.5;
  const segMidZ = az + dz * 0.5;
  const segHalf = Math.hypot(dx, dz) * 0.5;
  if (Math.hypot(col.x - segMidX, col.z - segMidZ) > maxR + segHalf) {
    return 1;
  }
  return intersectSegmentPoly(ax, az, dx, dz, col.pts);
}

/**
 * Modern PC GTA-style 3rd-person spring-arm chase camera:
 * - Target-anchored polar damping (zero high-speed lag/snap pulses)
 * - Velocity-vector blended follow yaw during drifts
 * - Orbit grace period so manual mouse-look never fights the player immediately
 * - Over-the-shoulder framing on foot, Look-Behind support, wheel zoom, and terrain-slope pitch
 * - Static collider spring-arm pull-in so buildings never block the camera view
 */
export function stepChaseCamera(
  state: ChaseCameraState,
  input: ChaseCameraInput
): ChaseCameraOutput {
  const {
    targetX,
    targetY,
    targetZ,
    heading,
    speed,
    signedSpeed = speed,
    lateralSpeed,
    inVehicle,
    isMoto,
    preset,
    cameraPitch,
    zoomOffset = 0,
    lookBehind = false,
    orbitIdleTime = 2.0,
    slopePitch = 0,
    draggingLook,
    trauma,
    timeSec,
    dt,
    groundHeightFn,
    disableWallCollision = false,
  } = input;

  let nextUserOrbitOffset = input.userOrbitOffset;

  if (!state.initialized) {
    state.yaw = heading;
    state.smoothTargetY = targetY;
    state.springDist = inVehicle ? 7.4 : 4.8;
    state.shoulderOffset = inVehicle ? 0 : 0.52;
    state.initialized = true;
  }

  // Smooth follow yaw: blend heading with actual velocity vector during vehicle drifts
  if (inVehicle) {
    const driftRatio = Math.min(1, Math.max(0, (speed - 3.5) / 14));
    const slipLead =
      signedSpeed >= -1.0
        ? Math.atan2(lateralSpeed, Math.max(2.0, signedSpeed)) * 0.58 * driftRatio
        : 0;
    const desiredFollowYaw = normalizeAngle(heading + slipLead);
    const headingDiff = normalizeAngle(desiredFollowYaw - state.yaw);
    const followRate = signedSpeed < -1.0 ? 3.2 : 6.4;
    state.yaw = normalizeAngle(state.yaw + headingDiff * (1 - Math.exp(-followRate * dt)));

    // Only auto-recenter manual mouse orbit after player stops moving the mouse (~1.35s grace)
    if (!draggingLook && !lookBehind && speed > 1.8 && orbitIdleTime > 1.35) {
      nextUserOrbitOffset *= Math.exp(-2.8 * dt);
    }
  } else {
    if (!draggingLook && !lookBehind && speed > 1.4 && orbitIdleTime > 1.8) {
      const headingDiff = normalizeAngle(heading - state.yaw);
      state.yaw = normalizeAngle(state.yaw + headingDiff * (1 - Math.exp(-1.9 * dt)));
      nextUserOrbitOffset *= Math.exp(-2.0 * dt);
    }
  }

  const clampedZoom = Math.max(-1.8, Math.min(4.2, zoomOffset));
  const speedNorm = Math.min(1, Math.max(0, speed / 38));

  let desiredDist = inVehicle
    ? (isMoto ? 5.3 : 7.1) + speedNorm * (isMoto ? 1.5 : 2.1) + clampedZoom
    : 4.5 + clampedZoom * 0.65;
  let desiredH = inVehicle ? (isMoto ? 2.25 : 2.75) : 2.15;
  let desiredLookAhead = inVehicle ? 6.4 + speedNorm * 3.0 : 2.6;
  let desiredLookY = inVehicle ? (isMoto ? 1.25 : 1.38) : 1.52;
  let desiredFov = inVehicle ? 58 + speedNorm * 16 : 56;
  let desiredShoulder = !inVehicle ? 0.52 : 0;

  if (preset === 'far') {
    desiredDist = (inVehicle ? (isMoto ? 9.5 : 12.0) + speedNorm * 2.6 : 8.2) + clampedZoom;
    desiredH = inVehicle ? 4.8 : 3.7;
    desiredLookAhead = inVehicle ? 8.4 : 3.4;
    desiredShoulder = !inVehicle ? 0.35 : 0;
  } else if (preset === 'hood') {
    desiredDist = inVehicle ? (isMoto ? -0.1 : -0.35) : 2.2;
    desiredH = inVehicle ? (isMoto ? 1.48 : 1.62) : 1.88;
    desiredLookAhead = inVehicle ? 15.0 : 5.0;
    desiredLookY = inVehicle ? 1.32 : 1.62;
    desiredFov = inVehicle ? 65 + speedNorm * 14 : 58;
    desiredShoulder = 0;
  }

  if (lookBehind) {
    desiredLookAhead = 1.6;
    desiredShoulder = 0;
    if (preset === 'hood') {
      desiredDist = inVehicle ? 4.8 : 3.8;
      desiredH = 2.2;
    }
  }

  state.dist = expDamp(state.dist, desiredDist, 6.5, dt);
  state.height = expDamp(state.height, desiredH, 7.5, dt);
  state.lookAhead = expDamp(state.lookAhead, desiredLookAhead, 7.5, dt);
  state.lookY = expDamp(state.lookY, desiredLookY, 8.0, dt);
  state.fov = expDamp(state.fov, desiredFov, 6.0, dt);
  state.shoulderOffset = expDamp(state.shoulderOffset, desiredShoulder, 9.0, dt);
  state.smoothSlopePitch = expDamp(state.smoothSlopePitch, slopePitch, 5.5, dt);

  // Gentle vertical terrain smoothing bounded within 0.75m of ground
  state.smoothTargetY = expDamp(state.smoothTargetY, targetY, 14.0, dt);
  if (Math.abs(state.smoothTargetY - targetY) > 0.75) {
    state.smoothTargetY = targetY + Math.sign(state.smoothTargetY - targetY) * 0.75;
  }

  // Subtle lateral drift lag so the car slides slightly inside the frame during corners
  const desiredLat =
    inVehicle && preset !== 'hood' && !lookBehind
      ? Math.max(-0.95, Math.min(0.95, lateralSpeed * 0.085))
      : 0;
  state.lateralOffset = expDamp(state.lateralOffset, desiredLat, 6.5, dt);

  const effectiveYaw = normalizeAngle(
    state.yaw + nextUserOrbitOffset + (lookBehind ? Math.PI : 0)
  );
  const fwdX = Math.cos(effectiveYaw);
  const fwdZ = Math.sin(effectiveYaw);
  const rightX = -fwdZ;
  const rightZ = fwdX;

  // Slope pitch compensation keeps uphill/downhill Caldas roads comfortably framed
  const slopePitchComp = inVehicle && preset !== 'hood' ? -state.smoothSlopePitch * 0.5 : 0;
  const pitchExtraY =
    Math.sin(cameraPitch - 0.24 + slopePitchComp) * Math.max(0, state.dist) * 0.88;

  // Deterministic trauma shake (zero jitter when trauma === 0)
  const shakeMag = trauma > 0.001 ? trauma * trauma * 0.45 : 0;
  const shakeX = shakeMag > 0 ? Math.sin(timeSec * 47.3) * shakeMag : 0;
  const shakeY = shakeMag > 0 ? Math.cos(timeSec * 53.1) * shakeMag * 0.75 : 0;
  const shakeZ = shakeMag > 0 ? Math.sin(timeSec * 41.7 + 1.4) * shakeMag : 0;
  const rollRad = shakeMag > 0 ? Math.sin(timeSec * 39.1 + 0.7) * shakeMag * 0.14 : 0;

  const sideOffset = state.lateralOffset + state.shoulderOffset;

  // Raycast spring-arm pull-in against real Caldas building colliders
  let targetSpringDist = state.dist;
  if (!disableWallCollision && preset !== 'hood' && state.dist > 0.8) {
    const rawCamX = targetX - fwdX * state.dist + rightX * sideOffset;
    const rawCamZ = targetZ - fwdZ * state.dist + rightZ * sideOffset;
    const pivotY = state.smoothTargetY + 1.35;
    const rawCamY = state.smoothTargetY + state.height + pitchExtraY;
    const rayMinY = Math.min(pivotY, rawCamY);

    const midX = (targetX + rawCamX) * 0.5;
    const midZ = (targetZ + rawCamZ) * 0.5;
    const halfSpan = Math.hypot(rawCamX - targetX, rawCamZ - targetZ) * 0.5;
    const nearbyCols = queryStaticCollidersNear(midX, midZ, halfSpan + 2.5);

    let minT = 1.0;
    for (let i = 0; i < nearbyCols.length; i++) {
      const t = computeColliderHitT(
        targetX,
        targetZ,
        rawCamX,
        rawCamZ,
        rayMinY,
        nearbyCols[i],
        groundHeightFn
      );
      if (t < minT) {
        minT = t;
      }
    }

    if (minT < 1.0) {
      const pullMargin = 0.55 / Math.max(0.5, state.dist);
      const safeT = Math.max(0.22, minT - pullMargin);
      targetSpringDist = Math.max(1.35, state.dist * safeT);
    }
  }

  // Asymmetric spring arm: fast pull-in on obstruction, smooth glide back out
  if (targetSpringDist < state.springDist) {
    state.springDist = expDamp(state.springDist, targetSpringDist, 24.0, dt);
  } else {
    state.springDist = expDamp(state.springDist, targetSpringDist, 6.5, dt);
  }

  const usedDist = preset === 'hood' ? state.dist : state.springDist;

  const camX = targetX - fwdX * usedDist + rightX * sideOffset + shakeX;
  const camZ = targetZ - fwdZ * usedDist + rightZ * sideOffset + shakeZ;
  const groundUnderCam = groundHeightFn(camX, camZ);
  const camY = Math.max(
    groundUnderCam + 0.9,
    state.smoothTargetY + state.height + pitchExtraY + shakeY
  );

  const lookSideOffset = !inVehicle && preset === 'chase' && !lookBehind ? state.shoulderOffset * 0.65 : 0;
  const lookX = targetX + fwdX * state.lookAhead + rightX * lookSideOffset;
  const lookY = state.smoothTargetY + state.lookY;
  const lookZ = targetZ + fwdZ * state.lookAhead + rightZ * lookSideOffset;

  return {
    camX,
    camY,
    camZ,
    lookX,
    lookY,
    lookZ,
    fov: state.fov,
    rollRad,
    effectiveYaw,
    nextUserOrbitOffset,
  };
}
