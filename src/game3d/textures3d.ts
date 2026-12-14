import * as THREE from 'three';

export interface WorldTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltPlainMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  cobbleMap: THREE.CanvasTexture;
  cobbleBump: THREE.CanvasTexture;
  cobbleRoughness: THREE.CanvasTexture;
  facadeMap: THREE.CanvasTexture;
  facadeBump: THREE.CanvasTexture;
  facadeRoughness: THREE.CanvasTexture;
  roofMap: THREE.CanvasTexture;
  roofBump: THREE.CanvasTexture;
  roofRoughness: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  grassBump: THREE.CanvasTexture;
  windowMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  setAnisotropy: (anisotropy: number) => void;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, anisotropy);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

// Deterministic fast PRNG for crisp procedural micro-grain
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createWorldTextures(maxAnisotropy: number): WorldTextureSet {
  const rng = makeRng(90210);

  // ---------------------------------------------------------------------------
  // 1. REALISTIC WEATHERED COLOMBIAN ASPHALT (LANED + PLAIN INTERSECTION PAD)
  // ---------------------------------------------------------------------------
  const [asphPlainC, asphPlainCtx] = makeCanvas(512, 512);
  const [asphBumpC, asphBumpCtx] = makeCanvas(512, 512);
  const [asphRoughC, asphRoughCtx] = makeCanvas(512, 512);

  asphPlainCtx.fillStyle = '#2d323a';
  asphPlainCtx.fillRect(0, 0, 512, 512);
  asphBumpCtx.fillStyle = '#7e7e7e';
  asphBumpCtx.fillRect(0, 0, 512, 512);
  asphRoughCtx.fillStyle = '#d4d4d4';
  asphRoughCtx.fillRect(0, 0, 512, 512);

  // Broad weathered patches / bitumen variation
  for (let i = 0; i < 42; i++) {
    const px = rng() * 512;
    const py = rng() * 512;
    const rad = 24 + rng() * 68;
    const dark = rng() > 0.45;
    const g = asphPlainCtx.createRadialGradient(px, py, 2, px, py, rad);
    g.addColorStop(0, dark ? 'rgba(18,21,26,0.22)' : 'rgba(68,74,84,0.16)');
    g.addColorStop(1, 'rgba(30,34,40,0)');
    asphPlainCtx.fillStyle = g;
    asphPlainCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);

    const rg = asphRoughCtx.createRadialGradient(px, py, 2, px, py, rad);
    rg.addColorStop(0, dark ? 'rgba(150,150,150,0.45)' : 'rgba(235,235,235,0.35)');
    rg.addColorStop(1, 'rgba(205,205,205,0)');
    asphRoughCtx.fillStyle = rg;
    asphRoughCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }

  // Fine basalt & granite aggregate mineral speckle (multi-scale)
  for (let i = 0; i < 16500; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const sz = rng() > 0.86 ? 2.5 : 1.5;
    const v = 30 + Math.floor(rng() * 52);
    const warm = rng() > 0.78 ? 6 : 0;
    asphPlainCtx.fillStyle = `rgb(${v + warm},${v + 2},${v + 5})`;
    asphPlainCtx.fillRect(x, y, sz, sz);

    const bv = 88 + Math.floor(rng() * 88);
    asphBumpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    asphBumpCtx.fillRect(x, y, sz, sz);

    if (i % 3 === 0) {
      const rv = 175 + Math.floor(rng() * 70);
      asphRoughCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      asphRoughCtx.fillRect(x, y, sz + 0.5, sz + 0.5);
    }
  }

  // Subtle tar crack / repair seams (adds authentic Colombian street texture)
  asphPlainCtx.strokeStyle = 'rgba(14, 16, 20, 0.55)';
  asphPlainCtx.lineWidth = 1.6;
  asphRoughCtx.strokeStyle = 'rgba(95, 95, 95, 0.75)';
  asphRoughCtx.lineWidth = 2.0;
  for (let c = 0; c < 6; c++) {
    let cx = rng() * 512;
    let cy = rng() * 512;
    asphPlainCtx.beginPath();
    asphRoughCtx.beginPath();
    asphPlainCtx.moveTo(cx, cy);
    asphRoughCtx.moveTo(cx, cy);
    for (let s = 0; s < 7; s++) {
      cx += (rng() - 0.5) * 42;
      cy += (rng() - 0.5) * 42;
      asphPlainCtx.lineTo(cx, cy);
      asphRoughCtx.lineTo(cx, cy);
    }
    asphPlainCtx.stroke();
    asphRoughCtx.stroke();
  }

  // Clone plain asphalt into laned asphalt, then paint realistic worn lane markings & tire ruts
  const [asphC, asphCtx] = makeCanvas(512, 512);
  asphCtx.drawImage(asphPlainC, 0, 0);

  // Subtle tire polish tracks along both driving lanes
  const laneGrad = asphCtx.createLinearGradient(0, 0, 512, 0);
  laneGrad.addColorStop(0, 'rgba(12,14,18,0.28)');
  laneGrad.addColorStop(0.14, 'rgba(20,23,28,0.04)');
  laneGrad.addColorStop(0.28, 'rgba(10,12,16,0.24)');
  laneGrad.addColorStop(0.5, 'rgba(32,36,44,0.02)');
  laneGrad.addColorStop(0.72, 'rgba(10,12,16,0.24)');
  laneGrad.addColorStop(0.86, 'rgba(20,23,28,0.04)');
  laneGrad.addColorStop(1, 'rgba(12,14,18,0.28)');
  asphCtx.fillStyle = laneGrad;
  asphCtx.fillRect(0, 0, 512, 512);

  // Crisp edge shoulder lines (slightly weathered white)
  asphCtx.fillStyle = 'rgba(235, 240, 245, 0.72)';
  asphCtx.fillRect(20, 0, 7, 512);
  asphCtx.fillRect(485, 0, 7, 512);

  // Colombian yellow dashed center lane lines
  asphCtx.fillStyle = '#eab308';
  asphCtx.fillRect(251, 20, 10, 198);
  asphCtx.fillRect(251, 276, 10, 198);
  // Subtle micro-wear speckles over paint so markings feel bonded to real asphalt
  for (let i = 0; i < 420; i++) {
    const mx = rng() > 0.35 ? 250 + rng() * 12 : rng() > 0.5 ? 19 + rng() * 9 : 484 + rng() * 9;
    const my = rng() * 512;
    asphCtx.fillStyle = 'rgba(42, 47, 54, 0.42)';
    asphCtx.fillRect(mx, my, 2, 2);
  }

  // ---------------------------------------------------------------------------
  // 2. REALISTIC ADOQUINES & PLAZA STONE PAVERS (BEVELED + MORTAR + ROUGHNESS)
  // ---------------------------------------------------------------------------
  const [cobC, cobCtx] = makeCanvas(512, 512);
  const [cobBumpC, cobBumpCtx] = makeCanvas(512, 512);
  const [cobRoughC, cobRoughCtx] = makeCanvas(512, 512);

  cobCtx.fillStyle = '#5c554d'; // Recessed dark mortar joints
  cobCtx.fillRect(0, 0, 512, 512);
  cobBumpCtx.fillStyle = '#383838';
  cobBumpCtx.fillRect(0, 0, 512, 512);
  cobRoughCtx.fillStyle = '#f0f0f0';
  cobRoughCtx.fillRect(0, 0, 512, 512);

  const rows = 16;
  const cols = 8;
  const cellH = 512 / rows;
  const cellW = 512 / cols;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cellW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const px = c * cellW + offset;
      const py = r * cellH;
      const base = 152 + Math.floor((rng() - 0.5) * 34);
      const warmTint = rng() > 0.72 ? 12 : 0;
      const rCol = Math.min(220, base + warmTint);
      const gCol = Math.floor(base * 0.94);
      const bCol = Math.floor(base * 0.86);

      // Paver body
      cobCtx.fillStyle = `rgb(${rCol},${gCol},${bCol})`;
      cobCtx.fillRect(px + 2, py + 2, cellW - 4, cellH - 4);
      // Top-left bevel highlight & bottom-right bevel shade
      cobCtx.fillStyle = 'rgba(255,250,240,0.16)';
      cobCtx.fillRect(px + 2, py + 2, cellW - 4, 2);
      cobCtx.fillStyle = 'rgba(20,18,16,0.22)';
      cobCtx.fillRect(px + 2, py + cellH - 4, cellW - 4, 2);

      const bTone = 185 + Math.floor((rng() - 0.5) * 36);
      cobBumpCtx.fillStyle = `rgb(${bTone},${bTone},${bTone})`;
      cobBumpCtx.fillRect(px + 2.5, py + 2.5, cellW - 5, cellH - 5);

      const rTone = 175 + Math.floor((rng() - 0.5) * 45);
      cobRoughCtx.fillStyle = `rgb(${rTone},${rTone},${rTone})`;
      cobRoughCtx.fillRect(px + 2, py + 2, cellW - 4, cellH - 4);
    }
  }
  // Fine stone grain across pavers
  for (let i = 0; i < 4800; i++) {
    const gx = rng() * 512;
    const gy = rng() * 512;
    const delta = rng() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(20,18,14,0.12)';
    cobCtx.fillStyle = delta;
    cobCtx.fillRect(gx, gy, 2, 2);
  }

  // ---------------------------------------------------------------------------
  // 3. REALISTIC PAISA STUCCO / BRICK FACADE (NEUTRAL WHITE BASE FOR INSTANCE TINT)
  // ---------------------------------------------------------------------------
  const [facC, facCtx] = makeCanvas(512, 512);
  const [facBumpC, facBumpCtx] = makeCanvas(512, 512);
  const [facRoughC, facRoughCtx] = makeCanvas(512, 512);

  facCtx.fillStyle = '#ddd8cf';
  facCtx.fillRect(0, 0, 512, 512);
  facBumpCtx.fillStyle = '#787878';
  facBumpCtx.fillRect(0, 0, 512, 512);
  facRoughCtx.fillStyle = '#dcdcdc';
  facRoughCtx.fillRect(0, 0, 512, 512);

  // Subtle horizontal masonry/brick courses beneath troweled lime stucco
  const brickRows = 32;
  const brickCols = 12;
  const bH = 512 / brickRows;
  const bW = 512 / brickCols;
  for (let r = 0; r < brickRows; r++) {
    const off = (r % 2) * (bW * 0.5);
    for (let c = -1; c <= brickCols; c++) {
      const px = c * bW + off;
      const py = r * bH;
      const v = 228 + Math.floor((rng() - 0.5) * 24);
      facCtx.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
      facCtx.fillRect(px + 1, py + 1, bW - 2, bH - 2);
      const bv = 165 + Math.floor((rng() - 0.5) * 34);
      facBumpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      facBumpCtx.fillRect(px + 1, py + 1, bW - 2, bH - 2);
      const rv = 185 + Math.floor((rng() - 0.5) * 40);
      facRoughCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      facRoughCtx.fillRect(px + 1, py + 1, bW - 2, bH - 2);
    }
  }

  // Subtle vertical rain streaks & ambient occlusion darkening at base and cornice
  const vertAo = facCtx.createLinearGradient(0, 0, 0, 512);
  vertAo.addColorStop(0, 'rgba(35,30,24,0.22)');
  vertAo.addColorStop(0.12, 'rgba(35,30,24,0.0)');
  vertAo.addColorStop(0.86, 'rgba(35,30,24,0.0)');
  vertAo.addColorStop(1, 'rgba(28,24,20,0.24)');
  facCtx.fillStyle = vertAo;
  facCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 6000; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    facCtx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(55,48,40,0.08)';
    facCtx.fillRect(x, y, 2, 2);
  }

  // ---------------------------------------------------------------------------
  // 4. REALISTIC ANTIOQUEÑO TERRACOTTA BARREL ROOF TILES (TEJA DE BARRO)
  // ---------------------------------------------------------------------------
  const [roofC, roofCtx] = makeCanvas(512, 512);
  const [roofBumpC, roofBumpCtx] = makeCanvas(512, 512);
  const [roofRoughC, roofRoughCtx] = makeCanvas(512, 512);

  roofCtx.fillStyle = '#9c432b';
  roofCtx.fillRect(0, 0, 512, 512);
  roofBumpCtx.fillStyle = '#707070';
  roofBumpCtx.fillRect(0, 0, 512, 512);
  roofRoughCtx.fillStyle = '#c8c8c8';
  roofRoughCtx.fillRect(0, 0, 512, 512);

  const tileCols = 16;
  const tileRows = 12;
  const tW = 512 / tileCols;
  const tH = 512 / tileRows;
  for (let r = 0; r < tileRows; r++) {
    for (let c = 0; c < tileCols; c++) {
      const x = c * tW;
      const y = r * tH;
      const shade = 0.78 + rng() * 0.36;
      const weatheredMoss = rng() > 0.87;
      const grad = roofCtx.createLinearGradient(x, y, x + tW, y);
      const rHi = weatheredMoss ? 152 : 212;
      const gHi = weatheredMoss ? 102 : 96;
      const bHi = weatheredMoss ? 66 : 62;
      grad.addColorStop(0, `rgb(${Math.round(122 * shade)},${Math.round(48 * shade)},${Math.round(30 * shade)})`);
      grad.addColorStop(0.45, `rgb(${Math.round(rHi * shade)},${Math.round(gHi * shade)},${Math.round(bHi * shade)})`);
      grad.addColorStop(1, `rgb(${Math.round(108 * shade)},${Math.round(40 * shade)},${Math.round(25 * shade)})`);
      roofCtx.fillStyle = grad;
      roofCtx.fillRect(x, y, tW, tH - 3);
      // Deep overlap lip shadow
      roofCtx.fillStyle = 'rgba(28, 10, 6, 0.56)';
      roofCtx.fillRect(x, y + tH - 4, tW, 4);

      const bGrad = roofBumpCtx.createLinearGradient(x, y, x + tW, y);
      bGrad.addColorStop(0, '#303030');
      bGrad.addColorStop(0.5, '#f2f2f2');
      bGrad.addColorStop(1, '#303030');
      roofBumpCtx.fillStyle = bGrad;
      roofBumpCtx.fillRect(x, y, tW, tH - 3);

      const rVal = 160 + Math.floor(rng() * 65);
      roofRoughCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      roofRoughCtx.fillRect(x, y, tW, tH);
    }
  }

  // ---------------------------------------------------------------------------
  // 5. ANDEAN VALLEY TURF / GRASS TERRAIN (LAYERED ORGANIC BLADES & SOIL)
  // ---------------------------------------------------------------------------
  const [grassC, grassCtx] = makeCanvas(512, 512);
  const [grassBumpC, grassBumpCtx] = makeCanvas(512, 512);
  grassCtx.fillStyle = '#4e783d';
  grassCtx.fillRect(0, 0, 512, 512);
  grassBumpCtx.fillStyle = '#808080';
  grassBumpCtx.fillRect(0, 0, 512, 512);

  // Soft soil / meadow variation blobs
  for (let i = 0; i < 36; i++) {
    const px = rng() * 512;
    const py = rng() * 512;
    const rad = 28 + rng() * 72;
    const g = grassCtx.createRadialGradient(px, py, 2, px, py, rad);
    g.addColorStop(0, rng() > 0.4 ? 'rgba(62,102,44,0.28)' : 'rgba(98,86,52,0.18)');
    g.addColorStop(1, 'rgba(78,120,61,0)');
    grassCtx.fillStyle = g;
    grassCtx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }

  for (let i = 0; i < 9000; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const w = 1.5 + rng() * 3.5;
    const h = 2 + rng() * 5;
    const g = 104 + Math.floor(rng() * 54);
    const r = Math.floor(g * 0.66);
    const b = Math.floor(g * 0.44);
    grassCtx.fillStyle = `rgba(${r},${g},${b},0.42)`;
    grassCtx.fillRect(x, y, w, h);

    const bv = 100 + Math.floor(rng() * 72);
    grassBumpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    grassBumpCtx.fillRect(x, y, w, h);
  }

  // ---------------------------------------------------------------------------
  // 5B. REALISTIC COLOMBIAN ARCHITECTURAL WINDOW BAY TEXTURE (256x128)
  // ---------------------------------------------------------------------------
  const [winC, winCtx] = makeCanvas(256, 128);
  // Warm plaster pier background between individual windows
  winCtx.fillStyle = '#c8c0b4';
  winCtx.fillRect(0, 0, 256, 128);
  // Subtle masonry shadow above & below window bay
  winCtx.fillStyle = 'rgba(20, 22, 28, 0.25)';
  winCtx.fillRect(0, 0, 256, 8);
  winCtx.fillRect(0, 120, 256, 8);

  // Two detailed arched/colonial paned windows per 2.6m repeat tile
  for (let wIdx = 0; wIdx < 2; wIdx++) {
    const wx = wIdx * 128 + 18;
    const wy = 14;
    const ww = 92;
    const wh = 100;

    // Outer recessed sill & wood frame
    winCtx.fillStyle = '#5a3a26';
    winCtx.fillRect(wx - 5, wy - 4, ww + 10, wh + 10);
    // Stone windowsill
    winCtx.fillStyle = '#d6cfc2';
    winCtx.fillRect(wx - 8, wy + wh + 2, ww + 16, 8);

    // Reflective dark slate-indigo glass gradient
    const glassGrad = winCtx.createLinearGradient(wx, wy, wx + ww, wy + wh);
    glassGrad.addColorStop(0, '#1e2c3f');
    glassGrad.addColorStop(0.42, '#2d445f');
    glassGrad.addColorStop(0.55, '#192434');
    glassGrad.addColorStop(1, '#101824');
    winCtx.fillStyle = glassGrad;
    winCtx.fillRect(wx, wy, ww, wh);

    // Subtle interior curtain/warmth hint on lower half
    winCtx.fillStyle = 'rgba(248, 224, 172, 0.14)';
    winCtx.fillRect(wx + 6, wy + 52, ww - 12, wh - 56);

    // Diagonal sky reflection glint
    winCtx.fillStyle = 'rgba(186, 224, 255, 0.16)';
    winCtx.beginPath();
    winCtx.moveTo(wx + 4, wy + 4);
    winCtx.lineTo(wx + 42, wy + 4);
    winCtx.lineTo(wx + 12, wy + 46);
    winCtx.lineTo(wx + 4, wy + 46);
    winCtx.closePath();
    winCtx.fill();

    // Crisp mullions (vertical center + horizontal transom bar)
    winCtx.fillStyle = '#ede6db';
    winCtx.fillRect(wx + ww * 0.5 - 2.5, wy, 5, wh);
    winCtx.fillRect(wx, wy + 34, ww, 4.5);
    winCtx.fillRect(wx, wy + wh - 24, ww, 3.5);
  }

  // ---------------------------------------------------------------------------
  // 6. SOFT RADIAL CONTACT SHADOW DISC (128x128)
  // ---------------------------------------------------------------------------
  const [shC, shCtx] = makeCanvas(128, 128);
  const shGrad = shCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  shGrad.addColorStop(0, 'rgba(6, 10, 16, 0.76)');
  shGrad.addColorStop(0.55, 'rgba(6, 10, 16, 0.36)');
  shGrad.addColorStop(1, 'rgba(6, 10, 16, 0.0)');
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shC);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;
  contactShadowMap.needsUpdate = true;

  const asphaltMap = configureTexture(asphC, maxAnisotropy, true, 1, 1);
  const asphaltPlainMap = configureTexture(asphPlainC, maxAnisotropy, true, 2, 2);
  const asphaltBump = configureTexture(asphBumpC, maxAnisotropy, false, 1, 1);
  const asphaltRoughness = configureTexture(asphRoughC, maxAnisotropy, false, 1, 1);
  const cobbleMap = configureTexture(cobC, maxAnisotropy, true, 1, 1);
  const cobbleBump = configureTexture(cobBumpC, maxAnisotropy, false, 1, 1);
  const cobbleRoughness = configureTexture(cobRoughC, maxAnisotropy, false, 1, 1);
  const facadeMap = configureTexture(facC, maxAnisotropy, true, 2, 2);
  const facadeBump = configureTexture(facBumpC, maxAnisotropy, false, 2, 2);
  const facadeRoughness = configureTexture(facRoughC, maxAnisotropy, false, 2, 2);
  const roofMap = configureTexture(roofC, maxAnisotropy, true, 2, 2);
  const roofBump = configureTexture(roofBumpC, maxAnisotropy, false, 2, 2);
  const roofRoughness = configureTexture(roofRoughC, maxAnisotropy, false, 2, 2);
  const grassMap = configureTexture(grassC, maxAnisotropy, true, 36, 36);
  const grassBump = configureTexture(grassBumpC, maxAnisotropy, false, 36, 36);
  const windowMap = configureTexture(winC, maxAnisotropy, true, 1, 1);

  const allTextures = [
    asphaltMap,
    asphaltPlainMap,
    asphaltBump,
    asphaltRoughness,
    cobbleMap,
    cobbleBump,
    cobbleRoughness,
    facadeMap,
    facadeBump,
    facadeRoughness,
    roofMap,
    roofBump,
    roofRoughness,
    grassMap,
    grassBump,
    windowMap,
  ];

  const setAnisotropy = (anisotropy: number) => {
    const clamped = Math.max(1, Math.min(maxAnisotropy, anisotropy));
    for (let i = 0; i < allTextures.length; i++) {
      if (allTextures[i].anisotropy !== clamped) {
        allTextures[i].anisotropy = clamped;
        allTextures[i].needsUpdate = true;
      }
    }
  };

  return {
    asphaltMap,
    asphaltPlainMap,
    asphaltBump,
    asphaltRoughness,
    cobbleMap,
    cobbleBump,
    cobbleRoughness,
    facadeMap,
    facadeBump,
    facadeRoughness,
    roofMap,
    roofBump,
    roofRoughness,
    grassMap,
    grassBump,
    windowMap,
    contactShadowMap,
    setAnisotropy,
    dispose: () => {
      for (let i = 0; i < allTextures.length; i++) {
        allTextures[i].dispose();
      }
      contactShadowMap.dispose();
    },
  };
}
