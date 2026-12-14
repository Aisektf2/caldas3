import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Vehicle, VehicleKind } from '../game/types';

export interface VehicleRig {
  kind: VehicleKind;
  root: THREE.Group;
  chassisPivot: THREE.Group;
  lod0Group: THREE.Group;
  lod1Group: THREE.Group;
  shadowMesh: THREE.Mesh;
  shadowCasts: THREE.Object3D[];
  driverSeatAnchor: THREE.Group;
  driverDoorPivot: THREE.Group | null;
  npcDriverSilhouette: THREE.Group;
  steeringWheel: THREE.Object3D | null;
  hoodMesh: THREE.Mesh | null;
  wheels: THREE.Object3D[];
  frontSteerPivots: THREE.Group[];
  wheelRadius: number;
  bodyMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshStandardMaterial;
  headlightLenses: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshStandardMaterial;
  headlightBeams: THREE.Mesh[];
  sirenRedMat: THREE.MeshStandardMaterial | null;
  sirenBlueMat: THREE.MeshStandardMaterial | null;
  baseColor: THREE.Color;
  lastDamageKey: number;
  lastEmissiveState: number;
  lastTaillightState: number;
  lastLod: 0 | 1;
  lastCastShadow: boolean;
}

export interface CharacterRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  lod1Group: THREE.Group;
  shadowMesh: THREE.Mesh;
  shadowCasts: THREE.Object3D[];
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  shirtMat: THREE.MeshStandardMaterial;
  lastEmissiveActive: boolean;
  lastLod: 0 | 1;
  lastCastShadow: boolean;
}

interface MergedCarTemplate {
  bodyGeo: THREE.BufferGeometry;
  darkTrimGeo: THREE.BufferGeometry;
  chromeGeo: THREE.BufferGeometry;
  interiorGeo: THREE.BufferGeometry;
  seatGeo: THREE.BufferGeometry;
  glassGeo: THREE.BufferGeometry;
  headlightGeo: THREE.BufferGeometry;
  taillightGeo: THREE.BufferGeometry;
  doorBodyGeo: THREE.BufferGeometry;
  doorTrimGeo: THREE.BufferGeometry;
  doorGlassGeo: THREE.BufferGeometry;
  doorBandGeo: THREE.BufferGeometry | null;
  doorHingePos: [number, number, number];
  extraTireGeo: THREE.BufferGeometry | null;
  extraSignGeo: THREE.BufferGeometry | null;
  extraBandGeo: THREE.BufferGeometry | null;
  sirenRedGeo: THREE.BufferGeometry | null;
  sirenBlueGeo: THREE.BufferGeometry | null;
  driverSeatPos: [number, number, number];
  steeringWheelPos: [number, number, number];
  axleX: number;
  trackZ: number;
  wheelRadius: number;
}

interface MergedMotoTemplate {
  bodyGeo: THREE.BufferGeometry;
  darkTrimGeo: THREE.BufferGeometry;
  chromeGeo: THREE.BufferGeometry;
  seatGeo: THREE.BufferGeometry;
  taillightGeo: THREE.BufferGeometry;
  forkBodyGeo: THREE.BufferGeometry;
  forkChromeGeo: THREE.BufferGeometry;
  forkHeadlightGeo: THREE.BufferGeometry;
}

interface SharedAssets {
  shadowTex: THREE.CanvasTexture;
  shadowGeo: THREE.PlaneGeometry;
  shadowMat: THREE.MeshBasicMaterial;
  tireGeo: THREE.CylinderGeometry;
  rimGeo: THREE.CylinderGeometry;
  motoTireGeo: THREE.CylinderGeometry;
  motoRimGeo: THREE.CylinderGeometry;
  swRimGeo: THREE.TorusGeometry;
  swSpokeGeo: THREE.BoxGeometry;
  tireMat: THREE.MeshStandardMaterial;
  rimMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  darkTrimMat: THREE.MeshStandardMaterial;
  interiorMat: THREE.MeshStandardMaterial;
  seatMat: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshStandardMaterial;
  taxiSignMat: THREE.MeshStandardMaterial;
  npcDriverMatDefault: THREE.MeshStandardMaterial;
  npcDriverMatPolice: THREE.MeshStandardMaterial;
  pedPantsMat: THREE.MeshStandardMaterial;
  pedShoeMat: THREE.MeshStandardMaterial;
  pedSkinMat: THREE.MeshStandardMaterial;
  pedCapMat: THREE.MeshStandardMaterial;
  pedBackpackMat: THREE.MeshStandardMaterial;
  pedVestMat: THREE.MeshStandardMaterial;
  pedHairMats: Map<string, THREE.MeshStandardMaterial>;
  accentMats: Map<string, THREE.MeshStandardMaterial>;
  pedHeadGeo: THREE.SphereGeometry;
  pedTorsoGeo: THREE.BoxGeometry;
  pedLegGeo: THREE.BoxGeometry;
  pedArmGeo: THREE.BoxGeometry;
  pedShoeGeo: THREE.BoxGeometry;
  pedHandGeo: THREE.SphereGeometry;
  pedBackpackGeo: THREE.BoxGeometry;
  pedVestGeo: THREE.BoxGeometry;
  pedCapGeo: THREE.CylinderGeometry;
  pedVisorGeo: THREE.BoxGeometry;
  pedHairGeo: THREE.SphereGeometry;
  pedLod1BodyGeo: THREE.BoxGeometry;
  pedLod1HeadGeo: THREE.BoxGeometry;
  driverTorsoGeo: THREE.BoxGeometry;
  driverHairGeo: THREE.SphereGeometry;
  motoTemplate: MergedMotoTemplate;
  carTemplates: Map<string, MergedCarTemplate>;
  carLod1Bodies: Map<string, THREE.BufferGeometry>;
  carLod1Trims: Map<string, THREE.BufferGeometry>;
  motoLod1Body: THREE.BufferGeometry;
  motoLod1Trim: THREE.BufferGeometry;
}

let cachedAssets: SharedAssets | null = null;

function makeExtrudedProfileBand(
  pts: Array<[number, number]>,
  zMin: number,
  zMax: number,
  bevelSize = 0.06
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();

  const span = Math.max(0.08, zMax - zMin);
  const effBevel = Math.min(bevelSize, span * 0.35);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, span - effBevel * 2),
    bevelEnabled: true,
    bevelThickness: effBevel,
    bevelSize: effBevel,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.translate(0, 0, zMin + effBevel);
  return geo;
}

/**
 * Normalizes and merges an array of positioned BufferGeometries into a single draw-call geometry.
 */
function mergeNormalized(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const ready: THREE.BufferGeometry[] = [];
  for (const raw of geos) {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    // Strip any mismatched extra attributes so mergeGeometries never fails
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }
    ready.push(g);
    raw.dispose();
  }
  const merged = mergeGeometries(ready, false);
  for (const g of ready) g.dispose();
  return merged;
}

const _tmpMat4 = new THREE.Matrix4();
const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpScale = new THREE.Vector3(1, 1, 1);

function placed(
  geo: THREE.BufferGeometry,
  px: number,
  py: number,
  pz: number,
  rx = 0,
  ry = 0,
  rz = 0,
  order: THREE.EulerOrder = 'XYZ',
  sx = 1,
  sy = 1,
  sz = 1
): THREE.BufferGeometry {
  _tmpPos.set(px, py, pz);
  _tmpEuler.set(rx, ry, rz, order);
  _tmpQuat.setFromEuler(_tmpEuler);
  _tmpScale.set(sx, sy, sz);
  _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
  geo.applyMatrix4(_tmpMat4);
  return geo;
}

