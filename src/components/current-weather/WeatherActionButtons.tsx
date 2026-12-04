import { Map } from 'lucide-react';

interface WeatherActionButtonsProps {
  onShowRadar: () => void;
}

// Només el botó Radar de la targeta, per a la interfície sense pestanyes (amb pestanyes, el Radar és a la barra).
// L'estrella va amb Compartir a dalt de la targeta (vegeu PlaceActions). Fins al 04/12/2026 també hi havia el botó
// «Hora a hora · AROME HD · 1,5 km ›», que obria el mateix que el botó del peu de l'evolució horària: era repetit.
export const WeatherActionButtons = ({ onShowRadar }: WeatherActionButtonsProps) => {
  // SPATIAL UI: Classes base per crear l'efecte de botó físic de panell de control
  const BUTTON_BASE = "relative overflow-hidden flex-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all duration-300 flex items-center justify-center gap-2 active:scale-95 shadow-[inset_0_1px_4px_rgba(255,255,255,0.1)] group";
  const MATRIX_BG = "absolute inset-0 z-0 opacity-[0.05] pointer-events-none bg-[linear-gradient(to_right,#ffffff_1px,transparent_1px),linear-gradient(to_bottom,#ffffff_1px,transparent_1px)] bg-[size:8px_8px]";

  return (
    <div className="flex gap-2 pt-2 relative z-10 w-full">
      <button
        onClick={onShowRadar}
        className={`${BUTTON_BASE} bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 text-indigo-200 hover:text-indigo-100 hover:shadow-[0_0_15px_rgba(99,102,241,0.3)]`}
      >
        <div className={MATRIX_BG}></div>
        <Map className="w-4 h-4 relative z-10 group-hover:scale-110 transition-transform duration-300 drop-shadow-[0_0_5px_rgba(99,102,241,0.5)]" />
        <span className="relative z-10">RADAR</span>
      </button>
    </div>
  );
};
