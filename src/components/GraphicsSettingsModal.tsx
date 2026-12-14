import React from 'react';
import { Maximize2, Minimize2, Monitor, RotateCcw, Sliders, X } from 'lucide-react';
import type { GamepadProfile } from '../game/gamepad';
import { getGamepadMenuHints } from '../game/gamepadMenu';
import {
  getPresetSettings,
  type FpsCap,
  type GraphicsPreset,
  type GraphicsSettings,
  type LodQuality,
  type NpcDensity,
  type PerformanceTelemetry,
  type ShadowQuality,
} from '../game/graphicsSettings';

interface GraphicsSettingsModalProps {
  open: boolean;
  settings: GraphicsSettings;
  isFullscreen: boolean;
  telemetry: PerformanceTelemetry;
  gamepadConnected?: boolean;
  gamepadProfile?: GamepadProfile;
  onChange: (next: GraphicsSettings) => void;
  onToggleFullscreen: () => void;
  onResetDefault: () => void;
  onClose: () => void;
}

const PRESETS: Array<{ id: Exclude<GraphicsPreset, 'custom'>; label: string }> = [
  { id: 'low', label: 'Rendimiento' },
  { id: 'medium', label: 'Equilibrado' },
  { id: 'high', label: 'Alto' },
  { id: 'ultra', label: 'Ultra' },
];

const RES_SCALES: Array<{ val: number; label: string }> = [
  { val: 0.5, label: '50%' },
  { val: 0.75, label: '75%' },
  { val: 1.0, label: '100%' },
  { val: 1.25, label: '125%' },
  { val: 1.5, label: '150%' },
];

const LOD_OPTIONS: Array<{ id: LodQuality; label: string }> = [
  { id: 'aggressive', label: 'Agresivo' },
  { id: 'balanced', label: 'Equilibrado' },
  { id: 'high', label: 'Alto detalle' },
];

const SHADOW_OPTIONS: Array<{ id: ShadowQuality; label: string }> = [
  { id: 'off', label: 'Apagadas' },
  { id: 'low', label: 'Bajas' },
  { id: 'medium', label: 'Medias' },
  { id: 'high', label: 'Altas' },
];

const DENSITY_OPTIONS: Array<{ id: NpcDensity; label: string }> = [
  { id: 'low', label: 'Baja' },
  { id: 'medium', label: 'Media' },
  { id: 'high', label: 'Alta' },
  { id: 'ultra', label: 'Ultra' },
];

const ANISO_OPTIONS: Array<1 | 4 | 8> = [1, 4, 8];

const FPS_CAP_OPTIONS: Array<{ val: FpsCap; label: string }> = [
  { val: 30, label: '30 FPS' },
  { val: 60, label: '60 FPS' },
  { val: 0, label: 'Ilimitado' },
];