function buildMotoTemplate(): MergedMotoTemplate {
  const bodyParts = [
    placed(new THREE.BoxGeometry(0.64, 0.28, 0.38), 0.26, 0.8, 0, 0, 0, -0.14),
    placed(new THREE.BoxGeometry(0.55, 0.12, 0.22), -0.76, 0.68, 0, 0, 0, 0.18),
  ];

  const darkTrimParts = [placed(new THREE.BoxGeometry(1.36, 0.34, 0.28), 0, 0.5, 0)];

  const chromeParts = [
    placed(new THREE.BoxGeometry(0.45, 0.28, 0.34), 0.05, 0.42, 0),
    placed(new THREE.CylinderGeometry(0.025, 0.025, 0.62, 6), -0.14, 0.34, 0, Math.PI / 2, 0, 0),
    placed(new THREE.CylinderGeometry(0.055, 0.068, 0.94, 8), -0.46, 0.34, 0.2, 0, 0, Math.PI / 2),
  ];

  const seatGeo = placed(new THREE.BoxGeometry(0.72, 0.14, 0.3), -0.34, 0.73, 0, 0, 0, 0.08);
  const taillightGeo = placed(new THREE.BoxGeometry(0.08, 0.11, 0.18), -1.02, 0.72, 0);

  const forkBodyParts = [
    placed(new THREE.BoxGeometry(0.42, 0.08, 0.18), 0.02, 0.34, 0),
    placed(new THREE.BoxGeometry(0.24, 0.26, 0.3), -0.04, 0.56, 0, 0, 0, -0.25),
  ];

  const forkChromeParts = [
    placed(new THREE.CylinderGeometry(0.032, 0.032, 0.76, 8), -0.09, 0.36, -0.11, 0, 0, 0.32),
    placed(new THREE.CylinderGeometry(0.032, 0.032, 0.76, 8), -0.09, 0.36, 0.11, 0, 0, 0.32),
    placed(new THREE.CylinderGeometry(0.026, 0.026, 0.78, 8), -0.28, 0.72, 0, Math.PI / 2, 0, 0),
  ];

  const forkHeadlightGeo = placed(new THREE.SphereGeometry(0.11, 10, 8), 0.08, 0.54, 0);

  return {
    bodyGeo: mergeNormalized(bodyParts),
    darkTrimGeo: mergeNormalized(darkTrimParts),
    chromeGeo: mergeNormalized(chromeParts),
    seatGeo: mergeNormalized([seatGeo]),
    taillightGeo: mergeNormalized([taillightGeo]),
    forkBodyGeo: mergeNormalized(forkBodyParts),
    forkChromeGeo: mergeNormalized(forkChromeParts),
    forkHeadlightGeo: mergeNormalized([forkHeadlightGeo]),
  };
}

