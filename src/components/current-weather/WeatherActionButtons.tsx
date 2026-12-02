import { Map, Star, Clock, ChevronRight } from 'lucide-react';

/** Accés a la previsió hora a hora del model d'alta resolució (RegionalModelModal), amb els textos ja traduïts. */
export interface RegionalHourlyAccess {
  /** Què s'obre: "Hora a hora". */
  title: string;
  /** El model i la resolució que es fan servir de debò: "AROME HD · 1,5 km". */
  detail: string;
}

interface WeatherActionButtonsProps {
  onShowRadar: () => void;
  onShowRegionalModel: () => void;
  /** Sense (fora de cobertura, o la previsió no fa servir el model d'alta resolució), no hi ha botó. */
  regionalAccess?: RegionalHourlyAccess | null;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  /** Etiquetes de l'estrella en l'idioma de la interfície (abans, sempre en català). */
  favoriteLabels?: { add: string; remove: string };
  /** Amb la interfície per pestanyes el Radar és a la barra: aquí no es repeteix. */
  showRadar?: boolean;
}

export const WeatherActionButtons = ({
  onShowRadar,
  onShowRegionalModel,
  regionalAccess = null, // DOCTRINA RISC ZERO: Valor per defecte segur
  isFavorite,
  onToggleFavorite,
  favoriteLabels = { add: 'Afegir als favorits', remove: 'Eliminar favorit' },
  showRadar = true,
}: WeatherActionButtonsProps) => {
  // Sense Radar ni model HD només queda l'estrella: a la dreta, com una acció secundària.
  const onlyFavorite = !showRadar && !regionalAccess;

  // SPATIAL UI: Classes base per crear l'efecte de botó físic de panell de control
  const BUTTON_BASE = "relative overflow-hidden flex-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all duration-300 flex items-center justify-center gap-2 active:scale-95 shadow-[inset_0_1px_4px_rgba(255,255,255,0.1)] group";
  const MATRIX_BG = "absolute inset-0 z-0 opacity-[0.05] pointer-events-none bg-[linear-gradient(to_right,#ffffff_1px,transparent_1px),linear-gradient(to_bottom,#ffffff_1px,transparent_1px)] bg-[size:8px_8px]";
  // Focus del teclat ben visible (abans, només l'anell per defecte del navegador), com els xips i les rajoles de l'app.
  const FOCUS_RING = "focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60";

  return (
    <div className={`flex gap-2 pt-2 relative z-10 w-full ${onlyFavorite ? 'justify-end' : ''}`}>

      {/* BOTÓ RADAR */}
      {showRadar && (
        <button
          onClick={onShowRadar}
          className={`${BUTTON_BASE} bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 text-indigo-200 hover:text-indigo-100 hover:shadow-[0_0_15px_rgba(99,102,241,0.3)]`}
        >
          <div className={MATRIX_BG}></div>
          <Map className="w-4 h-4 relative z-10 group-hover:scale-110 transition-transform duration-300 drop-shadow-[0_0_5px_rgba(99,102,241,0.5)]" />
          <span className="relative z-10">RADAR</span>
        </button>
      )}

      {/* PREVISIÓ HORA A HORA DEL MODEL D'ALTA RESOLUCIÓ (AROME HD / ICON-D2 / HRRR / HRDPS...). Abans era una càpsula
          verda amb el nom del model en majúscules, igual que les etiquetes d'estat, i no semblava un botó: ara diu què
          obre, amb el model i la resolució a sota (és l'únic lloc d'Ara que els diu), amb la pell neutra de l'estrella i
          la fletxa dels altres elements que obren alguna cosa. El verd queda per als estats. */}
      {regionalAccess && (
        <button
          type="button"
          onClick={onShowRegionalModel}
          aria-haspopup="dialog"
          className={`relative overflow-hidden flex-1 min-w-0 min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#0a0b10]/80 border border-white/10 text-left shadow-[inset_0_1px_4px_rgba(255,255,255,0.05)] transition-all duration-200 hover:bg-white/10 hover:border-white/20 active:bg-white/[0.12] active:scale-[0.98] ${FOCUS_RING}`}
        >
          <div className={MATRIX_BG}></div>
          <Clock aria-hidden="true" className="relative z-10 w-4 h-4 shrink-0 text-cyan-300" />
          <span className="relative z-10 flex-1 min-w-0 flex flex-col">
            <span className="text-sm font-semibold leading-tight text-slate-100">{regionalAccess.title}</span>
            {/* L'espai separa les dues línies al nom que llegeix el lector de pantalla ("Hora a hora AROME HD · 1,5 km"). */}
            {' '}
            <span className="text-[11px] font-medium leading-tight text-slate-400 truncate">{regionalAccess.detail}</span>
          </span>
          <ChevronRight aria-hidden="true" className="relative z-10 w-4 h-4 shrink-0 text-slate-400" />
        </button>
      )}

      {/* BOTÓ FAVORITS (Corregit per ser Mobile First: ja no s'amaga a mòbils) */}
      <button
        type="button"
        onClick={onToggleFavorite}
        className={`relative overflow-hidden flex items-center justify-center p-3 min-h-[44px] bg-[#0a0b10]/80 hover:bg-white/10 rounded-xl border border-white/10 text-slate-400 hover:text-amber-400 transition-all duration-300 active:scale-95 shadow-[inset_0_1px_4px_rgba(255,255,255,0.05)] w-[52px] flex-shrink-0 group ${FOCUS_RING}`}
        aria-label={isFavorite ? favoriteLabels.remove : favoriteLabels.add}
        aria-pressed={isFavorite}
      >
        <div className={MATRIX_BG}></div>
        <Star className={`relative z-10 w-5 h-5 transition-all duration-500 ${isFavorite ? 'fill-amber-400 text-amber-400 scale-110 drop-shadow-[0_0_8px_rgba(251,191,36,0.6)]' : 'group-hover:scale-110'}`} />
      </button>

    </div>
  );
};