export const GraphicsSettingsModal: React.FC<GraphicsSettingsModalProps> = ({
  open,
  settings,
  isFullscreen,
  telemetry,
  gamepadConnected = false,
  gamepadProfile = 'xbox',
  onChange,
  onToggleFullscreen,
  onResetDefault,
  onClose,
}) => {
  if (!open) return null;

  const gpHints = gamepadConnected ? getGamepadMenuHints(gamepadProfile) : null;

  const updateField = <K extends keyof GraphicsSettings>(
    key: K,
    value: GraphicsSettings[K]
  ) => {
    onChange({
      ...settings,
      preset: key === 'showFpsCounter' ? settings.preset : 'custom',
      [key]: value,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(8, 12, 18, 0.84)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="graphics-modal-title"
    >
      <div
        data-gp-menu="graphics"
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-md border border-white/15 bg-[#0f151e] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-[#0b1017]">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-4 h-4 text-amber-400" />
            <div>
              <h2
                id="graphics-modal-title"
                className="font-display text-2xl font-extrabold uppercase tracking-wide text-[#f4f1ea] leading-none"
              >
                Opciones gráficas y rendimiento
              </h2>
              <p className="text-[11px] text-[#f4f1ea]/60 mt-1">
                Distancia de visionado, LOD espacial, resolución y streaming alrededor del jugador
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded border border-white/15 hover:border-amber-400/70 text-[#f4f1ea]/75 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
            aria-label="Cerrar opciones gráficas"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-5">
          {/* Presets + Fullscreen */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className="sm:col-span-8">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#f4f1ea]/70">
                  Perfil predefinido
                </span>
                {settings.preset === 'custom' && (
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                    Personalizado
                  </span>
                )}
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {PRESETS.map((p) => {
                  const active = settings.preset === p.id;
                  const isDefaultFocus =
                    active || (settings.preset === 'custom' && p.id === 'low');
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-gp-default={isDefaultFocus ? 'true' : undefined}
                      onClick={() =>
                        onChange({
                          ...getPresetSettings(p.id),
                          showFpsCounter: settings.showFpsCounter,
                        })
                      }
                      className={`py-2 px-1.5 rounded-sm border text-[11px] font-bold uppercase tracking-wide whitespace-nowrap cursor-pointer transition-colors ${
                        active
                          ? 'bg-amber-500 border-amber-400 text-[#080c12]'
                          : 'bg-white/[0.04] border-white/12 text-[#f4f1ea]/85 hover:border-amber-400/60'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sm:col-span-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#f4f1ea]/70 mb-1.5">
                Modo de pantalla
              </div>
              <button
                type="button"
                data-fullscreen-toggle="true"
                onClick={onToggleFullscreen}
                className={`w-full py-2 px-2.5 rounded-sm border text-[11px] font-bold uppercase tracking-wide whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  isFullscreen
                    ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-300'
                    : 'bg-white/[0.04] border-white/15 text-[#f4f1ea] hover:border-amber-400/70'
                }`}
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Salir completa</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Pantalla completa</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Resolution Scale */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#f4f1ea]/70 flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5 text-amber-400" />
                Escala de resolución interna
              </span>
              <span className="font-mono-num text-xs text-amber-300 font-semibold">
                {Math.round(settings.resolutionScale * 100)}% ({telemetry.renderWidth}×{telemetry.renderHeight})
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {RES_SCALES.map((item) => {
                const active = Math.abs(settings.resolutionScale - item.val) < 0.01;
                return (
                  <button
                    key={item.val}
                    type="button"
                    onClick={() => updateField('resolutionScale', item.val)}
                    className={`py-1.5 rounded-sm border font-mono-num text-xs font-bold cursor-pointer transition-colors ${
                      active
                        ? 'bg-amber-500 border-amber-400 text-[#080c12]'
                        : 'bg-white/[0.04] border-white/12 text-[#f4f1ea]/85 hover:border-amber-400/60'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* View Distance Slider */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="view-distance-range"
                className="text-[11px] font-bold uppercase tracking-wider text-[#f4f1ea]/70"
              >
                Distancia de visionado (Chunks + Niebla)
              </label>
              <span className="font-mono-num text-xs font-bold text-amber-300">
                {settings.viewDistanceM} m
              </span>
            </div>
            <input
              id="view-distance-range"
              type="range"
              min={220}
              max={950}
              step={10}
              data-gp-step="20"
              value={settings.viewDistanceM}
              onChange={(e) => updateField('viewDistanceM', Number(e.target.value))}
              className="w-full accent-amber-500 cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono-num text-[#f4f1ea]/45 mt-0.5">
              <span>220 m (Máx. FPS)</span>
              <span>580 m</span>
              <span>950 m (Horizonte completo)</span>
            </div>
          </div>

          {/* LOD + Shadows */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#f4f1ea]/70 mb-1.5">
                Nivel de detalle (LOD)
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {LOD_OPTIONS.map((opt) => {
                  const active = settings.lodBias === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateField('lodBias', opt.id)}
                      className={`py-1.5 px-2 rounded-sm border text-[11px] font-bold cursor-pointer transition-colors ${
                        active
                          ? 'bg-amber-500 border-amber-400 text-[#080c12]'
                          : 'bg-white/[0.04] border-white/12 text-[#f4f1ea]/85 hover:border-amber-400/60'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#f4f1ea]/70 mb-1.5">
                Calidad de sombras
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {SHADOW_OPTIONS.map((opt) => {
                  const active = settings.shadows === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateField('shadows', opt.id)}
                      className={`py-1.5 px-1.5 rounded-sm border text-[11px] font-bold cursor-pointer transition-colors ${
                        active
                          ? 'bg-amber-500 border-amber-400 text-[#080c12]'
                          : 'bg-white/[0.04] border-white/12 text-[#f4f1ea]/85 hover:border-amber-400/60'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* NPC & Vehicle Bubble Density + Anisotropy */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#f4f1ea]/70 mb-1.5">
                Densidad de NPCs y tráfico cercano
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {DENSITY_OPTIONS.map((opt) => {
                  const active = settings.npcDensity === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateField('npcDensity', opt.id)}
                      className={`py-1.5 px-1.5 rounded-sm border text-[11px] font-bold cursor-pointer transition-colors ${
                        active
                          ? 'bg-amber-500 border-amber-400 text-[#080c12]'
                          : 'bg-white/[0.04] border-white/12 text-[#f4f1ea]/85 hover:border-amber-400/60'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#f4f1ea]/70 mb-1.5">
                Filtrado anisotrópico y FPS máx.
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {ANISO_OPTIONS.map((val) => {
                  const active = settings.anisotropy === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => updateField('anisotropy', val)}
                      className={`py-1.5 rounded-sm border font-mono-num text-[11px] font-bold cursor-pointer transition-colors ${
                        active
                          ? 'bg-amber-500 border-amber-400 text-[#080c12]'
                          : 'bg-white/[0.04] border-white/12 text-[#f4f1ea]/85 hover:border-amber-400/60'
                      }`}
                    >
                      {val}x
                    </button>
                  );
                })}
                {FPS_CAP_OPTIONS.map((opt) => {
                  const active = settings.fpsCap === opt.val;
                  return (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => updateField('fpsCap', opt.val)}
                      className={`py-1.5 rounded-sm border font-mono-num text-[10px] font-bold cursor-pointer transition-colors ${
                        active
                          ? 'bg-emerald-500 border-emerald-400 text-[#080c12]'
                          : 'bg-white/[0.04] border-white/12 text-[#f4f1ea]/85 hover:border-emerald-400/60'
                      }`}
                    >
                      {opt.val === 0 ? 'MAX' : opt.val}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Feature Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="flex items-center justify-between px-3 py-2.5 rounded-sm border border-white/12 bg-white/[0.03] cursor-pointer hover:border-amber-400/50">
              <span className="text-xs font-semibold text-[#f4f1ea]">Luces dinámicas</span>
              <input
                type="checkbox"
                checked={settings.dynamicLights}
                onChange={(e) => updateField('dynamicLights', e.target.checked)}
                className="accent-amber-500 w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between px-3 py-2.5 rounded-sm border border-white/12 bg-white/[0.03] cursor-pointer hover:border-amber-400/50">
              <span className="text-xs font-semibold text-[#f4f1ea]">Partículas y lluvia</span>
              <input
                type="checkbox"
                checked={settings.particles}
                onChange={(e) => updateField('particles', e.target.checked)}
                className="accent-amber-500 w-4 h-4 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between px-3 py-2.5 rounded-sm border border-white/12 bg-white/[0.03] cursor-pointer hover:border-amber-400/50">
              <span className="text-xs font-semibold text-[#f4f1ea]">Mostrar contador FPS</span>
              <input
                type="checkbox"
                checked={settings.showFpsCounter}
                onChange={(e) => updateField('showFpsCounter', e.target.checked)}
                className="accent-amber-500 w-4 h-4 cursor-pointer"
              />
            </label>
          </div>

          {/* Live Engine Telemetry Preview inside Options */}
          <div className="grid grid-cols-5 gap-2 rounded-sm border border-white/10 bg-[#0b1017] px-3 py-2.5">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#f4f1ea]/50">FPS</div>
              <div className="font-mono-num text-sm font-bold text-emerald-400">
                {Math.round(telemetry.fps)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#f4f1ea]/50">Draw Calls</div>
              <div className="font-mono-num text-sm font-bold text-[#f4f1ea]">
                {telemetry.drawCalls}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#f4f1ea]/50">Triángulos</div>
              <div className="font-mono-num text-sm font-bold text-[#f4f1ea]">
                {telemetry.triangles >= 1000
                  ? `${(telemetry.triangles / 1000).toFixed(1)}k`
                  : telemetry.triangles}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#f4f1ea]/50">Chunks</div>
              <div className="font-mono-num text-sm font-bold text-amber-300">
                {telemetry.visibleChunks}/{telemetry.totalChunks}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#f4f1ea]/50">Entidades</div>
              <div className="font-mono-num text-sm font-bold text-[#f4f1ea]">
                {telemetry.activeVehicles}V · {telemetry.activePeds}P
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-white/10 bg-[#0b1017] flex flex-col gap-2">
          {gpHints && (
            <div className="text-[10px] text-[#f4f1ea]/65 tracking-wide text-center">
              D-Pad/Stick: Navegar · Izq/Der barra: Ajustar · {gpHints.confirm}: Elegir · {gpHints.altX}: Restablecer · {gpHints.back}: Cerrar
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              data-gp-action="reset"
              onClick={onResetDefault}
              className="px-3.5 py-2 rounded-sm border border-white/15 hover:border-white/35 text-xs font-semibold text-[#f4f1ea]/80 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restablecer</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-6 py-2 rounded-sm bg-amber-500 hover:bg-amber-400 text-[#080c12] font-bold text-xs uppercase tracking-wider cursor-pointer transition-colors"
            >
              Aplicar y cerrar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