function buildCarTemplate(
  kind: VehicleKind,
  lengthM: number,
  widthM: number,
  tireGeo: THREE.CylinderGeometry
): MergedCarTemplate {
  const isChiva = kind === 'chiva';
  const isSuv = kind === 'suv';
  const wheelRadius = isChiva ? 0.44 : isSuv ? 0.41 : 0.36;

  const hullWidth = isChiva ? 2.26 : isSuv ? 1.94 : 1.78;
  const halfHull = hullWidth * 0.5;
  const bevel = isChiva ? 0.065 : isSuv ? 0.06 : 0.055;
  const botY = isChiva ? 0.44 : isSuv ? 0.36 : 0.28;
  const sillY = isChiva ? 0.58 : isSuv ? 0.50 : 0.42;
  const beltY = isChiva ? 1.44 : isSuv ? 1.12 : 0.96;
  const roofY = isChiva ? 2.48 : isSuv ? 1.86 : 1.64;
  const cabBackX = isChiva ? -3.32 : isSuv ? -2.02 : -1.26;
  const cabFrontX = isChiva ? 3.28 : isSuv ? 1.14 : 1.06;
  const roofBackX = isChiva ? -3.28 : isSuv ? -1.84 : -0.84;
  const roofFrontX = isChiva ? 3.06 : isSuv ? 0.64 : 0.5;
  const cabW = isChiva ? 2.18 : isSuv ? 1.76 : 1.62;
  const halfCabW = cabW * 0.5;

  const doorRearX = isChiva ? 1.56 : isSuv ? -0.26 : -0.24;
  const doorFrontX = isChiva ? 2.86 : isSuv ? 0.80 : 0.74;
  const doorLen = doorFrontX - doorRearX;
  const doorThick = 0.11;
  const doorHingeZ = -(halfHull - doorThick * 0.5);
  const doorHingePos: [number, number, number] = [doorFrontX, 0, doorHingeZ];

  const mainProfile: Array<[number, number]> = isChiva
    ? [
        [-3.45, 0.44],
        [-3.42, 1.44],
        [3.35, 1.44],
        [3.48, 0.65],
        [3.35, 0.44],
      ]
    : isSuv
    ? [
        [-2.25, 0.36],
        [-2.2, 1.12],
        [1.26, 1.12],
        [2.2, 1.02],
        [2.3, 0.44],
        [2.15, 0.36],
      ]
    : [
        [-2.12, 0.28],
        [-2.08, 0.92],
        [-1.34, 0.96],
        [1.18, 0.96],
        [2.05, 0.84],
        [2.16, 0.42],
        [2.05, 0.28],
      ];

  const rearClipProfile: Array<[number, number]> = isChiva
    ? [
        [-3.45, 0.44],
        [-3.42, 1.44],
        [doorRearX, 1.44],
        [doorRearX, 0.44],
      ]
    : isSuv
    ? [
        [-2.25, 0.36],
        [-2.2, 1.12],
        [doorRearX, 1.12],
        [doorRearX, 0.36],
      ]
    : [
        [-2.12, 0.28],
        [-2.08, 0.92],
        [-1.34, 0.96],
        [doorRearX, 0.96],
        [doorRearX, 0.28],
      ];

  const frontClipProfile: Array<[number, number]> = isChiva
    ? [
        [doorFrontX, 0.44],
        [doorFrontX, 1.44],
        [3.35, 1.44],
        [3.48, 0.65],
        [3.35, 0.44],
      ]
    : isSuv
    ? [
        [doorFrontX, 0.36],
        [doorFrontX, 1.12],
        [1.26, 1.12],
        [2.2, 1.02],
        [2.3, 0.44],
        [2.15, 0.36],
      ]
    : [
        [doorFrontX, 0.28],
        [doorFrontX, 0.96],
        [1.18, 0.96],
        [2.05, 0.84],
        [2.16, 0.42],
        [2.05, 0.28],
      ];

  const sillProfile: Array<[number, number]> = [
    [doorRearX - 0.02, botY],
    [doorRearX - 0.02, sillY],
    [doorFrontX + 0.02, sillY],
    [doorFrontX + 0.02, botY],
  ];

  // Passenger-side cabin wall + center console tunnel (-Z doorway stays open for driver door & interior)
  const tunnelZ = -0.14;
  const passengerDoorWallProfile: Array<[number, number]> = [
    [doorRearX - 0.04, sillY - 0.02],
    [doorRearX - 0.04, beltY],
    [doorFrontX + 0.04, beltY],
    [doorFrontX + 0.04, sillY - 0.02],
  ];

  // Front clip, rear clip, and floor sill span the full width continuously so hood/trunk/bumpers have zero center seam
  const bodyParts: THREE.BufferGeometry[] = [
    makeExtrudedProfileBand(rearClipProfile, -halfHull, halfHull, bevel),
    makeExtrudedProfileBand(frontClipProfile, -halfHull, halfHull, bevel),
    makeExtrudedProfileBand(sillProfile, -halfHull, halfHull, bevel * 0.7),
    makeExtrudedProfileBand(passengerDoorWallProfile, tunnelZ, halfHull, bevel * 0.8),
  ];

  const halfL = lengthM * 0.5;
  const halfW = widthM * 0.5;

  const driverSeatPos: [number, number, number] = isChiva
    ? [2.25, 1.24, -0.58]
    : isSuv
    ? [-0.08, 0.72, -0.38]
    : [-0.14, 0.56, -0.36];

  const steeringWheelPos: [number, number, number] = [
    driverSeatPos[0] + 0.44,
    beltY + 0.06,
    driverSeatPos[2],
  ];

  const roofLen = roofFrontX - roofBackX;
  const roofCenterX = (roofFrontX + roofBackX) * 0.5;
  bodyParts.push(placed(new THREE.BoxGeometry(roofLen, 0.09, cabW - 0.06), roofCenterX, roofY, 0));

  const addPillarPart = (x0: number, y0: number, x1: number, y1: number, z: number, thickness = 0.085) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    bodyParts.push(
      placed(
        new THREE.BoxGeometry(thickness, len, thickness),
        (x0 + x1) * 0.5,
        (y0 + y1) * 0.5,
        z,
        0,
        0,
        -Math.atan2(dx, dy)
      )
    );
  };

  for (const side of [-1, 1]) {
    const pz = side * (halfCabW - 0.06);
    addPillarPart(cabFrontX - 0.04, beltY, roofFrontX - 0.04, roofY, pz, 0.085);
    if (isChiva) {
      for (const bx of [-1.8, -0.3, 1.2]) {
        addPillarPart(bx, beltY, bx, roofY, pz, 0.09);
      }
    } else {
      addPillarPart(roofCenterX - 0.06, beltY, roofCenterX - 0.06, roofY, pz, 0.075);
    }
    addPillarPart(cabBackX + 0.04, beltY, roofBackX + 0.04, roofY, pz, 0.095);
  }

  // Passenger (+Z) side mirror stays fixed on body; driver (-Z) mirror rides on the hinged door
  if (!isChiva) {
    bodyParts.push(placed(new THREE.BoxGeometry(0.14, 0.1, 0.18), 0.68, beltY + 0.06, halfW + 0.04));
  }

  // 2. Interior dashboard + dark cabin floor & doorway jamb liner -> 1 draw call
  const interiorGeo = mergeNormalized([
    placed(new THREE.BoxGeometry(0.45, 0.24, cabW - 0.14), cabFrontX - 0.34, beltY - 0.04, 0),
    placed(
      new THREE.BoxGeometry(doorLen + 0.08, 0.06, halfHull - 0.16),
      (doorFrontX + doorRearX) * 0.5,
      sillY + 0.01,
      -(halfHull + 0.12) * 0.5
    ),
    placed(
      new THREE.BoxGeometry(0.05, beltY - sillY, 0.16),
      doorRearX,
      (beltY + sillY) * 0.5,
      -(halfHull - 0.12)
    ),
    placed(
      new THREE.BoxGeometry(0.05, beltY - sillY, 0.16),
      doorFrontX,
      (beltY + sillY) * 0.5,
      -(halfHull - 0.12)
    ),
  ]);

  // 3. Front seats + headrests -> 1 draw call
  const seatParts: THREE.BufferGeometry[] = [];
  for (const sz of [-0.36, 0.36]) {
    const zPos = isChiva ? sz * 1.45 : sz;
    seatParts.push(
      placed(new THREE.BoxGeometry(0.14, 0.46, 0.42), driverSeatPos[0] - 0.22, beltY + 0.06, zPos, 0, 0, 0.14)
    );
    seatParts.push(
      placed(new THREE.BoxGeometry(0.1, 0.14, 0.22), driverSeatPos[0] - 0.26, beltY + 0.34, zPos)
    );
  }

  // 4. Translucent Glass (front + rear + passenger full window + driver rear quarter glass)
  const glassParts: THREE.BufferGeometry[] = [];
  const fdx = roofFrontX - cabFrontX;
  const fdy = roofY - beltY;
  const fLen = Math.hypot(fdx, fdy);
  glassParts.push(
    placed(
      new THREE.PlaneGeometry(cabW - 0.14, fLen),
      (cabFrontX + roofFrontX) * 0.5,
      (beltY + roofY) * 0.5,
      0,
      Math.atan2(fdx, fdy),
      Math.PI / 2,
      0,
      'YXZ'
    )
  );

  const bdx = roofBackX - cabBackX;
  const bdy = roofY - beltY;
  const bLen = Math.hypot(bdx, bdy);
  glassParts.push(
    placed(
      new THREE.PlaneGeometry(cabW - 0.16, bLen),
      (cabBackX + roofBackX) * 0.5,
      (beltY + roofY) * 0.5,
      0,
      -Math.atan2(bdx, bdy),
      -Math.PI / 2,
      0,
      'YXZ'
    )
  );

  const sideWinShape = new THREE.Shape();
  sideWinShape.moveTo(cabBackX + 0.08, beltY + 0.02);
  sideWinShape.lineTo(cabFrontX - 0.08, beltY + 0.02);
  sideWinShape.lineTo(roofFrontX - 0.04, roofY - 0.03);
  sideWinShape.lineTo(roofBackX + 0.04, roofY - 0.03);
  sideWinShape.closePath();
  glassParts.push(placed(new THREE.ShapeGeometry(sideWinShape), 0, 0, halfCabW - 0.04));

  // Rear fixed glass on driver side (-Z) behind the door
  if (doorRearX > cabBackX + 0.15) {
    const rearLeftWin = new THREE.Shape();
    rearLeftWin.moveTo(cabBackX + 0.08, beltY + 0.02);
    rearLeftWin.lineTo(doorRearX - 0.03, beltY + 0.02);
    rearLeftWin.lineTo(doorRearX - 0.03, roofY - 0.03);
    rearLeftWin.lineTo(roofBackX + 0.04, roofY - 0.03);
    rearLeftWin.closePath();
    glassParts.push(placed(new THREE.ShapeGeometry(rearLeftWin), 0, 0, -(halfCabW - 0.04)));
  }

  // Hinged Driver Door Geometry (hinged at doorFrontX, 0, doorHingeZ; door extends along -X)
  const doorBodyParts: THREE.BufferGeometry[] = [
    placed(
      new THREE.BoxGeometry(doorLen - 0.03, beltY - sillY, doorThick),
      -doorLen * 0.5,
      (beltY + sillY) * 0.5,
      0
    ),
    // Upper rear window frame pillar on door
    placed(
      new THREE.BoxGeometry(0.055, roofY - beltY - 0.02, 0.05),
      -doorLen + 0.04,
      (beltY + roofY) * 0.5,
      halfHull - halfCabW + 0.01
    ),
  ];
  if (!isChiva) {
    doorBodyParts.push(
      placed(new THREE.BoxGeometry(0.14, 0.1, 0.18), -0.06, beltY + 0.06, -0.1)
    );
  }

  const doorTrimParts: THREE.BufferGeometry[] = [
    // Exterior door handle
    placed(
      new THREE.BoxGeometry(0.16, 0.045, 0.04),
      -doorLen + 0.19,
      beltY - 0.12,
      -doorThick * 0.5 - 0.012
    ),
    // Window sill rubber trim
    placed(
      new THREE.BoxGeometry(doorLen - 0.04, 0.04, 0.06),
      -doorLen * 0.5,
      beltY + 0.01,
      halfHull - halfCabW + 0.02
    ),
  ];

  // Door glass shape (matches cab roofline slope on front edge)
  const winFrontTopX = Math.min(0, roofFrontX - doorFrontX);
  const doorWinShape = new THREE.Shape();
  doorWinShape.moveTo(-doorLen + 0.04, beltY + 0.02);
  doorWinShape.lineTo(-0.04, beltY + 0.02);
  if (winFrontTopX < -0.06) {
    doorWinShape.lineTo(-0.04, beltY + (roofY - beltY) * 0.45);
    doorWinShape.lineTo(winFrontTopX, roofY - 0.03);
  } else {
    doorWinShape.lineTo(-0.04, roofY - 0.03);
  }
  doorWinShape.lineTo(-doorLen + 0.04, roofY - 0.03);
  doorWinShape.closePath();
  const doorGlassGeo = mergeNormalized([
    placed(new THREE.ShapeGeometry(doorWinShape), 0, 0, halfHull - halfCabW + 0.015),
  ]);

  // 5. Dark trim & chrome parts -> 1 draw call each!
  const darkTrimParts: THREE.BufferGeometry[] = [
    placed(new THREE.BoxGeometry(0.22, 0.24, widthM * 0.96), -halfL + 0.04, 0.36, 0),
    placed(new THREE.BoxGeometry(0.08, 0.24, widthM * 0.48), halfL - 0.02, 0.62, 0),
  ];
  const chromeParts: THREE.BufferGeometry[] = [
    placed(new THREE.CylinderGeometry(0.045, 0.045, 0.24, 8), -halfL - 0.02, 0.24, halfW * 0.55, 0, 0, Math.PI / 2),
  ];

  if (isSuv) {
    darkTrimParts.push(placed(new THREE.BoxGeometry(0.22, 0.24, widthM * 0.96), halfL - 0.04, 0.36, 0));
  } else {
    chromeParts.push(placed(new THREE.BoxGeometry(0.22, 0.24, widthM * 0.96), halfL - 0.04, 0.36, 0));
  }

  // 6. Headlights & Taillights
  const headlightParts: THREE.BufferGeometry[] = [];
  const taillightParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    headlightParts.push(
      placed(new THREE.BoxGeometry(0.1, 0.16, 0.32), halfL - 0.03, isChiva ? 0.85 : 0.64, side * (halfW * 0.66))
    );
    taillightParts.push(
      placed(new THREE.BoxGeometry(0.1, 0.16, 0.36), -halfL + 0.03, isChiva ? 0.92 : 0.72, side * (halfW * 0.65))
    );
  }

  let extraTireGeo: THREE.BufferGeometry | null = null;
  let extraSignGeo: THREE.BufferGeometry | null = null;
  let extraBandGeo: THREE.BufferGeometry | null = null;
  let doorBandGeo: THREE.BufferGeometry | null = null;
  let sirenRedGeo: THREE.BufferGeometry | null = null;
  let sirenBlueGeo: THREE.BufferGeometry | null = null;

  const addSplitSideBand = (
    parts: THREE.BufferGeometry[],
    xMin: number,
    xMax: number,
    yCenter: number,
    h: number
  ) => {
    const fullLen = xMax - xMin;
    // Passenger side full stripe
    parts.push(
      placed(new THREE.BoxGeometry(fullLen, h, 0.04), (xMin + xMax) * 0.5, yCenter, halfHull + 0.005)
    );
    // Driver side split around doorway
    if (doorRearX > xMin + 0.05) {
      const rLen = doorRearX - xMin;
      parts.push(
        placed(new THREE.BoxGeometry(rLen, h, 0.04), xMin + rLen * 0.5, yCenter, -(halfHull + 0.005))
      );
    }
    if (xMax > doorFrontX + 0.05) {
      const fBandLen = xMax - doorFrontX;
      parts.push(
        placed(new THREE.BoxGeometry(fBandLen, h, 0.04), doorFrontX + fBandLen * 0.5, yCenter, -(halfHull + 0.005))
      );
    }
  };

  if (kind === 'taxi') {
    extraSignGeo = mergeNormalized([placed(new THREE.BoxGeometry(0.28, 0.16, 0.56), -0.14, roofY + 0.12, 0)]);
    addSplitSideBand(darkTrimParts, -1.4, 1.2, 0.68, 0.09);
    doorTrimParts.push(
      placed(new THREE.BoxGeometry(doorLen - 0.04, 0.09, 0.04), -doorLen * 0.5, 0.68, -doorThick * 0.5 - 0.005)
    );
  } else if (kind === 'police') {
    const bandParts: THREE.BufferGeometry[] = [];
    addSplitSideBand(bandParts, -1.25, 1.05, 0.66, 0.36);
    extraBandGeo = mergeNormalized(bandParts);
    doorBandGeo = mergeNormalized([
      placed(new THREE.BoxGeometry(doorLen - 0.04, 0.36, 0.04), -doorLen * 0.5, 0.66, -doorThick * 0.5 - 0.006),
    ]);
    darkTrimParts.push(placed(new THREE.BoxGeometry(0.24, 0.08, 1.05), -0.14, roofY + 0.08, 0));
    sirenRedGeo = mergeNormalized([placed(new THREE.BoxGeometry(0.2, 0.12, 0.44), -0.14, roofY + 0.15, -0.26)]);
    sirenBlueGeo = mergeNormalized([placed(new THREE.BoxGeometry(0.2, 0.12, 0.44), -0.14, roofY + 0.15, 0.26)]);
  } else if (kind === 'suv') {
    darkTrimParts.push(placed(new THREE.BoxGeometry(2.1, 0.09, 1.35), -0.6, roofY + 0.09, 0));
    extraTireGeo = mergeNormalized([
      placed(tireGeo.clone(), -halfL - 0.08, 1.04, 0, 0, Math.PI / 2, Math.PI / 2, 'XYZ', 0.95, 0.95, 0.95),
    ]);
  } else if (kind === 'chiva') {
    const bandParts: THREE.BufferGeometry[] = [];
    addSplitSideBand(bandParts, -3.4, 3.2, 1.25, 0.22);
    extraBandGeo = mergeNormalized(bandParts);
    doorBandGeo = mergeNormalized([
      placed(new THREE.BoxGeometry(doorLen - 0.04, 0.22, 0.04), -doorLen * 0.5, 1.25, -doorThick * 0.5 - 0.006),
    ]);
    darkTrimParts.push(placed(new THREE.BoxGeometry(4.8, 0.16, 1.85), -0.3, roofY + 0.12, 0));
  }

  return {
    bodyGeo: mergeNormalized(bodyParts),
    darkTrimGeo: mergeNormalized(darkTrimParts),
    chromeGeo: mergeNormalized(chromeParts),
    interiorGeo,
    seatGeo: mergeNormalized(seatParts),
    glassGeo: mergeNormalized(glassParts),
    headlightGeo: mergeNormalized(headlightParts),
    taillightGeo: mergeNormalized(taillightParts),
    doorBodyGeo: mergeNormalized(doorBodyParts),
    doorTrimGeo: mergeNormalized(doorTrimParts),
    doorGlassGeo,
    doorBandGeo,
    doorHingePos,
    extraTireGeo,
    extraSignGeo,
    extraBandGeo,
    sirenRedGeo,
    sirenBlueGeo,
    driverSeatPos,
    steeringWheelPos,
    axleX: isChiva ? 2.15 : isSuv ? 1.48 : 1.34,
    trackZ: halfW - 0.08,
    wheelRadius,
  };
}

