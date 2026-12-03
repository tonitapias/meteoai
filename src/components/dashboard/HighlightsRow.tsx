// src/components/dashboard/HighlightsRow.tsx
// Els destacats d'Ara (interfície per pestanyes): pressió, aire, lluna, visibilitat i, els dies que n'hi ha, el fenomen
// del planeta (utils/detailTeaser.ts), amb el mateix valor que el seu giny. Cada fila porta a la pestanya on hi ha el
// giny; la del planeta, com sempre, n'obre la fitxa.
// Una llista de lectures, com un panell d'instruments: l'etiqueta en mono a l'esquerra i el valor a la dreta (o a sota,
// si no hi cap). Abans eren xips de mida diferent que feien files desiguals (1-2-1) i en lletra normal, l'única peça
// d'Ara fora del llenguatge de la targeta.
// Sense blur, filtres ni animacions contínues (mòbils modestos).
import { ChevronRight, Eye, Flame, Gauge, Leaf, Moon, Mountain, Thermometer, Waves, Wind } from 'lucide-react';
import type { TranslationType } from '../../translations';
import type { DetailTeaserItem, DetailTeaserKey } from '../../utils/detailTeaser';
import type { PlanetEntry, PlanetHeadlineIcon } from '../../utils/planetNav';
import { CycloneIcon } from '../planet/CycloneIcon';
import type { DashboardTab } from '../tabs/dashboardTabs';
import { MATRIX_BG } from '../widgets/widgetStyles';

const ITEM_ICONS: Record<DetailTeaserKey, typeof Gauge | typeof CycloneIcon> = {
  planet: CycloneIcon,
  pressure: Gauge,
  air: Leaf,
  moon: Moon,
  visibility: Eye,
};

const PLANET_ICONS: Record<PlanetHeadlineIcon, typeof Gauge | typeof CycloneIcon> = {
  cyclone: CycloneIcon,
  heat: Thermometer,
  flood: Waves,
  fire: Flame,
  volcano: Mountain,
  wind: Wind,
  pressure: Gauge,
};

/** On és el giny de cada fila. */
const ITEM_TAB: Record<DetailTeaserKey, DashboardTab> = {
  pressure: 'detail',
  air: 'detail',
  visibility: 'detail',
  moon: 'sky',
  planet: 'sky',
};

/** L'etiqueta de cada lectura, en l'idioma de la interfície. */
const ITEM_LABEL: Record<DetailTeaserKey, keyof TranslationType['tabs']> = {
  planet: 'readoutPlanet',
  pressure: 'readoutPressure',
  air: 'readoutAir',
  moon: 'readoutMoon',
  visibility: 'readoutVisibility',
};

interface HighlightsRowProps {
  items: DetailTeaserItem[];
  strings: TranslationType['tabs'];
  onGoTo: (tab: DashboardTab) => void;
  onOpenPlanet: (entry: PlanetEntry) => void;
}

export function HighlightsRow({ items, strings, onGoTo, onOpenPlanet }: HighlightsRowProps) {
  if (items.length === 0) return null;

  return (
    <nav aria-label={strings.highlights} className="relative overflow-hidden rounded-[1.25rem] border border-white/[0.08] bg-black/40">
      <div className={MATRIX_BG} aria-hidden="true" />
      <ul className="relative z-10 divide-y divide-white/[0.06]">
        {items.map((item) => {
          const planet = item.key === 'planet';
          const Icon = planet && item.icon ? PLANET_ICONS[item.icon] : ITEM_ICONS[item.key];
          const tab = ITEM_TAB[item.key];
          const entry = planet ? item.entry : undefined;
          const label = strings[ITEM_LABEL[item.key]];
          const value = item.value ?? item.text;
          // El fenomen del planeta, sobri: només la icona i l'etiqueta en to d'avís.
          const tone = planet ? 'text-rose-300' : 'text-slate-400';
          return (
            <li key={item.key}>
              <button
                type="button"
                onClick={() => (entry ? onOpenPlanet(entry) : onGoTo(tab))}
                // El nom diu l'etiqueta, el valor i on porta ("Pressió 1032 hPa · Detall"); el del planeta, el titular.
                aria-label={entry ? `${label}: ${value}` : `${label} ${value} · ${strings[tab]}`}
                className="w-full min-h-[46px] px-3.5 py-2 flex items-center gap-2.5 text-left cursor-pointer transition-colors hover:bg-white/[0.04] active:bg-white/[0.07] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-400/60"
              >
                {/* El valor va al costat de l'etiqueta si hi cap sencer; si no (el titular del planeta, una fase de la lluna
                    llarga a 320 px), baixa a sota i fa servir tota l'amplada de la fila. Abans es quedava a la columna
                    del valor: a 320 px, 96 px d'ample, i el titular del planeta hi feia 5 línies. */}
                <span className="flex-1 min-w-0 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="flex items-center gap-2.5 shrink-0">
                    <Icon aria-hidden="true" className={`w-3.5 h-3.5 shrink-0 ${tone}`} />
                    {/* L'etiqueta més llarga («VISIBILITAT») fa 77 px: al mòbil, 84 px de columna; a partir de 640 px, 104. */}
                    <span className={`w-[5.25rem] sm:w-[6.5rem] font-mono text-[10px] font-black uppercase tracking-[0.15em] ${tone}`}>{label}</span>
                  </span>
                  <span className="grow text-sm font-bold leading-snug text-slate-100">{value}</span>
                </span>
                <ChevronRight aria-hidden="true" className="w-3.5 h-3.5 shrink-0 text-slate-500" />
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
