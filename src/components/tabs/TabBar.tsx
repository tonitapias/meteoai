// src/components/tabs/TabBar.tsx
// La barra de pestanyes del tauler.
// - 'bottom' (mòbil i tauleta): fixa a baix, on arriba el polze. Es pinta a <body> (portal): així cap context
//   d'apilament del tauler (el peu és z-20) no la tapa, i els modals (z-50/z-100) sí que la cobreixen.
// - 'top' (escriptori, a partir de 1024 px): sota la capçalera i enganxada a dalt en fer scroll; a baix, en una
//   pantalla ampla, quedaria lluny i estranya.
// Patró de pestanyes d'ARIA: fletxes, Inici i Fi mouen el focus i activen la pestanya. El Radar no és una pestanya
// (no té panell: obre el modal de sempre), per això va fora del tablist, al final.
//
// Com es veu (04/12/2026, «Consola + finestra del radar»): abans les pestanyes eren icona i nom en gris, sense vora
// ni fons, i passaven per etiquetes; el Radar pesava el mateix que una pestanya. Ara:
// - Les quatre pestanyes van dins d'un mateix marc (es llegeixen com un control) i la triada s'encén: vora i fons
//   cian, una mica de llum i una ratlla lluminosa a dalt. Sense animacions.
// - El Radar és de la família dels botons que obren un detall gran (DetailButton: «Compara els models», «Hora a
//   hora»): el to índigo, una miniatura d'un mapa amb pluja, núvols, un llamp i el punt del lloc, i a l'escriptori
//   la línia «Pluja, llamps, satèl·lit i més capes» i la fletxa. Al mòbil no hi cap la línia (la llegeix el lector
//   de pantalla): la insígnia de capes, la mateixa icona del botó de capes del mapa, diu que a dins n'hi ha més.
// - El fons de la barra és opac: amb el 95 % d'abans, el text del tauler que passava per sota es transparentava dins
//   del marc de les pestanyes.
import { useId, useRef, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronRight, CloudSun, Layers, LayoutGrid, SunMoon, type LucideIcon } from 'lucide-react';
import type { TranslationType } from '../../translations';
import { DASHBOARD_TABS, panelElementId, tabElementId, type DashboardTab } from './dashboardTabs';

const TAB_ICONS: Record<DashboardTab, LucideIcon> = {
  now: CloudSun,
  forecast: CalendarDays,
  detail: LayoutGrid,
  sky: SunMoon,
};

interface TabBarProps {
  active: DashboardTab;
  /** Pestanyes que ja tenen el panell muntat: només aquestes porten aria-controls (cap id penjat). */
  mounted: ReadonlySet<DashboardTab>;
  onSelect: (tab: DashboardTab) => void;
  onRadar: () => void;
  strings: TranslationType['tabs'];
  /** On va la barra: fixa a baix (mòbil i tauleta, per defecte) o enganxada a dalt (escriptori). */
  placement?: 'bottom' | 'top';
  /** Amb un modal obert: ni clics ni teclat (el modal la tapa; amb el Tab s'hi podria arribar igualment). */
  inert?: boolean;
  /** S'amaga del tot (mentre s'escriu al cercador, que el teclat del mòbil la faria pujar damunt dels resultats). */
  concealed?: boolean;
}

// Comú a les dues posicions.
const PANEL = 'flex rounded-[18px] border border-white/[0.09] bg-white/[0.025]';
const TAB = 'relative flex items-center justify-center border font-semibold leading-none transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-400/60';
const TAB_ON = 'border-sky-400/45 bg-sky-500/[0.14] text-sky-100 shadow-[inset_0_1px_0_rgba(125,211,252,0.18),0_0_16px_rgba(56,189,248,0.16)]';
const TAB_OFF = 'border-transparent text-slate-300 hover:bg-white/5 hover:text-slate-100';
const LED = 'absolute -top-px left-1/2 -ml-[9px] h-0.5 w-[18px] rounded-full';
const RADAR = 'border border-indigo-500/45 bg-indigo-500/[0.14] transition-colors hover:bg-indigo-500/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70';
// La quadrícula de la targeta principal, en petit, com a fons del mapa de la miniatura.
const THUMB = 'block shrink-0 overflow-hidden bg-[#0a1222] bg-[linear-gradient(to_right,rgba(255,255,255,0.06)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.06)_1px,transparent_1px)] bg-[size:6px_6px]';

