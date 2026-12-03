// src/components/widgets/ConsensusWidget.tsx
// «Què hi veu l'HD» (Previsió): on el model regional d'alta resolució surt del marge dels models globals, d'ara fins on
// arriba. Un titular amb el fet més clar, un carril hora a hora per magnitud (temperatura, ratxa, pluja) que s'encén on
// l'HD en surt, fins a tres moments per tocar i, al peu, l'hora d'ara i «Compara els models».
//
// Fins al 03/12/2026 era «AROME HD contra el global»: tres xifres de l'hora d'ara contra el best_match d'Open-Meteo, que
// a molts llocs era el mateix ICON o el mateix AROME HD (diferència 0,0 per construcció), i un avís groc «Possible canvi
// brusc en 3h» que saltava amb pluja forta o vent fort en qualsevol dels dos models, no quan discrepaven. Vegeu
// utils/hdDivergence.ts.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, LineChart, Navigation2 } from 'lucide-react';
import type { Language } from '../../translations';
import type { WeatherUnit } from '../../utils/formatters';
import { HD_LANES, type HdDivergence, type HdLane } from '../../utils/hdDivergence';
import type { HourlyChartSeries } from '../../utils/hourlyChartSeries';
import { windArrowRotation } from '../../utils/windDial';
import { MATRIX_BG } from './widgetStyles';
import { axisMarks, buildHdSummary, cellColor, HD_DELTA_CLASS, hdStrings, kindColor } from './hdDivergenceText';
import { HdHourlyModal } from './HdHourlyModal';
import { ConsensusChartsModal } from './ConsensusChartsModal';

interface ConsensusWidgetProps {
  divergence: HdDivergence;
  /** La sèrie dels gràfics (°C) de les mateixes hores, per a «Compara els models». */
  series: HourlyChartSeries;
  lang: Language | string;
  unit: WeatherUnit;
  regionalModelLabel: string;
  resolutionKm: number | null;
}

type ModalState = { kind: 'hours'; lane: HdLane; focus: number } | { kind: 'charts' } | null;

const PAD_X = 'px-4 sm:px-5 md:px-6 xl:px-7';
/** «21–38 km/h», «−2,5°» o «1,4 cm» no es parteixen: si no hi caben, salten sencers a la línia de sota. */
const NUMBER_CHUNK = /([−-]?\d[\d,.]*(?:–[−-]?\d[\d,.]*)?°?(?: (?:km\/h|mm|cm))?)/g;
const keepTogether = (text: string): React.ReactNode =>
  text.split(NUMBER_CHUNK).map((part, i) => (i % 2 === 1 ? <span key={i} className="whitespace-nowrap">{part}</span> : part));

const ROW_FOCUS ='focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-400/60';