function getSharedAssets(): SharedAssets {
  if (cachedAssets) return cachedAssets;

  const shCanvas = document.createElement('canvas');
  shCanvas.width = 128;
  shCanvas.height = 128;
  const ctx = shCanvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 60);
  grad.addColorStop(0, 'rgba(5, 8, 14, 0.72)');
  grad.addColorStop(0.6, 'rgba(5, 8, 14, 0.34)');
  grad.addColorStop(1, 'rgba(5, 8, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const shadowTex = new THREE.CanvasTexture(shCanvas);
  shadowTex.colorSpace = THREE.SRGBColorSpace;

  const shadowGeo = new THREE.PlaneGeometry(1, 1);
  shadowGeo.rotateX(-Math.PI / 2);

  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
  });

  const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.25, 16);
  tireGeo.rotateX(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.27, 10);
  rimGeo.rotateX(Math.PI / 2);

  const motoTireGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.14, 14);
  motoTireGeo.rotateX(Math.PI / 2);
  const motoRimGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.16, 10);
  motoRimGeo.rotateX(Math.PI / 2);

  const swRimGeo = new THREE.TorusGeometry(0.15, 0.024, 6, 14);
  swRimGeo.rotateY(Math.PI / 2);
  swRimGeo.rotateZ(-0.35);
  const swSpokeGeo = new THREE.BoxGeometry(0.03, 0.03, 0.28);

  cachedAssets = {
    shadowTex,
    shadowGeo,
    shadowMat,
    tireGeo,
    rimGeo,
    motoTireGeo,
    motoRimGeo,
    swRimGeo,
    swSpokeGeo,
    tireMat: new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.88, metalness: 0.05 }),
    rimMat: new THREE.MeshStandardMaterial({ color: 0xd4d4d8, roughness: 0.25, metalness: 0.78 }),
    chromeMat: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.22, metalness: 0.85 }),
    darkTrimMat: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75, metalness: 0.15 }),
    interiorMat: new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9, metalness: 0.05 }),
    seatMat: new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.85, metalness: 0.05 }),
    taillightMat: new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 1.4,
      roughness: 0.25,
    }),
    taxiSignMat: new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfacc15,
      emissiveIntensity: 0.75,
      roughness: 0.2,
    }),
    npcDriverMatDefault: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75 }),
    npcDriverMatPolice: new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.75 }),
    pedPantsMat: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 }),
    pedShoeMat: new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 }),
    pedSkinMat: new THREE.MeshStandardMaterial({ color: 0xd9a077, roughness: 0.68 }),
    pedCapMat: new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.6 }),
    pedBackpackMat: new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 }),
    pedVestMat: new THREE.MeshStandardMaterial({ color: 0xa3e635, roughness: 0.5 }),
    pedHairMats: new Map(),
    accentMats: new Map(),
    pedHeadGeo: new THREE.SphereGeometry(0.18, 12, 10),
    pedTorsoGeo: new THREE.BoxGeometry(0.32, 0.56, 0.44),
    pedLegGeo: new THREE.BoxGeometry(0.16, 0.54, 0.16),
    pedArmGeo: new THREE.BoxGeometry(0.13, 0.48, 0.13),
    pedShoeGeo: new THREE.BoxGeometry(0.22, 0.1, 0.16),
    pedHandGeo: new THREE.SphereGeometry(0.075, 8, 8),
    pedBackpackGeo: new THREE.BoxGeometry(0.22, 0.34, 0.3),
    pedVestGeo: new THREE.BoxGeometry(0.35, 0.34, 0.46),
    pedCapGeo: new THREE.CylinderGeometry(0.19, 0.19, 0.11, 10),
    pedVisorGeo: new THREE.BoxGeometry(0.16, 0.04, 0.24),
    pedHairGeo: new THREE.SphereGeometry(0.19, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
    pedLod1BodyGeo: new THREE.BoxGeometry(0.36, 1.08, 0.44),
    pedLod1HeadGeo: new THREE.BoxGeometry(0.3, 0.32, 0.3),
    driverTorsoGeo: new THREE.BoxGeometry(0.26, 0.42, 0.38),
    driverHairGeo: new THREE.SphereGeometry(0.185, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55),
    motoTemplate: buildMotoTemplate(),
    carTemplates: new Map(),
    carLod1Bodies: new Map(),
    carLod1Trims: new Map(),
    motoLod1Body: mergeNormalized([placed(new THREE.BoxGeometry(1.75, 0.55, 0.52), 0, 0.62, 0)]),
    motoLod1Trim: mergeNormalized([
      placed(new THREE.CylinderGeometry(0.3, 0.3, 0.16, 8), -0.68, 0.3, 0, Math.PI / 2, 0, 0),
      placed(new THREE.CylinderGeometry(0.3, 0.3, 0.16, 8), 0.7, 0.3, 0, Math.PI / 2, 0, 0),
    ]),
  };

  return cachedAssets;
}

