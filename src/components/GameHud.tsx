import React from 'react';
import { Gamepad2, Navigation, X } from 'lucide-react';
import { getGamepadLabels } from '../game/gamepad';
import type { HudSnapshot, SideMission } from '../game/types';
import { GtaMinimap, type GtaMinimapLiveState } from './GtaMinimap';
import { VehicleHudPreview } from './VehicleHudPreview';

interface GameHudProps {
  hud: HudSnapshot;
  missions: SideMission[];
  missionBoardOpen: boolean;
  minimapLiveRef: React.MutableRefObject<GtaMinimapLiveState>;
  showFpsCounter?: boolean;
  fpsReadout?: number;
  onStartMission: (missionId: string) => void;
  onOpenMap: () => void;
  onClearWaypoint: () => void;
  onTriggerInteract: () => void;
  onTriggerMissionKey: () => void;
}

export const GameHud: React.FC<GameHudProps> = React.memo(({
  hud,
  missions,
  missionBoardOpen,
  minimapLiveRef,
  showFpsCounter,
  fpsReadout,
  onStartMission,
  onOpenMap,
  onClearWaypoint,
  onTriggerInteract,
  onTriggerMissionKey,
}) => {
  if (hud.phase === 'title') return null;

  const gpLabels = hud.gamepadConnected ? getGamepadLabels(hud.gamepadProfile ?? 'xbox') : null;
  const hpPct = Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100));
  const secondaryPct =
    hud.inVehicle && hud.vehicleMaxHp > 0
      ? Math.max(0, Math.min(100, (hud.vehicleHp / hud.vehicleMaxHp) * 100))
      : Math.max(0, Math.min(100, hud.stamina));
  const speedRatio = hud.inVehicle ? Math.max(0, Math.min(1, (hud.speedKmh - 75) / 70)) : 0;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none">
      {showFpsCounter && (
        <div
          className="absolute top-3 left-3 px-2.5 py-1 rounded-sm border border-emerald-400/40 font-mono-num text-xs font-bold text-emerald-300 shadow"
          style={{ backgroundColor: 'rgba(9, 13, 19, 0.88)' }}
        >
          {Math.round(fpsReadout ?? 60)} FPS
        </div>
      )}

      {speedRatio > 0.04 && (
        <div
          className="fixed inset-0 pointer-events-none transition-opacity duration-150"
          style={{
            opacity: speedRatio * 0.55,
            background:
              'radial-gradient(ellipse at center, rgba(0,0,0,0) 60%, rgba(245,158,11,0.16) 92%, rgba(245,158,11,0.28) 100%)',
          }}
        />
      )}

      {/* TOP-CENTER: Transient Zone Banner + Active Mission / GPS Strip */}
      <div className="absolute top-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 max-w-md">
        {hud.zoneBanner && (
          <div
            className="px-3 py-1 rounded-sm border border-amber-400/40 shadow-lg"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.88)' }}
          >
            <div className="text-xs font-bold uppercase tracking-wider text-[#f4f1ea] leading-tight">
              {hud.zoneBanner.title}
            </div>
          </div>
        )}

        {hud.activeMission && (
          <div
            className="rounded-sm border-l-2 border-l-emerald-400 border border-white/15 px-3.5 py-2 shadow-lg"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.92)' }}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-400 truncate">
                  {hud.activeMission.title} · +${hud.activeMission.rewardCash}
                </div>
                <div className="text-xs text-[#f4f1ea] truncate">
                  {hud.activeMission.objectiveText}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono-num text-sm font-bold text-amber-400">
                  {Math.round(hud.activeMission.distanceM)} m
                </div>
                <div className="font-mono-num text-[11px] text-[#f4f1ea]/75">
                  {Math.ceil(hud.activeMission.timeLeftSec)}s
                </div>
              </div>
            </div>
          </div>
        )}

        {hud.customWaypoint && (
          <div
            className="pointer-events-auto rounded-sm border-l-2 border-l-sky-400 border border-white/15 px-3 py-1.5 flex items-center gap-2.5 shadow-lg"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.92)' }}
          >
            <Navigation className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <div className="text-xs text-[#f4f1ea] truncate max-w-[190px]">
              GPS: <span className="font-semibold text-sky-300">{hud.customWaypoint.label}</span>
            </div>
            <span className="font-mono-num text-xs font-bold text-sky-300 shrink-0">
              {Math.round(hud.customWaypoint.distanceM)} m
            </span>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onClearWaypoint();
              }}
              className="w-5 h-5 rounded hover:bg-white/10 flex items-center justify-center text-[#f4f1ea]/70 hover:text-white cursor-pointer"
              aria-label="Cancelar destino GPS"
              title="Cancelar ruta GPS"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {hud.toastText && !hud.activeMission && (
          <div
            className="rounded-sm border border-amber-400/45 px-3.5 py-1 text-xs font-semibold text-amber-200 max-w-[90vw] truncate shadow-md"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.9)' }}
          >
            {hud.toastText}
          </div>
        )}
      </div>

      {/* TOP-RIGHT: Clean GTA V Cash + Wanted Stars (+ connected controller badge if active) */}
      <div className="absolute top-3 right-3 flex flex-col items-end gap-2">
        <div
          className="rounded-sm border border-white/12 px-3 py-1.5 flex flex-col items-end shadow-lg"
          style={{ backgroundColor: 'rgba(9, 13, 19, 0.82)' }}
        >
          <div className="flex items-baseline gap-2.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#f4f1ea]/55 font-mono-num">
              {hud.completedMissionsCount}/5
            </span>
            <span className="font-mono-num text-2xl font-extrabold text-emerald-400 leading-none tracking-tight">
              ${Math.round(hud.cash)}
            </span>
          </div>

          <div
            className="mt-1 flex items-center gap-0.5"
            aria-label={`Nivel de búsqueda ${hud.wantedLevel} de 6`}
          >
            {[1, 2, 3, 4, 5, 6].map((star) => {
              const active = star <= hud.wantedLevel;
              const isPassive = hud.wantedState === 'passive';
              return (
                <svg
                  key={star}
                  viewBox="0 0 20 20"
                  className={`w-3.5 h-3.5 ${
                    active
                      ? isPassive
                        ? 'text-sky-400 fill-sky-400/40 stroke-sky-300'
                        : 'text-amber-400 fill-amber-400'
                      : 'text-white/15 fill-white/10'
                  }`}
                >
                  <path d="M10 1.5l2.55 5.17 5.7.83-4.12 4.02.97 5.68L10 14.52l-5.1 2.68.97-5.68L1.75 7.5l5.7-.83L10 1.5z" />
                </svg>
              );
            })}
          </div>
          {hud.wantedLevel > 0 && (
            <div
              className={`mt-1 text-[9px] font-extrabold uppercase tracking-wider font-mono-num ${
                hud.wantedState === 'passive'
                  ? 'text-sky-300'
                  : hud.wantedDispatching
                  ? 'text-amber-300'
                  : 'text-rose-400'
              }`}
            >
              {hud.wantedState === 'passive'
                ? `PASIVO · ${Math.max(1, Math.ceil(hud.wantedCooldownLeft))}s`
                : hud.wantedDispatching
                ? 'AVISO · DESPACHANDO'
                : 'PERSECUCIÓN'}
            </div>
          )}
        </div>

        {hud.gamepadConnected && (
          <div
            className="px-2 py-0.5 rounded-sm border border-emerald-400/40 text-[10px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.82)' }}
          >
            <Gamepad2 className="w-3 h-3 text-emerald-400" />
            <span>{hud.gamepadLabel ?? 'Control'}</span>
          </div>
        )}

        {/* Quick Mission Board Drawer (toggled via Tab) */}
        {missionBoardOpen && (
          <div
            data-gp-menu="mission-board"
            className="pointer-events-auto w-72 rounded-sm border border-white/15 p-3.5 shadow-xl"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.95)' }}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2 mb-2.5">
              <span className="font-display text-lg font-bold tracking-wide uppercase text-[#f4f1ea]">
                Misiones
              </span>
              <span className="text-[11px] font-mono-num text-[#f4f1ea]/65">
                {hud.completedMissionsCount}/5
              </span>
            </div>
            <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
              {missions.map((m, idx) => (
                <div
                  key={m.id}
                  className="rounded-sm border border-white/10 p-2.5 bg-white/[0.03]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#f4f1ea] truncate">
                      {m.title}
                    </span>
                    <span className="font-mono-num text-xs font-bold text-emerald-400 shrink-0">
                      +${m.rewardCash}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#f4f1ea]/65 mt-0.5 truncate">
                    {m.targetName}
                  </div>
                  <div className="mt-2 flex justify-end">
                    {m.status === 'completed' ? (
                      <span className="text-[11px] font-semibold text-emerald-400">Completada</span>
                    ) : m.status === 'active' ? (
                      <span className="text-[11px] font-semibold text-amber-400">En curso</span>
                    ) : (
                      <button
                        type="button"
                        data-gp-default={idx === 0 ? 'true' : undefined}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onStartMission(m.id);
                        }}
                        className="px-2.5 py-1 rounded-sm bg-amber-500 hover:bg-amber-400 text-[#080c12] text-[11px] font-bold uppercase cursor-pointer"
                      >
                        Aceptar
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM-LEFT: Iconic GTA V Rectangular 1:1 Tactical Radar + Integrated Vitality Bars */}
      <div className="absolute bottom-3 left-3 flex flex-col items-start gap-1.5 pointer-events-auto">
        <div
          className="px-2 py-0.5 rounded-sm border border-white/15 text-[11px] font-semibold text-[#f4f1ea] max-w-[252px] truncate flex items-center gap-1.5"
          style={{ backgroundColor: 'rgba(9, 13, 19, 0.88)' }}
        >
          <span className="text-amber-400 shrink-0">{hud.sectorName}</span>
          {hud.roadName &&
            !hud.roadName.toLowerCase().includes(hud.sectorName.toLowerCase()) && (
              <>
                <span className="text-white/30">·</span>
                <span className="text-[#f4f1ea]/80 truncate">{hud.roadName}</span>
              </>
            )}
        </div>

        <GtaMinimap
          liveStateRef={minimapLiveRef}
          onOpenFullMap={onOpenMap}
        />

        <div
          className="w-[252px] grid grid-cols-2 gap-1 p-1 rounded-sm border border-white/15"
          style={{ backgroundColor: 'rgba(9, 13, 19, 0.92)' }}
        >
          <div className="h-2 bg-white/10 overflow-hidden" title={`Salud ${Math.round(hud.hp)}`}>
            <div
              className={`h-full transition-all duration-150 ${
                hpPct < 30 ? 'bg-red-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${hpPct}%` }}
            />
          </div>
          <div
            className="h-2 bg-white/10 overflow-hidden"
            title={hud.inVehicle ? 'Integridad vehículo' : 'Resistencia'}
          >
            <div
              className={`h-full transition-all duration-100 ${
                hud.inVehicle ? 'bg-sky-400' : 'bg-amber-400'
              }`}
              style={{ width: `${secondaryPct}%` }}
            />
          </div>
        </div>

        {hud.wantedLevel > 0 && hud.wantedState === 'passive' && (
          <div
            className="w-[252px] px-2 py-1.5 rounded-sm border border-sky-400/45"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.92)' }}
          >
            <div className="flex justify-between text-[10px] font-bold uppercase text-sky-300">
              <span>Búsqueda pasiva</span>
              <span className="font-mono-num">
                {Math.max(1, Math.ceil(hud.wantedCooldownLeft))}s
              </span>
            </div>
            <div className="mt-0.5 h-1.5 w-full bg-sky-950 overflow-hidden">
              <div
                className="h-full bg-sky-400 transition-all duration-100"
                style={{ width: `${Math.round(hud.wantedEvadeProgress * 100)}%` }}
              />
            </div>
            <div className="mt-1 text-[9px] text-sky-200/75 leading-tight">
              Zona fija en el mapa · Evita que te vea una patrulla
            </div>
          </div>
        )}

        {hud.bustedProgress > 0.05 && (
          <div
            className="w-[252px] px-2 py-1 rounded-sm border border-red-500/50"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.92)' }}
          >
            <div className="flex justify-between text-[10px] font-bold uppercase text-red-400">
              <span>Arresto</span>
              <span className="font-mono-num">{Math.round(hud.bustedProgress * 100)}%</span>
            </div>
            <div className="mt-0.5 h-1.5 w-full bg-red-950 overflow-hidden">
              <div
                className="h-full bg-red-500"
                style={{ width: `${Math.round(hud.bustedProgress * 100)}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM-RIGHT: Boarded Vehicle Preview, Contextual Actions & Speedometer */}
      <div className="absolute bottom-3 right-3 flex flex-col items-end gap-2">
        {hud.vehicleBanner && <VehicleHudPreview banner={hud.vehicleBanner} />}

        {(hud.nearbyVehicleName || hud.inVehicle) && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerInteract();
            }}
            className="pointer-events-auto px-3 py-1.5 rounded-sm border border-amber-400/75 text-xs font-bold text-amber-300 cursor-pointer shadow-lg truncate"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.92)' }}
          >
            {hud.inVehicle
              ? `${gpLabels ? `[F / ${gpLabels.board}]` : '[F]'} Bajar`
              : `${gpLabels ? `[F / ${gpLabels.board}]` : '[F]'} ${hud.nearbyVehicleName}`}
          </button>
        )}

        {hud.nearbyMissionTitle && !hud.activeMission && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerMissionKey();
            }}
            className="pointer-events-auto px-3 py-1.5 rounded-sm border border-emerald-400/75 text-xs font-bold text-emerald-300 cursor-pointer shadow-lg truncate"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.92)' }}
          >
            {`${gpLabels ? `[E / ${gpLabels.mission}]` : '[E]'} ${hud.nearbyMissionTitle}`}
          </button>
        )}

        {hud.inVehicle && (
          <div
            className="rounded-sm border border-white/15 px-3.5 py-2 text-right min-w-[172px] shadow-lg"
            style={{ backgroundColor: 'rgba(9, 13, 19, 0.9)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-amber-300 truncate max-w-[112px]">
                {hud.vehicleName}
              </span>
              {hud.vehicleDrifting ? (
                <span className="text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded-sm bg-amber-500/20 text-amber-300 border border-amber-400/40">
                  DRIFT
                </span>
              ) : hud.vehicleHandbraking ? (
                <span className="text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded-sm bg-red-500/20 text-red-300 border border-red-400/40">
                  F. MANO
                </span>
              ) : hud.vehicleBraking ? (
                <span className="text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded-sm bg-red-500/20 text-red-300 border border-red-400/40">
                  FRENO
                </span>
              ) : null}
            </div>
            <div className="flex items-baseline justify-end gap-2 mt-0.5">
              <span className="font-mono-num text-3xl font-extrabold text-[#f8fafc] leading-none">
                {Math.round(hud.speedKmh)}
              </span>
              <span className="text-[10px] font-bold text-[#f4f1ea]/60">KM/H</span>
              <span className="font-mono-num text-xs font-extrabold px-1.5 py-0.5 rounded-sm bg-white/10 text-amber-300 leading-none">
                {hud.vehicleGear === 0 ? 'R' : hud.vehicleGear ?? 1}
              </span>
            </div>
            <div className="mt-1.5 h-1 w-full bg-white/10 overflow-hidden rounded-full">
              <div
                className={`h-full transition-all duration-75 ${
                  (hud.vehicleRpmNorm ?? 0) > 0.84 ? 'bg-red-500' : 'bg-amber-400'
                }`}
                style={{
                  width: `${Math.round(
                    Math.max(8, Math.min(100, (hud.vehicleRpmNorm ?? 0.18) * 100))
                  )}%`,
                }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