// Les classes de cada lloc: a baix, icona damunt del nom (cinc botons a 320 px); a dalt, icona i nom en línia.
// Per sota de 360 px tot s'estreny (Radar de 64 px, marc i marges mínims, lletra d'11,5 px) perquè l'etiqueta més llarga
// («Previsión» i «Prévision», 51 px) hi càpiga sencera: a 320 px cada pestanya fa 56 px. A 360, amb lletra de 12 px,
// 54 px en 58 (sense farciment lateral: amb 2 px a cada costat, «Prévisions» es tallava i «Previsión» hi cabia just).
const PLACEMENT = {
  bottom: {
    bar: 'fixed inset-x-0 bottom-0 z-40 font-sans border-t border-white/10 bg-[#05060A] shadow-[0_-8px_24px_rgba(0,0,0,0.5)] pb-[env(safe-area-inset-bottom)]',
    row: 'max-w-5xl mx-auto flex items-stretch gap-1 min-[360px]:gap-1.5 px-2 py-[7px]',
    list: `${PANEL} flex-1 min-w-0 p-0.5 min-[360px]:p-1 min-[360px]:gap-0.5`,
    tab: `${TAB} flex-1 min-w-0 min-h-[50px] flex-col gap-[5px] rounded-[14px] text-[11.5px] min-[360px]:text-xs`,
    radar: `${RADAR} relative shrink-0 w-16 min-[360px]:w-[84px] flex flex-col items-center justify-center gap-[5px] rounded-2xl min-[360px]:rounded-[18px] text-xs font-semibold leading-none text-indigo-100`,
    thumb: `${THUMB} h-6 w-[38px] rounded-md min-[360px]:h-[29px] min-[360px]:w-[46px] min-[360px]:rounded-[7px]`,
  },
  top: {
    bar: 'sticky top-0 z-30 -mx-4 md:-mx-6 mb-6 px-4 md:px-6 font-sans border-b border-white/10 bg-[#05060A] shadow-[0_8px_24px_rgba(0,0,0,0.45)]',
    row: 'flex items-center gap-4 py-2.5',
    list: `${PANEL} gap-0.5 p-1`,
    tab: `${TAB} min-h-[42px] gap-[9px] px-[18px] rounded-[13px] text-sm`,
    radar: `${RADAR} ml-auto shrink-0 w-[340px] min-h-[56px] flex items-center gap-3 py-[7px] pl-2 pr-3.5 rounded-2xl text-left`,
    thumb: `${THUMB} h-[38px] w-[60px] rounded-[9px]`,
  },
} as const;

/** El mapa de la miniatura del Radar: costa, una taca de pluja (verd, groc i vermell), núvols, un llamp i el lloc. */
function RadarThumb() {
  return (
    <svg viewBox="0 0 60 38" aria-hidden="true" className="block h-full w-full">
      <path d="M0 27 C9 25 13 29 21 26 S35 18 42 20 S54 15 60 16" fill="none" stroke="#475569" strokeWidth="1.3" />
      <path d="M38 3 C45 1 55 4 58 9 C60 13 54 15 49 13 C45 15 39 13 38 10 C35 9 35 4 38 3 Z" fill="#e2e8f0" fillOpacity="0.24" />
      <g transform="rotate(-15 22 15)">
        <ellipse cx="22" cy="15" rx="11" ry="6" fill="#16a34a" fillOpacity="0.9" />
        <ellipse cx="24" cy="14" rx="5.5" ry="3.2" fill="#eab308" />
        <circle cx="25" cy="13.6" r="1.6" fill="#ef4444" />
      </g>
      <path d="M47 17 l-3 5 h3.5 l-2.5 5" fill="none" stroke="#fbbf24" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="31" cy="26" r="4.4" fill="none" stroke="#7dd3fc" strokeOpacity="0.6" />
      <circle cx="31" cy="26" r="2.1" fill="#7dd3fc" />
    </svg>
  );
}

export default function TabBar({ active, mounted, onSelect, onRadar, strings, placement = 'bottom', inert = false, concealed = false }: TabBarProps) {
  const css = PLACEMENT[placement];
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const radarSubId = useId();
  const top = placement === 'top';

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = DASHBOARD_TABS.length - 1;
    let next: number;
    switch (event.key) {
      case 'ArrowRight': next = index === last ? 0 : index + 1; break;
      case 'ArrowLeft': next = index === 0 ? last : index - 1; break;
      case 'Home': next = 0; break;
      case 'End': next = last; break;
      default: return;
    }
    event.preventDefault();
    onSelect(DASHBOARD_TABS[next]);
    tabRefs.current[next]?.focus();
  };

  if (typeof document === 'undefined') return null;

  const bar = (
    <div className={concealed ? `${css.bar} hidden` : css.bar} inert={inert}>
      <div className={css.row}>
        <div role="tablist" aria-label={strings.label} className={css.list}>
          {DASHBOARD_TABS.map((tab, index) => {
            const selected = tab === active;
            const Icon = TAB_ICONS[tab];
            return (
              <button
                key={tab}
                ref={(el) => { tabRefs.current[index] = el; }}
                type="button"
                role="tab"
                id={tabElementId(tab)}
                aria-selected={selected}
                aria-controls={mounted.has(tab) ? panelElementId(tab) : undefined}
                tabIndex={selected ? 0 : -1}
                onClick={() => onSelect(tab)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                className={`${css.tab} ${selected ? TAB_ON : TAB_OFF}`}
              >
                <span aria-hidden="true" className={`${LED} ${selected ? 'bg-sky-400 shadow-[0_0_8px_#38bdf8]' : 'bg-transparent'}`} />
                <Icon aria-hidden="true" className={`w-5 h-5 shrink-0 ${selected ? 'text-sky-300' : 'text-slate-400'}`} />
                <span className="max-w-full truncate">{strings[tab]}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onRadar}
          aria-label={strings.radarAria}
          aria-describedby={radarSubId}
          className={css.radar}
        >
          <span aria-hidden="true" className={css.thumb}><RadarThumb /></span>
          {top ? (
            <>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-[15px] font-semibold leading-tight text-indigo-50">{strings.radar}</span>
                <span id={radarSubId} className="text-xs leading-snug text-indigo-300">{strings.radarSub}</span>
              </span>
              <ChevronRight aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-indigo-300" />
            </>
          ) : (
            <>
              <span>{strings.radar}</span>
              <span id={radarSubId} className="sr-only">{strings.radarSub}</span>
              <span aria-hidden="true" className="absolute -top-1.5 -right-1 flex h-5 w-5 items-center justify-center rounded-full border border-indigo-400/75 bg-[#1e1b4b] text-indigo-200">
                <Layers className="h-3 w-3" strokeWidth={2.2} />
              </span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  return placement === 'bottom' ? createPortal(bar, document.body) : bar;
}