function getCachedAccentMat(assets: SharedAssets, color: string, roughness: number): THREE.MeshStandardMaterial {
  const key = `${color}_${roughness}`;
  let mat = assets.accentMats.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color, roughness });
    assets.accentMats.set(key, mat);
  }
  return mat;
}

function getCachedHairMat(assets: SharedAssets, color: string): THREE.MeshStandardMaterial {
  let mat = assets.pedHairMats.get(color);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
    assets.pedHairMats.set(color, mat);
  }
  return mat;
}

function makeWheelAssembly(
  assets: SharedAssets,
  isMoto: boolean,
  isSoftwareGl: boolean,
  shadowCasts: THREE.Object3D[],
  scale = 1
): THREE.Group {
  const wheelGroup = new THREE.Group();
  const tire = new THREE.Mesh(isMoto ? assets.motoTireGeo : assets.tireGeo, assets.tireMat);
  const rim = new THREE.Mesh(isMoto ? assets.motoRimGeo : assets.rimGeo, assets.rimMat);
  tire.castShadow = !isSoftwareGl;
  shadowCasts.push(tire);
  wheelGroup.add(tire, rim);
  if (scale !== 1) wheelGroup.scale.setScalar(scale);
  return wheelGroup;
}

function makeNpcDriverSilhouette(assets: SharedAssets, isPolice: boolean): THREE.Group {
  const g = new THREE.Group();
  const torso = new THREE.Mesh(
    assets.driverTorsoGeo,
    isPolice ? assets.npcDriverMatPolice : assets.npcDriverMatDefault
  );
  torso.position.set(0, 0.34, 0);
  const head = new THREE.Mesh(assets.pedHeadGeo, assets.pedSkinMat);
  head.position.set(0.02, 0.74, 0);
  const hair = new THREE.Mesh(assets.driverHairGeo, assets.pedShoeMat);
  hair.position.set(0, 0.77, 0);
  g.add(torso, head, hair);
  return g;
}