export const ConsensusWidget: React.FC<ConsensusWidgetProps> = ({
  divergence, series, lang, unit, regionalModelLabel, resolutionKm
}) => {
  const [modal, setModal] = useState<ModalState>(null);
  const t = hdStrings(lang);

  const summary = useMemo(
    () => buildHdSummary(divergence, { lang, unit, model: regionalModelLabel, resolutionKm }),
    [divergence, lang, unit, regionalModelLabel, resolutionKm]
  );
  const marks = useMemo(() => axisMarks(divergence.hours, lang), [divergence.hours, lang]);
  const n = divergence.hours.length;

  // PROTECCIÓ HISTORY API: el botó enrere del mòbil tanca el detall; un segon toc ràpid no n'apila un altre.
  const openModal = useCallback((next: Exclude<ModalState, null>) => {
    if (modal) return;
    window.history.pushState({ modalOpen: 'consensus' }, '');
    setModal(next);
  }, [modal]);

  const closeModal = useCallback(() => {
    setModal(null);
    if (window.history.state?.modalOpen === 'consensus') window.history.back();
  }, []);

  useEffect(() => {
    if (!modal) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') closeModal(); };
    const onPopState = () => setModal(null);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('popstate', onPopState);
    };
  }, [modal, closeModal]);

  // Bloqueig del scroll de la pàgina de darrere mentre un detall és obert (com la resta de modals).
  const isOpen = modal !== null;
  useEffect(() => {
    if (!isOpen) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = original; };
  }, [isOpen]);

  // Un carril obre el detall en el seu primer episodi (o a l'hora d'ara si no en té cap).
  const openLane = (lane: HdLane) => {
    const first = divergence.episodes.filter(e => e.lane === lane).sort((a, b) => a.start - b.start)[0];
    openModal({ kind: 'hours', lane, focus: first?.start ?? 0 });
  };

  const legend = (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-400">
      {summary.legend.map(item => (
        <li key={item.kind} className="inline-flex items-center gap-1.5">
          <span
            className={`h-2.5 w-2.5 rounded-[2px] ${item.kind === 'inside' ? 'border border-white/[0.12]' : ''}`}
            style={{ background: kindColor(item.kind) }}
            aria-hidden="true"
          />
          {item.label}
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <section
        aria-labelledby="hd-divergence-title"
        className="relative w-full overflow-hidden rounded-[2rem] border border-white/[0.07] bg-gradient-to-b from-[#0e1018] to-[#0a0b11]"
      >
        <div className={MATRIX_BG}></div>

        <div className="relative z-10 xl:grid xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          {/* Titular i frase: el fet més clar de tota la finestra, o que coincideixen. */}
          <header className={`${PAD_X} flex flex-col gap-2.5 pt-4 pb-3.5 md:pt-5 xl:col-start-1 xl:row-start-1 xl:border-r xl:border-white/[0.06] xl:pt-6 xl:pb-5`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-indigo-300">
                {summary.eyebrow}{summary.resolution && <span className="normal-case"> {summary.resolution}</span>}
              </span>
              <span className="font-mono text-[11px] tracking-[0.08em] text-slate-400">{summary.horizon}</span>
            </div>
            <h2 id="hd-divergence-title" className="text-[21px] font-semibold leading-tight text-slate-50 xl:text-[26px]">
              {summary.headline}
            </h2>
            <p className="text-sm leading-relaxed text-slate-300 xl:text-[15px]">{summary.sub}</p>
          </header>

          {/* El carril: una fila per magnitud i una cel·la per hora, de color on l'HD surt del marge dels globals. */}
          <div className={`${PAD_X} flex flex-col gap-1.5 pb-4 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:gap-2 xl:pt-6`}>
            <div className="mb-1.5 hidden items-baseline justify-between gap-4 xl:flex">
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate-400">{t.railTitle}</span>
              {legend}
            </div>
            {HD_LANES.map(lane => (
              <button
                key={lane}
                type="button"
                onClick={() => openLane(lane)}
                aria-label={summary.laneAria[lane]}
                className={`group flex w-full items-center rounded-md py-0.5 ${ROW_FOCUS}`}
              >
                <span className="w-12 shrink-0 text-left font-mono text-[10px] tracking-[0.06em] text-slate-400 group-hover:text-slate-200 xl:w-[92px] xl:text-[11px]">
                  {summary.laneShort[lane]}
                </span>
                <span className="flex flex-1 gap-px xl:gap-[2px]" aria-hidden="true">
                  {divergence.hours.map((h, i) => (
                    <span
                      key={i}
                      className="h-3.5 flex-1 rounded-[2px] xl:h-[26px] xl:rounded-[3px]"
                      style={{ background: cellColor(lane, h.excess[lane], h.isDay) }}
                    />
                  ))}
                </span>
              </button>
            ))}
            <div className="relative ml-12 h-4 xl:ml-[92px]" aria-hidden="true">
              {marks.map(m => (
                <span
                  key={m.index}
                  className={`absolute top-0 whitespace-nowrap font-mono text-[10px] xl:text-[11px] ${m.strong ? 'text-slate-200' : 'text-slate-400'}`}
                  style={{ left: `${(m.index / n) * 100}%` }}
                >
                  {m.label}
                </span>
              ))}
            </div>
            <div className="mt-1 xl:hidden">{legend}</div>
          </div>

          {/* Fins a tres moments, de més a menys clars; cadascun obre el detall hora a hora en aquell tram. */}
          <div className="border-t border-white/[0.06] xl:col-start-1 xl:row-span-2 xl:row-start-2 xl:border-r">
            {summary.moments.map(m => (
              <button
                key={`${m.episode.lane}-${m.episode.start}`}
                type="button"
                onClick={() => openModal({ kind: 'hours', lane: m.episode.lane, focus: m.episode.start })}
                aria-label={m.aria}
                className={`flex w-full items-center gap-3 border-b border-white/[0.06] py-3 text-left transition-colors hover:bg-white/[0.03] ${PAD_X} ${ROW_FOCUS}`}
              >
                <span className="w-[84px] shrink-0 font-mono text-xs leading-snug text-slate-400 xl:w-[140px]">
                  {m.when.split('\n').map((part, i) => (
                    <span key={i} className="block xl:inline">{i > 0 && <span className="hidden xl:inline"> </span>}{part}</span>
                  ))}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-px xl:flex-row xl:flex-wrap xl:items-baseline xl:gap-x-2.5">
                  <span className="text-[15px] font-semibold text-slate-100">{keepTogether(m.what)}</span>
                  <span className="text-[13px] text-slate-400">{keepTogether(m.globals)}</span>
                  {/* En un moment de vent, si l'HD el fa venir d'un altre cantó que els globals. */}
                  {m.dir && (
                    <span className="flex items-center gap-1 text-[12px] text-teal-300 xl:basis-full">
                      <Navigation2 className="h-3 w-3 shrink-0" style={{ transform: `rotate(${windArrowRotation(m.dir.deg)}deg)` }} aria-hidden="true" />
                      {m.dir.text}
                    </span>
                  )}
                </span>
                <span className={`shrink-0 font-mono text-[15px] tabular-nums ${HD_DELTA_CLASS[m.kind]}`}>{m.delta}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
              </button>
            ))}
            {summary.footnote && (
              <div className={`flex items-baseline gap-3 border-b border-white/[0.06] py-3 xl:border-b-0 ${PAD_X}`}>
                <span className="w-[84px] shrink-0 font-mono text-xs text-slate-400 xl:w-[140px]">{summary.footnote.label}</span>
                <span className="text-[13px] leading-snug text-slate-400">{summary.footnote.text}</span>
              </div>
            )}
          </div>

          {/* Peu: la temperatura d'ara (la mateixa hora que la primera cel·la) i el comparador de models. */}
          <div className={`flex items-center justify-between gap-3 py-2.5 ${PAD_X} xl:col-start-2 xl:row-start-3 xl:mx-7 xl:mb-3 xl:self-end xl:border-t xl:border-white/[0.06] xl:px-0`}>
            {summary.now ? (
              <span className="flex min-w-0 flex-col gap-px">
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-slate-400">{summary.now.label}</span>
                <span className="text-[13px] text-slate-300 tabular-nums">
                  {summary.now.value.split(' · ').map((part, i) => (
                    <React.Fragment key={i}>{i > 0 && ' · '}<span className="whitespace-nowrap">{part}</span></React.Fragment>
                  ))}
                </span>
              </span>
            ) : <span />}
            <button
              type="button"
              onClick={() => openModal({ kind: 'charts' })}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-md text-[13px] font-semibold text-indigo-300 transition-colors hover:text-indigo-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400"
            >
              <LineChart className="h-4 w-4" aria-hidden="true" />
              <span>{t.compare}</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* Els detalls van a document.body: dins del tauler, algun contenidor amb transform crea un context d'apilament
          propi i la capçalera de la pàgina (z-50) es pintava per sobre del modal (z-100) quan era visible. */}
      {modal?.kind === 'hours' && createPortal(
        <HdHourlyModal
          divergence={divergence}
          initialLane={modal.lane}
          focusIndex={modal.focus}
          lang={lang}
          unit={unit}
          model={regionalModelLabel}
          onClose={closeModal}
        />,
        document.body
      )}
      {modal?.kind === 'charts' && createPortal(
        <ConsensusChartsModal
          divergence={divergence}
          series={series}
          lang={lang}
          unit={unit}
          model={regionalModelLabel}
          onClose={closeModal}
        />,
        document.body
      )}
    </>
  );
};
