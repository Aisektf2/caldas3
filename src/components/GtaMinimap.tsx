import React, { useEffect, useRef } from 'react';
import { latToZ, lngToX } from '../game/geo';
import {
  ATLAS_PX_PER_M,
  getOfflineCaldasAtlas,
  worldXZToAtlasPx,
} from '../game/offlineMapRenderer';
import type { CustomWaypoint, LatLng, PlayerState, SideMission, Vehicle } from '../game/types';

export interface GtaMinimapLiveState {
  player: PlayerState;
  vehicles: Vehicle[];
  missions: SideMission[];
  customWaypoint: CustomWaypoint | null;
  cameraYaw: number;
  timeSec: number;
}

interface GtaMinimapProps {
  liveStateRef: React.MutableRefObject<GtaMinimapLiveState>;
  onOpenFullMap: () => void;
}

/**
 * 100% Custom Offline GTA V Rectangular Tactical Minimap.
 * Renders the exact same 1:1 Caldas vector atlas as the 3D world with zero external map APIs or watermarks.
 */
export const GtaMinimap: React.FC<GtaMinimapProps> = ({ liveStateRef, onOpenFullMap }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    let lastDrawMs = 0;
    const atlas = getOfflineCaldasAtlas('tactical');

    const drawFrame = (nowMs: number) => {
      rafId = requestAnimationFrame(drawFrame);
      if (nowMs - lastDrawMs < 33) return; // Smooth 30Hz tactical HUD refresh
      lastDrawMs = nowMs;

      const canvas = canvasRef.current;
      if (!canvas) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.clientWidth;
      const cssH = canvas.clientHeight;
      if (cssW < 20 || cssH < 20) return;

      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const { player, vehicles, missions, customWaypoint, timeSec } = liveStateRef.current;
      const pxWorld = lngToX(player.lng);
      const pzWorld = latToZ(player.lat);

      // Dynamic speed zoom: ~1.18 px/m on foot, zooms out gently when driving fast
      const speedRatio = Math.min(1, Math.abs(player.speed) / 34);
      const pxPerM = (cssW < 190 ? 0.78 : 1.05) * (1 - speedRatio * 0.28);

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Base dark slate background
      ctx.fillStyle = '#0f141c';
      ctx.fillRect(0, 0, cssW, cssH);

      const cx = cssW * 0.5;
      const cy = cssH * 0.54;

      // 2. Draw 1:1 Offline Caldas Vector Atlas centered on player (North-up for instant map readability)
      const atlasP = worldXZToAtlasPx(pxWorld, pzWorld);
      const scale = pxPerM / ATLAS_PX_PER_M;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);
      ctx.drawImage(atlas, -atlasP.px, -atlasP.py);
      ctx.restore();

      const toRadar = (lat: number, lng: number) => {
        const dx = lngToX(lng) - pxWorld;
        const dz = latToZ(lat) - pzWorld;
        return { x: cx + dx * pxPerM, y: cy + dz * pxPerM };
      };

      const activeMission = missions.find((m) => m.status === 'active') ?? null;

      // 3. Draw active GPS / mission route
      const drawRoute = (path: LatLng[], stroke: string, halo: string) => {
        if (path.length < 2) return;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < path.length; i++) {
          const p = toRadar(path[i].lat, path[i].lng);
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle = halo;
        ctx.lineWidth = 5.5;
        ctx.stroke();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2.8;
        ctx.stroke();
        ctx.restore();
      };

      if (activeMission && activeMission.routePath.length >= 2) {
        drawRoute(activeMission.routePath, '#34d399', 'rgba(6, 78, 59, 0.85)');
      }
      if (customWaypoint && customWaypoint.routePath.length >= 2) {
        drawRoute(customWaypoint.routePath, '#a855f7', 'rgba(59, 7, 100, 0.85)');
      }

      // 3b. Fixed Crime Area Circle (anchored to incident coordinates, never follows player)
      const policeFlash = Math.floor(timeSec * 6) % 2 === 0;
      if (
        player.wantedLevel > 0 &&
        player.crimeLat !== null &&
        player.crimeLng !== null &&
        player.crimeRadiusM > 0
      ) {
        const crimePt = toRadar(player.crimeLat, player.crimeLng);
        const radiusPx = Math.max(12, player.crimeRadiusM * pxPerM);
        const isPassive = player.wantedState === 'passive';

        ctx.save();
        ctx.beginPath();
        ctx.arc(crimePt.x, crimePt.y, radiusPx, 0, Math.PI * 2);
        ctx.fillStyle = isPassive
          ? 'rgba(56, 189, 248, 0.14)'
          : policeFlash
          ? 'rgba(59, 130, 246, 0.15)'
          : 'rgba(239, 68, 68, 0.15)';
        ctx.fill();

        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = isPassive
          ? 'rgba(56, 189, 248, 0.8)'
          : policeFlash
          ? 'rgba(96, 165, 250, 0.85)'
          : 'rgba(248, 113, 113, 0.85)';
        ctx.stroke();
        ctx.setLineDash([]);

        // Small center incident marker if inside minimap
        if (
          crimePt.x >= -8 &&
          crimePt.x <= cssW + 8 &&
          crimePt.y >= -8 &&
          crimePt.y <= cssH + 8
        ) {
          ctx.beginPath();
          ctx.arc(crimePt.x, crimePt.y, 2.8, 0, Math.PI * 2);
          ctx.fillStyle = isPassive ? '#38bdf8' : '#f87171';
          ctx.fill();
        }
        ctx.restore();
      }

      // 4. Draw vehicles & police radar cones
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        if (v.occupiedBy === 'player' || v.hp <= 0) continue;
        const pt = toRadar(v.lat, v.lng);
        if (pt.x < -36 || pt.x > cssW + 36 || pt.y < -36 || pt.y > cssH + 36) continue;

        if (v.kind === 'police') {
          if (player.wantedLevel > 0) {
            const coneDist = Math.max(18, 44 * pxPerM);
            const isPassive = player.wantedState === 'passive';
            ctx.save();
            ctx.translate(pt.x, pt.y);
            ctx.rotate(v.heading);
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.arc(0, 0, coneDist, -0.95, 0.95);
            ctx.closePath();
            ctx.fillStyle = isPassive
              ? 'rgba(56, 189, 248, 0.25)'
              : policeFlash
              ? 'rgba(59, 130, 246, 0.34)'
              : 'rgba(239, 68, 68, 0.34)';
            ctx.fill();
            ctx.restore();
          }
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3.3, 0, Math.PI * 2);
          ctx.fillStyle =
            player.wantedLevel > 0 && player.wantedState === 'passive'
              ? '#38bdf8'
              : policeFlash
              ? '#3b82f6'
              : '#ef4444';
          ctx.fill();
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = '#0a0f18';
          ctx.stroke();
        } else {
          ctx.fillStyle = v.kind === 'taxi' ? '#facc15' : 'rgba(203, 213, 225, 0.65)';
          ctx.fillRect(pt.x - 1.8, pt.y - 1.8, 3.6, 3.6);
        }
      }

      // 5. Edge-clamped mission blips & GPS target markers
      const clampEdge = (rx: number, ry: number, pad = 11) => ({
        x: Math.max(pad, Math.min(cssW - pad, rx)),
        y: Math.max(pad, Math.min(cssH - pad, ry)),
      });

      for (let i = 0; i < missions.length; i++) {
        const m = missions[i];
        if (m.status === 'completed') continue;
        const isTarget = m.status === 'active';
        const lat = isTarget && m.stage === 'to_target' ? m.targetLat : m.pickupLat;
        const lng = isTarget && m.stage === 'to_target' ? m.targetLng : m.pickupLng;
        const raw = toRadar(lat, lng);
        const pt = clampEdge(raw.x, raw.y, 11);

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isTarget ? 6 : 5.2, 0, Math.PI * 2);
        ctx.fillStyle = isTarget ? '#10b981' : '#f59e0b';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#090d14';
        ctx.stroke();

        ctx.fillStyle = '#090d14';
        ctx.font = '900 7.5px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(isTarget ? '★' : 'M', pt.x, pt.y + 0.4);
      }

      if (customWaypoint) {
        const raw = toRadar(customWaypoint.lat, customWaypoint.lng);
        const pt = clampEdge(raw.x, raw.y, 11);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = '#a855f7';
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }

      // 6. Player GTA V Navigation Arrow at center
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(player.heading);
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-5.5, -5.2);
      ctx.lineTo(-2.5, 0);
      ctx.lineTo(-5.5, 5.2);
      ctx.closePath();
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#090d14';
      ctx.stroke();
      ctx.restore();

      // 7. GTA North Badge at top rim
      ctx.beginPath();
      ctx.arc(cx, 10, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = '#090d14';
      ctx.fill();
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 8.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N', cx, 10.5);

      // 8. Subtle wanted-level border glow (flashes red/blue when active, steady sky pulse when passive)
      if (player.wantedLevel > 0) {
        ctx.strokeStyle =
          player.wantedState === 'passive'
            ? 'rgba(56, 189, 248, 0.68)'
            : policeFlash
            ? 'rgba(59, 130, 246, 0.72)'
            : 'rgba(239, 68, 68, 0.72)';
        ctx.lineWidth = 3;
        ctx.strokeRect(1.5, 1.5, cssW - 3, cssH - 3);
      }

      ctx.restore();
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [liveStateRef]);

  return (
    <div
      className="relative w-[252px] h-[154px] rounded-sm overflow-hidden border-2 border-[#0b1018] shadow-[0_6px_22px_rgba(0,0,0,0.72)] select-none pointer-events-auto group"
      style={{ backgroundColor: '#0f141c' }}
    >
      <canvas ref={canvasRef} className="w-full h-full block" />

      {/* Subtle corner tactical frame */}
      <div className="pointer-events-none absolute inset-0 border border-white/15" />

      {/* Clickable button to open full-screen 1:1 Offline Menu Map */}
      <button
        type="button"
        tabIndex={-1}
        onClick={(e) => {
          e.currentTarget.blur();
          onOpenFullMap();
        }}
        className="absolute inset-0 cursor-pointer bg-transparent"
        aria-label="Abrir Mapa Táctico 1:1 de Caldas"
        title="Abrir Mapa Táctico 1:1 de Caldas (G)"
      >
        <span className="sr-only">Abrir Mapa 1:1</span>
      </button>
    </div>
  );
};