export function createVehicleGroup(v: Vehicle, isSoftwareGl: boolean): VehicleRig {
  const assets = getSharedAssets();
  const root = new THREE.Group();
  const chassisPivot = new THREE.Group();
  root.add(chassisPivot);

  const lod0Group = new THREE.Group();
  const lod1Group = new THREE.Group();
  lod1Group.visible = false;
  chassisPivot.add(lod0Group, lod1Group);

  const driverSeatAnchor = new THREE.Group();
  lod0Group.add(driverSeatAnchor);

  const npcDriverSilhouette = makeNpcDriverSilhouette(assets, v.kind === 'police');
  driverSeatAnchor.add(npcDriverSilhouette);

  const baseColor = new THREE.Color(v.kind === 'police' ? '#f8fafc' : v.color);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: v.kind === 'chiva' ? 0.42 : 0.26,
    metalness: v.kind === 'chiva' ? 0.12 : 0.38,
  });

  // Translucent sky-glint automotive glass so the player & interior are clearly visible!
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x93c5fd,
    roughness: 0.08,
    metalness: 0.35,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const headlightLenses = new THREE.MeshStandardMaterial({
    color: 0xfef9c3,
    emissive: 0xfef08a,
    emissiveIntensity: 0.4,
    roughness: 0.15,
  });

  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0x991b1b,
    emissiveIntensity: 0.45,
    roughness: 0.25,
  });

  const wheels: THREE.Object3D[] = [];
  const frontSteerPivots: THREE.Group[] = [];
  const headlightBeams: THREE.Mesh[] = [];
  const shadowCasts: THREE.Object3D[] = [];
  let hoodMesh: THREE.Mesh | null = null;
  let steeringWheel: THREE.Object3D | null = null;
  let driverDoorPivot: THREE.Group | null = null;
  let sirenRedMat: THREE.MeshStandardMaterial | null = null;
  let sirenBlueMat: THREE.MeshStandardMaterial | null = null;

  const shadowMesh = new THREE.Mesh(assets.shadowGeo, assets.shadowMat);
  shadowMesh.position.y = 0.025;
  shadowMesh.scale.set(v.lengthM * 1.18, 1, v.widthM * 1.35);
  root.add(shadowMesh);

  let wheelRadius = 0.36;

  if (v.kind === 'moto') {
    const tpl = assets.motoTemplate;
    wheelRadius = 0.32;
    driverSeatAnchor.position.set(-0.18, 0.74, 0);

    const frame = new THREE.Mesh(tpl.darkTrimGeo, assets.darkTrimMat);
    frame.castShadow = !isSoftwareGl;
    const chrome = new THREE.Mesh(tpl.chromeGeo, assets.chromeMat);
    const body = new THREE.Mesh(tpl.bodyGeo, bodyMat);
    body.castShadow = !isSoftwareGl;
    shadowCasts.push(frame, body);
    const seat = new THREE.Mesh(tpl.seatGeo, assets.tireMat);
    const tail = new THREE.Mesh(tpl.taillightGeo, taillightMat);
    lod0Group.add(frame, chrome, body, seat, tail);

    const rearWheel = makeWheelAssembly(assets, true, isSoftwareGl, shadowCasts);
    rearWheel.position.set(-0.7, 0.32, 0);
    lod0Group.add(rearWheel);
    wheels.push(rearWheel);

    const forkPivot = new THREE.Group();
    forkPivot.position.set(0.72, 0.32, 0);
    const frontWheel = makeWheelAssembly(assets, true, isSoftwareGl, shadowCasts);
    forkPivot.add(frontWheel);
    wheels.push(frontWheel);

    const forkChrome = new THREE.Mesh(tpl.forkChromeGeo, assets.chromeMat);
    const forkBody = new THREE.Mesh(tpl.forkBodyGeo, bodyMat);
    const hLens = new THREE.Mesh(tpl.forkHeadlightGeo, headlightLenses);
    forkPivot.add(forkChrome, forkBody, hLens);

    lod0Group.add(forkPivot);
    frontSteerPivots.push(forkPivot);

    // Lightweight LOD1 proxy (2 draw calls, zero fork/chrome hierarchy)
    lod1Group.add(
      new THREE.Mesh(assets.motoLod1Body, bodyMat),
      new THREE.Mesh(assets.motoLod1Trim, assets.darkTrimMat)
    );
  } else {
    const tplKey = `${v.kind}_${v.lengthM.toFixed(2)}_${v.widthM.toFixed(2)}`;
    let tpl = assets.carTemplates.get(tplKey);
    if (!tpl) {
      tpl = buildCarTemplate(v.kind, v.lengthM, v.widthM, assets.tireGeo);
      assets.carTemplates.set(tplKey, tpl);
    }

    let lod1BodyGeo = assets.carLod1Bodies.get(tplKey);
    let lod1TrimGeo = assets.carLod1Trims.get(tplKey);
    if (!lod1BodyGeo || !lod1TrimGeo) {
      const isChiva = v.kind === 'chiva';
      const isSuv = v.kind === 'suv';
      const beltY = isChiva ? 1.44 : isSuv ? 1.12 : 0.96;
      const roofY = isChiva ? 2.48 : isSuv ? 1.86 : 1.64;
      const cabLen = isChiva ? v.lengthM * 0.88 : isSuv ? v.lengthM * 0.56 : v.lengthM * 0.46;
      const cabOffsetX = isChiva ? -0.1 : isSuv ? -0.52 : -0.22;
      lod1BodyGeo = mergeNormalized([
        placed(new THREE.BoxGeometry(v.lengthM * 0.96, beltY - 0.32, v.widthM * 0.94), 0, (beltY + 0.32) * 0.5, 0),
        placed(new THREE.BoxGeometry(cabLen * 0.86, 0.14, v.widthM * 0.84), cabOffsetX, roofY - 0.04, 0),
      ]);
      lod1TrimGeo = mergeNormalized([
        placed(new THREE.BoxGeometry(cabLen * 0.88, roofY - beltY - 0.08, v.widthM * 0.82), cabOffsetX, (roofY + beltY) * 0.5, 0),
        placed(new THREE.BoxGeometry(tpl.wheelRadius * 2, tpl.wheelRadius * 2, 0.28), tpl.axleX, tpl.wheelRadius, -tpl.trackZ),
        placed(new THREE.BoxGeometry(tpl.wheelRadius * 2, tpl.wheelRadius * 2, 0.28), tpl.axleX, tpl.wheelRadius, tpl.trackZ),
        placed(new THREE.BoxGeometry(tpl.wheelRadius * 2, tpl.wheelRadius * 2, 0.28), -tpl.axleX, tpl.wheelRadius, -tpl.trackZ),
        placed(new THREE.BoxGeometry(tpl.wheelRadius * 2, tpl.wheelRadius * 2, 0.28), -tpl.axleX, tpl.wheelRadius, tpl.trackZ),
      ]);
      assets.carLod1Bodies.set(tplKey, lod1BodyGeo);
      assets.carLod1Trims.set(tplKey, lod1TrimGeo);
    }

    lod1Group.add(
      new THREE.Mesh(lod1BodyGeo, bodyMat),
      new THREE.Mesh(lod1TrimGeo, assets.darkTrimMat)
    );

    wheelRadius = tpl.wheelRadius;
    driverSeatAnchor.position.set(tpl.driverSeatPos[0], tpl.driverSeatPos[1], tpl.driverSeatPos[2]);

    // Merged static meshes: ~38 draw calls reduced to ~9 shared cached draw calls with identical visuals!
    const bodyMesh = new THREE.Mesh(tpl.bodyGeo, bodyMat);
    bodyMesh.castShadow = !isSoftwareGl;
    bodyMesh.receiveShadow = !isSoftwareGl;
    shadowCasts.push(bodyMesh);
    hoodMesh = bodyMesh;

    const trimMesh = new THREE.Mesh(tpl.darkTrimGeo, assets.darkTrimMat);
    const chromeMesh = new THREE.Mesh(tpl.chromeGeo, assets.chromeMat);
    const interiorMesh = new THREE.Mesh(tpl.interiorGeo, assets.interiorMat);
    const seatMesh = new THREE.Mesh(tpl.seatGeo, assets.seatMat);
    const glassMesh = new THREE.Mesh(tpl.glassGeo, glassMat);
    const hlMesh = new THREE.Mesh(tpl.headlightGeo, headlightLenses);
    const tlMesh = new THREE.Mesh(tpl.taillightGeo, taillightMat);

    lod0Group.add(
      bodyMesh,
      trimMesh,
      chromeMesh,
      interiorMesh,
      seatMesh,
      glassMesh,
      hlMesh,
      tlMesh
    );

    // Hinged driver-side door assembly
    const doorPivot = new THREE.Group();
    doorPivot.position.set(tpl.doorHingePos[0], tpl.doorHingePos[1], tpl.doorHingePos[2]);
    const doorBodyMesh = new THREE.Mesh(tpl.doorBodyGeo, bodyMat);
    doorBodyMesh.castShadow = !isSoftwareGl;
    shadowCasts.push(doorBodyMesh);
    const doorTrimMesh = new THREE.Mesh(tpl.doorTrimGeo, assets.darkTrimMat);
    const doorGlassMesh = new THREE.Mesh(tpl.doorGlassGeo, glassMat);
    doorPivot.add(doorBodyMesh, doorTrimMesh, doorGlassMesh);
    if (tpl.doorBandGeo) {
      const bandMat = getCachedAccentMat(assets, v.accentColor, v.kind === 'chiva' ? 0.4 : 0.35);
      doorPivot.add(new THREE.Mesh(tpl.doorBandGeo, bandMat));
    }
    lod0Group.add(doorPivot);
    driverDoorPivot = doorPivot;

    // Steering wheel & column
    const swGroup = new THREE.Group();
    swGroup.position.set(tpl.steeringWheelPos[0], tpl.steeringWheelPos[1], tpl.steeringWheelPos[2]);
    const swRim = new THREE.Mesh(assets.swRimGeo, assets.tireMat);
    const swSpoke = new THREE.Mesh(assets.swSpokeGeo, assets.darkTrimMat);
    swGroup.add(swRim, swSpoke);
    lod0Group.add(swGroup);
    steeringWheel = swGroup;

    if (tpl.extraSignGeo) {
      lod0Group.add(new THREE.Mesh(tpl.extraSignGeo, assets.taxiSignMat));
    }
    if (tpl.extraBandGeo) {
      const bandMat = getCachedAccentMat(assets, v.accentColor, v.kind === 'chiva' ? 0.4 : 0.35);
      lod0Group.add(new THREE.Mesh(tpl.extraBandGeo, bandMat));
    }
    if (tpl.extraTireGeo) {
      lod0Group.add(new THREE.Mesh(tpl.extraTireGeo, assets.tireMat));
    }
    if (tpl.sirenRedGeo && tpl.sirenBlueGeo) {
      sirenRedMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xef4444,
        emissiveIntensity: 0.2,
        roughness: 0.15,
      });
      sirenBlueMat = new THREE.MeshStandardMaterial({
        color: 0x3b82f6,
        emissive: 0x3b82f6,
        emissiveIntensity: 0.2,
        roughness: 0.15,
      });
      lod0Group.add(
        new THREE.Mesh(tpl.sirenRedGeo, sirenRedMat),
        new THREE.Mesh(tpl.sirenBlueGeo, sirenBlueMat)
      );
    }

    const wheelScale = wheelRadius / 0.36;
    for (const isFront of [true, false]) {
      for (const side of [-1, 1]) {
        const wGroup = makeWheelAssembly(assets, false, isSoftwareGl, shadowCasts, wheelScale);
        if (isFront) {
          const pivot = new THREE.Group();
          pivot.position.set(tpl.axleX, wheelRadius, side * tpl.trackZ);
          pivot.add(wGroup);
          lod0Group.add(pivot);
          frontSteerPivots.push(pivot);
        } else {
          wGroup.position.set(-tpl.axleX, wheelRadius, side * tpl.trackZ);
          lod0Group.add(wGroup);
        }
        wheels.push(wGroup);
      }
    }
  }

  npcDriverSilhouette.visible = v.occupiedBy === 'npc';

  return {
    kind: v.kind,
    root,
    chassisPivot,
    lod0Group,
    lod1Group,
    shadowMesh,
    shadowCasts,
    driverSeatAnchor,
    driverDoorPivot,
    npcDriverSilhouette,
    steeringWheel,
    hoodMesh,
    wheels,
    frontSteerPivots,
    wheelRadius,
    bodyMat,
    glassMat,
    headlightLenses,
    taillightMat,
    headlightBeams,
    sirenRedMat,
    sirenBlueMat,
    baseColor,
    lastDamageKey: -1,
    lastEmissiveState: -1,
    lastTaillightState: -1,
    lastLod: 0,
    lastCastShadow: !isSoftwareGl,
  };
}

