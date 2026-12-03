import { Map, Clock, ChevronRight } from 'lucide-react';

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
  /** Amb la interfície per pestanyes el Radar és a la barra: aquí no es repeteix. */
  showRadar?: boolean;
}

// L'estrella ja no és aquí: va amb Compartir a dalt de la targeta (vegeu PlaceActions). Al costat de «Hora a hora», amb
// la mateixa pell, es llegia com part d'aquell botó.
export const WeatherActionButtons = ({
  onShowRadar,
  onShowRegionalModel,
  regionalAccess = null, // DOCTRINA RISC ZERO: Valor per defecte segur
  showRadar = true,
}: WeatherActionButtonsProps) => {
  if (!showRadar && !regionalAccess) return null;

  // SPATIAL UI: Classes base per crear l'efecte de botó físic de panell de control
  const BUTTON_BASE = "relative overflow-hidden flex-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all duration-300 flex items-center justify-center gap-2 active:scale-95 shadow-[inset_0_1px_4px_rgba(255,255,255,0.1)] group";
  const MATRIX_BG = "absolute inset-0 z-0 opacity-[0.05] pointer-events-none bg-[linear-gradient(to_right,#ffffff_1px,transparent_1px),linear-gradient(to_bottom,#ffffff_1px,transparent_1px)] bg-[size:8px_8px]";
  // Focus del teclat ben visible (abans, només l'anell per defecte del navegador), com els xips i les rajoles de l'app.
  const FOCUS_RING = "focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60";

  return (
    <div className="flex gap-2 pt-2 relative z-10 w-full">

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

      {/* PREVISIÓ HORA A HORA DEL MODEL D'ALTA RESOLUCIÓ (AROME HD / ICON-D2 / HRRR / HRDPS...). Diu què obre i, a la
          dreta, el model i la resolució (és l'únic lloc d'Ara que els diu), amb la fletxa dels altres elements que obren
          alguna cosa. Sol a la fila i a tota l'amplada: en una línia; si no hi cap (320 px en francès, un model de nom
          llarg), el model baixa a sota, a l'esquerra. El verd queda per als estats. */}
      {regionalAccess && (
        <button
          type="button"
          onClick={onShowRegionalModel}
          aria-haspopup="dialog"
          className={`relative overflow-hidden flex-1 min-w-0 min-h-[48px] flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#0a0b10]/80 border border-white/10 text-left shadow-[inset_0_1px_4px_rgba(255,255,255,0.05)] transition-all duration-200 hover:bg-white/10 hover:border-white/20 active:bg-white/[0.12] active:scale-[0.98] ${FOCUS_RING}`}
        >
          <div className={MATRIX_BG}></div>
          <Clock aria-hidden="true" className="relative z-10 w-4 h-4 shrink-0 text-cyan-300" />
          <span className="relative z-10 flex-1 min-w-0 flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-sm font-semibold leading-tight text-slate-100">{regionalAccess.title}</span>
            {/* L'espai separa les dues parts al nom que llegeix el lector de pantalla ("Hora a hora AROME HD · 1,5 km"). */}
            {' '}
            <span className="text-[11px] font-medium leading-tight text-slate-400 truncate">{regionalAccess.detail}</span>
          </span>
          <ChevronRight aria-hidden="true" className="relative z-10 w-4 h-4 shrink-0 text-slate-400" />
        </button>
      )}

    </div>
  );
};
