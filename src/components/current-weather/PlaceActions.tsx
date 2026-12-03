import { Share2, Star } from 'lucide-react';

interface PlaceActionsProps {
  /** Nom del grup per al lector de pantalla ("Aquest lloc"). */
  groupLabel: string;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  favoriteLabels: { add: string; remove: string };
  /** Sense, només hi ha l'estrella. */
  onShare?: () => void;
  shareLabel: string;
  className?: string;
}

const FOCUS_RING = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-400/60';
const BUTTON = `w-11 h-11 flex items-center justify-center transition-colors duration-200 active:bg-white/[0.12] cursor-pointer ${FOCUS_RING}`;

/**
 * Les dues accions del lloc, juntes en una sola peça: desar-lo (l'estrella) i compartir-lo. Abans l'estrella era al peu de
 * la targeta, amb la mateixa pell i a la mateixa fila que «Hora a hora», i es llegia com part d'aquell botó; i Compartir
 * era a dalt, sol. Ara totes dues parlen del lloc i viuen al costat del seu nom (a dalt a la dreta de la targeta).
 * Desat, l'estrella i la vora es tornen ambre (com les estrelles de la llista de favorits del cercador).
 */
export const PlaceActions = ({ groupLabel, isFavorite, onToggleFavorite, favoriteLabels, onShare, shareLabel, className = '' }: PlaceActionsProps) => (
  <div
    role="group"
    aria-label={groupLabel}
    className={`flex rounded-xl border bg-[#0a0b10]/85 overflow-hidden shadow-[inset_0_1px_4px_rgba(255,255,255,0.05)] transition-colors duration-300 ${isFavorite ? 'border-amber-400/35' : 'border-white/10'} ${className}`}
  >
    <button
      type="button"
      onClick={onToggleFavorite}
      aria-label={isFavorite ? favoriteLabels.remove : favoriteLabels.add}
      aria-pressed={isFavorite}
      className={`${BUTTON} ${isFavorite ? 'bg-amber-400/[0.12] text-amber-400 hover:bg-amber-400/20' : 'text-slate-400 hover:bg-white/10 hover:text-amber-400'}`}
    >
      <Star aria-hidden="true" className={`w-[18px] h-[18px] ${isFavorite ? 'fill-amber-400' : ''}`} />
    </button>
    {onShare && (
      <>
        <span aria-hidden="true" className={`w-px ${isFavorite ? 'bg-amber-400/30' : 'bg-white/10'}`} />
        <button
          type="button"
          onClick={onShare}
          aria-label={shareLabel}
          title={shareLabel}
          className={`${BUTTON} text-slate-400 hover:bg-white/10 hover:text-cyan-300`}
        >
          <Share2 aria-hidden="true" className="w-[18px] h-[18px]" />
        </button>
      </>
    )}
  </div>
);