export function setVehicleLodAndShadow(
  rig: VehicleRig,
  lod: 0 | 1,
  castShadow: boolean
): void {
  if (rig.lastLod !== lod) {
    rig.lastLod = lod;
    rig.lod0Group.visible = lod === 0;
    rig.lod1Group.visible = lod === 1;
    rig.shadowMesh.visible = lod === 0;
  }
  const effectiveCast = lod === 0 && castShadow;
  if (rig.lastCastShadow !== effectiveCast) {
    rig.lastCastShadow = effectiveCast;
    for (let i = 0; i < rig.shadowCasts.length; i++) {
      rig.shadowCasts[i].castShadow = effectiveCast;
    }
  }
}

const _wreckTint = new THREE.Color('#27272a');

export function updateVehicleDamageVisuals(rig: VehicleRig, v: Vehicle): void {
  const dmgKey = Math.round(v.hp) * 10000 + Math.round((v.frontDamage + v.sideDamage) * 100);
  if (rig.lastDamageKey === dmgKey) return;
  rig.lastDamageKey = dmgKey;

  const dmgRatio = 1 - Math.max(0, v.hp) / Math.max(1, v.maxHp);
  rig.bodyMat.color.copy(rig.baseColor).lerp(_wreckTint, dmgRatio * 0.72);
  rig.glassMat.roughness = 0.08 + Math.min(0.45, (v.frontDamage + v.sideDamage) * 0.25);
  rig.glassMat.opacity = 0.28 + Math.min(0.28, (v.frontDamage + v.sideDamage) * 0.22);

  if (rig.hoodMesh && v.frontDamage > 0.25) {
    rig.hoodMesh.rotation.z = Math.min(0.08, v.frontDamage * 0.06);
  } else if (rig.hoodMesh) {
    rig.hoodMesh.rotation.z = 0;
  }
}

export function createCharacterGroup(opts: {
  shirtColor: string;
  hairColor: string;
  isPlayer?: boolean;
  isPolice?: boolean;
  isSoftwareGl?: boolean;
}): CharacterRig {
  const assets = getSharedAssets();
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const lod1Group = new THREE.Group();
  lod1Group.visible = false;
  root.add(bodyPivot, lod1Group);

  const castShadow = !opts.isSoftwareGl;
  const shadowCasts: THREE.Object3D[] = [];

  const shadowMesh = new THREE.Mesh(assets.shadowGeo, assets.shadowMat);
  shadowMesh.position.y = 0.02;
  shadowMesh.scale.set(0.95, 1, 0.95);
  root.add(shadowMesh);

  const shirtMat = new THREE.MeshStandardMaterial({
    color: opts.shirtColor,
    roughness: 0.72,
  });
  const hairMat = getCachedHairMat(assets, opts.hairColor);

  const lod1Torso = new THREE.Mesh(assets.pedLod1BodyGeo, shirtMat);
  lod1Torso.position.set(0, 0.56, 0);
  const lod1Head = new THREE.Mesh(assets.pedLod1HeadGeo, assets.pedSkinMat);
  lod1Head.position.set(0, 1.36, 0);
  lod1Group.add(lod1Torso, lod1Head);

  const makeLeg = (zOffset: number) => {
    const piv = new THREE.Group();
    piv.position.set(0, 0.62, zOffset);
    const leg = new THREE.Mesh(assets.pedLegGeo, assets.pedPantsMat);
    leg.position.y = -0.28;
    leg.castShadow = castShadow;
    shadowCasts.push(leg);
    const shoe = new THREE.Mesh(assets.pedShoeGeo, assets.pedShoeMat);
    shoe.position.set(0.04, -0.56, 0);
    piv.add(leg, shoe);
    bodyPivot.add(piv);
    return piv;
  };

  const makeArm = (zOffset: number) => {
    const piv = new THREE.Group();
    piv.position.set(0, 1.18, zOffset);
    const sleeve = new THREE.Mesh(assets.pedArmGeo, shirtMat);
    sleeve.position.y = -0.22;
    sleeve.castShadow = castShadow;
    shadowCasts.push(sleeve);
    const hand = new THREE.Mesh(assets.pedHandGeo, assets.pedSkinMat);
    hand.position.y = -0.47;
    piv.add(sleeve, hand);
    bodyPivot.add(piv);
    return piv;
  };

  const legL = makeLeg(-0.12);
  const legR = makeLeg(0.12);
  const armL = makeArm(-0.29);
  const armR = makeArm(0.29);

  const torso = new THREE.Mesh(assets.pedTorsoGeo, shirtMat);
  torso.position.set(0, 0.95, 0);
  torso.castShadow = castShadow;
  shadowCasts.push(torso);
  bodyPivot.add(torso);

  if (opts.isPlayer) {
    const backpack = new THREE.Mesh(assets.pedBackpackGeo, assets.pedBackpackMat);
    backpack.position.set(-0.16, 0.98, 0);
    bodyPivot.add(backpack);
  } else if (opts.isPolice) {
    const vest = new THREE.Mesh(assets.pedVestGeo, assets.pedVestMat);
    vest.position.set(0, 0.98, 0);
    bodyPivot.add(vest);
  }

  const head = new THREE.Mesh(assets.pedHeadGeo, assets.pedSkinMat);
  head.position.set(0, 1.44, 0);
  head.castShadow = castShadow;
  shadowCasts.push(head);
  bodyPivot.add(head);

  if (opts.isPolice) {
    const cap = new THREE.Mesh(assets.pedCapGeo, assets.pedCapMat);
    cap.position.set(0, 1.56, 0);
    const visor = new THREE.Mesh(assets.pedVisorGeo, assets.pedShoeMat);
    visor.position.set(0.15, 1.52, 0);
    bodyPivot.add(cap, visor);
  } else {
    const hair = new THREE.Mesh(assets.pedHairGeo, hairMat);
    hair.position.set(-0.02, 1.47, 0);
    bodyPivot.add(hair);
  }

  return {
    root,
    bodyPivot,
    lod1Group,
    shadowMesh,
    shadowCasts,
    legL,
    legR,
    armL,
    armR,
    shirtMat,
    lastEmissiveActive: false,
    lastLod: 0,
    lastCastShadow: castShadow,
  };
}

