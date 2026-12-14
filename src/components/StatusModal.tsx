import React from 'react';
import { getGamepadMenuHints } from '../game/gamepadMenu';
import type { HudSnapshot } from '../game/types';

interface StatusModalProps {
  hud: HudSnapshot;
  isFullscreen?: boolean;
  onResume: () => void;
  onOpenMap: () => void;
  onOpenSettings: () => void;
  onToggleFullscreen: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
}

export const StatusModal: React.FC<StatusModalProps> = ({
  hud,
  isFullscreen,
  onResume,
  onOpenMap,
  onOpenSettings,
  onToggleFullscreen,
  onRestart,
  onReturnTitle,
}) => {
  if (hud.phase !== 'paused' && hud.phase !== 'gameover') return null;

  const isGameOver = hud.phase === 'gameover';
  const titleText = isGameOver
    ? hud.endReason === 'busted'
      ? 'Arrestado en Caldas'
      : 'Fuera de combate'
    : 'Juego en pausa';

  const subtitleText = isGameOver
    ? hud.endReason === 'busted'
      ? 'La patrulla cerró el perímetro urbano.'
      : 'Tu salud llegó a cero. Puedes volver a intentarlo desde el Parque Principal.'
    : 'Simulación pausada sobre Caldas, Antioquia.';

  const mins = Math.floor(hud.elapsedSec / 60);
  const secs = Math.floor(hud.elapsedSec % 60);
  const timeFormatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  const gpHints = hud.gamepadConnected
    ? getGamepadMenuHints(hud.gamepadProfile ?? 'xbox')
    : null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(8, 12, 18, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-heading"
    >
      <div
        data-gp-menu="status"
        className="w-full max-w-md rounded-lg border border-white/15 bg-[#0f151e] p-6 shadow-2xl"
      >
        <h2
          id="modal-heading"
          className={`font-display text-4xl font-extrabold tracking-wide ${
            isGameOver ? 'text-red-400' : 'text-[#f4f1ea]'
          }`}
        >
          {titleText}
        </h2>
        <p className="mt-1.5 text-sm text-[#f4f1ea]/75">{subtitleText}</p>

        <div className="mt-5 grid grid-cols-3 gap-3 border-y border-white/10 py-4">
          <div>
            <div className="text-[11px] text-[#f4f1ea]/60">Efectivo</div>
            <div className="font-mono-num text-xl font-bold text-emerald-400">
              ${Math.round(hud.cash)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#f4f1ea]/60">Misiones</div>
            <div className="font-mono-num text-xl font-bold text-amber-400">
              {hud.completedMissionsCount}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#f4f1ea]/60">Tiempo</div>
            <div className="font-mono-num text-xl font-bold text-[#f4f1ea]">
              {timeFormatted}
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2.5">
          {!isGameOver && (
            <>
              <button
                type="button"
                data-gp-default="true"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onResume();
                }}
                className="w-full py-2.5 px-4 rounded bg-amber-500 hover:bg-amber-400 text-[#0b0f14] font-semibold text-sm transition-colors cursor-pointer"
              >
                Reanudar partida
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onOpenMap();
                }}
                className="w-full py-2.5 px-4 rounded bg-white/10 hover:bg-white/15 text-[#f4f1ea] font-semibold text-sm transition-colors cursor-pointer"
              >
                Mapa 1:1 de Caldas [G]
              </button>
            </>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenSettings();
            }}
            className="w-full py-2.5 px-4 rounded bg-white/10 hover:bg-white/15 text-[#f4f1ea] font-semibold text-sm transition-colors cursor-pointer"
          >
            Opciones gráficas y rendimiento [O]
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleFullscreen();
            }}
            className="w-full py-2.5 px-4 rounded bg-white/10 hover:bg-white/15 text-[#f4f1ea] font-semibold text-sm transition-colors cursor-pointer"
          >
            {isFullscreen ? 'Salir de pantalla completa [F11]' : 'Pantalla completa [F11]'}
          </button>
          <button
            type="button"
            data-start={isGameOver ? 'true' : undefined}
            data-gp-default={isGameOver ? 'true' : undefined}
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            className={`w-full py-2.5 px-4 rounded font-semibold text-sm transition-colors cursor-pointer ${
              isGameOver
                ? 'bg-amber-500 hover:bg-amber-400 text-[#0b0f14]'
                : 'bg-white/10 hover:bg-white/15 text-[#f4f1ea]'
            }`}
          >
            {isGameOver ? 'Intentar de nuevo' : 'Reiniciar en Parque Principal'}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onReturnTitle();
            }}
            className="w-full py-2.5 px-4 rounded border border-white/15 hover:bg-white/5 text-[#f4f1ea]/80 text-sm font-medium transition-colors cursor-pointer"
          >
            Menú principal
          </button>
        </div>

        {gpHints && (
          <div className="mt-4 pt-3 border-t border-white/10 text-[11px] text-[#f4f1ea]/65 flex items-center justify-between gap-2">
            <span>D-Pad / Stick: Navegar</span>
            <span>
              {gpHints.confirm}: Elegir {!isGameOver ? `· ${gpHints.back}: Reanudar` : ''}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