export function setCharacterLodAndShadow(
  rig: CharacterRig,
  lod: 0 | 1,
  castShadow: boolean
): void {
  if (rig.lastLod !== lod) {
    rig.lastLod = lod;
    rig.bodyPivot.visible = lod === 0;
    rig.shadowMesh.visible = lod === 0;
    rig.lod1Group.visible = lod === 1;
  }
  const effectiveCast = lod === 0 && castShadow;
  if (rig.lastCastShadow !== effectiveCast) {
    rig.lastCastShadow = effectiveCast;
    for (let i = 0; i < rig.shadowCasts.length; i++) {
      rig.shadowCasts[i].castShadow = effectiveCast;
    }
  }
}

/**
 * Pose character cleanly seated on a motorcycle or behind a car steering wheel.
 */
export function applyCharacterSeatedPose(
  rig: CharacterRig,
  vehicleKind: VehicleKind,
  steerAngle: number
): void {
  rig.shadowMesh.visible = false;
  rig.root.position.set(0, 0, 0);
  rig.root.rotation.set(0, 0, 0);

  if (vehicleKind === 'moto') {
    rig.bodyPivot.position.set(0, -0.56, 0);
    rig.bodyPivot.rotation.set(0, 0, -0.26);
    rig.legL.position.z = -0.22;
    rig.legR.position.z = 0.22;
    rig.legL.rotation.set(-0.22, 0, 0.62);
    rig.legR.rotation.set(0.22, 0, 0.62);
    rig.armL.rotation.set(0.12, 0, 1.15 - steerAngle * 0.4);
    rig.armR.rotation.set(-0.12, 0, 1.15 + steerAngle * 0.4);
  } else {
    rig.bodyPivot.position.set(0, -0.62, 0);
    rig.bodyPivot.rotation.set(0, 0, 0.06);
    rig.legL.position.z = -0.12;
    rig.legR.position.z = 0.12;
    rig.legL.rotation.set(0, 0, 1.25);
    rig.legR.rotation.set(0, 0, 1.25);
    rig.armL.rotation.set(0.1, 0, 1.05 - steerAngle * 0.45);
    rig.armR.rotation.set(-0.1, 0, 1.05 + steerAngle * 0.45);
  }
}

export function resetCharacterStandingPose(rig: CharacterRig): void {
  rig.shadowMesh.visible = true;
  rig.bodyPivot.position.set(0, 0, 0);
  rig.bodyPivot.rotation.set(0, 0, 0);
  rig.legL.position.z = -0.12;
  rig.legR.position.z = 0.12;
  rig.legL.rotation.set(0, 0, 0);
  rig.legR.rotation.set(0, 0, 0);
  rig.armL.rotation.set(0, 0, 0);
  rig.armR.rotation.set(0, 0, 0);
}

/**
 * Applies expressive hijack / door-forcing / seat-entry poses for the protagonist.
 */
export function applyCharacterHijackPose(
  rig: CharacterRig,
  pose: 'walk' | 'force_door' | 'open_door' | 'pull_driver' | 'enter_seat' | 'moto_mount',
  phase01: number
): void {
  const t = Math.max(0, Math.min(1, phase01));
  if (pose === 'walk') {
    const s = Math.sin(t * Math.PI * 3);
    rig.bodyPivot.position.set(0, Math.abs(s) * 0.05, 0);
    rig.bodyPivot.rotation.set(0, 0, 0);
    rig.legL.rotation.set(0, 0, s * 0.55);
    rig.legR.rotation.set(0, 0, -s * 0.55);
    rig.armL.rotation.set(0, 0, -s * 0.45);
    rig.armR.rotation.set(0, 0, 0.55);
    return;
  }

  if (pose === 'force_door') {
    // 3 heavy yanks prying at a locked car door handle
    const yank = Math.max(0, Math.sin(t * Math.PI * 3));
    rig.bodyPivot.position.set(0, -0.08 * yank, 0);
    rig.bodyPivot.rotation.set(0, 0, -0.14 + yank * 0.34);
    rig.legL.position.z = -0.15;
    rig.legR.position.z = 0.15;
    rig.legL.rotation.set(0, 0, -0.22 - yank * 0.14);
    rig.legR.rotation.set(0, 0, 0.24 + yank * 0.12);
    rig.armL.rotation.set(0.14, 0, 1.32 - yank * 0.52);
    rig.armR.rotation.set(-0.14, 0, 1.24 - yank * 0.48);
    return;
  }

  if (pose === 'open_door') {
    rig.bodyPivot.position.set(0, 0, 0);
    rig.bodyPivot.rotation.set(0, -0.22 * t, 0.1 * t);
    rig.legL.rotation.set(0, 0, -0.1);
    rig.legR.rotation.set(0, 0, 0.12);
    rig.armL.rotation.set(0, 0, 0.2);
    rig.armR.rotation.set(-0.1, 0, 1.25 - t * 0.65);
    return;
  }

  if (pose === 'pull_driver') {
    // Reach into cabin, grab driver shoulder/jacket, and drag them out backward
    const pull = Math.sin(t * Math.PI);
    rig.bodyPivot.position.set(0, -0.05 * pull, 0);
    rig.bodyPivot.rotation.set(0, -0.32 * t, -0.15 + pull * 0.42);
    rig.legL.rotation.set(0, 0, -0.28 * pull);
    rig.legR.rotation.set(0, 0, 0.32 * pull);
    rig.armL.rotation.set(0.16, 0, 1.4 - t * 0.92);
    rig.armR.rotation.set(-0.16, 0, 1.35 - t * 0.88);
    return;
  }

  if (pose === 'enter_seat') {
    const crouch = Math.sin(t * Math.PI) * 0.24 + t * 0.38;
    rig.bodyPivot.position.set(0, -crouch, 0);
    rig.bodyPivot.rotation.set(0, 0, -0.12 * Math.sin(t * Math.PI));
    rig.legL.rotation.set(0, 0, 0.45 + 0.75 * t);
    rig.legR.rotation.set(0, 0, 0.15 + 0.95 * t);
    rig.armL.rotation.set(0.1, 0, 0.65 + 0.4 * t);
    rig.armR.rotation.set(-0.1, 0, 0.75 + 0.35 * t);
    return;
  }

  // 'moto_mount': swing right leg high over saddle into riding posture
  const arc = Math.sin(t * Math.PI);
  rig.bodyPivot.position.set(0, -0.52 * t, 0);
  rig.bodyPivot.rotation.set(0, 0, -0.22 * t);
  rig.legL.position.z = -0.12 - 0.1 * t;
  rig.legR.position.z = 0.12 + 0.1 * t;
  rig.legL.rotation.set(-0.2 * t, 0, 0.58 * t);
  rig.legR.rotation.set(0.22 * t + arc * 0.95, 0, 0.58 * t);
  rig.armL.rotation.set(0.12 * t, 0, 1.12 * t);
  rig.armR.rotation.set(-0.12 * t, 0, 1.12 * t);
}

export function applyEjectedDriverPose(
  rig: CharacterRig,
  pitchRad: number,
  flailPhase: number
): void {
  rig.shadowMesh.visible = true;
  rig.bodyPivot.position.set(0, 0, 0);
  rig.bodyPivot.rotation.set(0, 0, -pitchRad);
  const f = Math.sin(flailPhase);
  rig.legL.rotation.set(0, 0, f * 0.65);
  rig.legR.rotation.set(0, 0, -f * 0.65);
  rig.armL.rotation.set(0.2, 0, 0.9 + f * 0.6);
  rig.armR.rotation.set(-0.2, 0, 0.9 - f * 0.6);
}
