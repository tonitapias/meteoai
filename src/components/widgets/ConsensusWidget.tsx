// src/components/widgets/ConsensusWidget.tsx
// «Què hi veu l'HD» (Previsió): on el model regional d'alta resolució surt del marge dels models globals, d'ara fins on
// arriba. Primer, una sola resposta (un titular sense xifres i una frase amb l'hora on més se n'allunya); després, una fila
// per magnitud amb una paraula («igual», «més fortes») i, si hi ha diferència clara, una franja fina que diu quan. Cada fila
// obre «Hora a hora» en aquella magnitud; el botó de sota obre «Compara els models».
//
// Fins al 04/12/2026 (v3.76.0) eren carrils de 19 px impossibles de tocar al mòbil, una llegenda, fins a tres moments amb
// xifres, una nota i la temperatura d'ara: 34 línies i 37 xifres en una pantalla. Abans del 03/12/2026, «AROME HD contra el
// global» comparava només l'hora d'ara amb el best_match d'Open-Meteo (vegeu utils/hdDivergence.ts).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Droplet, Snowflake, Thermometer, Wind, type LucideIcon } from 'lucide-react';
import type { Language } from '../../translations';
import type { WeatherUnit } from '../../utils/formatters';
import { globalsWithData, type HdDivergence, type HdLane } from '../../utils/hdDivergence';
import type { HourlyChartSeries } from '../../utils/hourlyChartSeries';
import { MATRIX_BG } from './widgetStyles';
import { axisMarks, buildHdSummary, cellColor, fill, HD_DELTA_CLASS, hdStrings, isSnowLane, kindColor } from './hdDivergenceText';
import { HdHourlyModal } from './HdHourlyModal';
import { ChartsThumb, DetailButton } from '../DetailButton';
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
/** «36 km/h» o «de 15,2 a 15,6°» no es parteixen: si no hi caben, salten sencers a la línia de sota. */
const NUMBER_CHUNK = /([−-]?\d[\d,.]*(?:–[−-]?\d[\d,.]*)?°?(?: (?:km\/h|mm|cm))?)/g;
const keepTogether = (text: string): React.ReactNode =>
  text.split(NUMBER_CHUNK).map((part, i) => (i % 2 === 1 ? <span key={i} className="whitespace-nowrap">{part}</span> : part));

const ROW_FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-400/60';

const LANE_ICON: Record<HdLane, LucideIcon> = { temp: Thermometer, wind: Wind, gust: Wind, precip: Droplet };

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
  const globalsCount = useMemo(() => globalsWithData(divergence, series).length, [divergence, series]);
  const snowLane = useMemo(() => isSnowLane(divergence), [divergence]);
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

  // La línia de la miniatura de «Compara els models», del color de la diferència del titular.
  const accent = summary.kind === 'inside' ? '#a5b4fc' : kindColor(summary.kind);

  return (
    <>
      <section
        aria-labelledby="hd-divergence-title"
        className="relative w-full overflow-hidden rounded-[2rem] border border-white/[0.07] bg-gradient-to-b from-[#0e1018] to-[#0a0b11]"
      >
        <div className={MATRIX_BG}></div>

        <div className="relative z-10 xl:grid xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          {/* La resposta: què hi veu l'HD (sense xifres) i, a sota, una hora amb la seva xifra i la dels models globals. */}
          <header className={`${PAD_X} flex flex-col gap-2 pt-4 pb-3.5 md:pt-5 xl:col-start-1 xl:row-start-1 xl:pt-6 xl:pb-4`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-indigo-300">
                {summary.eyebrow}{summary.resolution && <> <span className="whitespace-nowrap normal-case">{summary.resolution}</span></>}
              </span>
              <span className="font-mono text-[11px] tracking-[0.08em] text-slate-400">{summary.horizon}</span>
            </div>
            <h2 id="hd-divergence-title" className="text-[21px] font-semibold leading-tight text-slate-50 xl:text-[26px]">
              {summary.headline}
            </h2>
            <p className="text-sm leading-relaxed text-slate-300 xl:text-[15px]">{keepTogether(summary.sub)}</p>
          </header>

          {/* Una fila per magnitud (tota la fila es toca): la paraula diu com és l'HD; la franja, quan. */}
          <div className="xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:border-l xl:border-white/[0.06] xl:pt-5 xl:pb-3">
            {summary.hasStrips && (
              <div className={`${PAD_X} flex items-center gap-3`} aria-hidden="true">
                <span className="w-5 shrink-0" />
                <span className="relative h-4 flex-1">
                  {marks.map(m => (
                    <span
                      key={m.index}
                      className={`absolute top-0 whitespace-nowrap font-mono text-[10px] xl:text-[11px] ${m.strong ? 'text-slate-200' : 'text-slate-400'}`}
                      style={{ left: `${(m.index / n) * 100}%` }}
                    >
                      {m.label}
                    </span>
                  ))}
                </span>
                <span className="w-4 shrink-0" />
              </div>
            )}
            {summary.rows.map(row => {
              const Icon = row.lane === 'precip' && snowLane ? Snowflake : LANE_ICON[row.lane];
              const tone = row.strip ? HD_DELTA_CLASS[row.kind] : null;
              return (
                <button
                  key={row.lane}
                  type="button"
                  onClick={() => openModal({ kind: 'hours', lane: row.lane, focus: row.focus })}
                  aria-label={row.aria}
                  className={`group flex min-h-[56px] w-full items-center gap-3 border-t border-white/[0.06] py-2.5 text-left transition-colors hover:bg-white/[0.03] ${PAD_X} ${ROW_FOCUS}`}
                >
                  <Icon className={`h-5 w-5 shrink-0 ${tone ?? 'text-slate-500'}`} aria-hidden="true" />
                  <span className="flex min-w-0 flex-1 flex-col gap-2">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="text-[15px] font-semibold text-slate-100">{row.name}</span>
                      <span className={`text-sm font-semibold ${tone ?? 'text-slate-400'}`}>{row.word}</span>
                    </span>
                    {row.strip && (
                      <span className="flex gap-px xl:gap-[2px]" aria-hidden="true">
                        {divergence.hours.map((h, i) => (
                          <span
                            key={i}
                            className="h-1.5 flex-1 rounded-[1.5px] xl:h-2"
                            style={{ background: cellColor(row.lane, h.excess[row.lane], h.isDay) }}
                          />
                        ))}
                      </span>
                    )}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-500 transition-colors group-hover:text-slate-300" aria-hidden="true" />
                </button>
              );
            })}
          </div>

          {/* «Compara els models»: el botó dels detalls grans (DetailButton), amb una miniatura de gràfic. */}
          <div className={`${PAD_X} border-t border-white/[0.06] pt-3.5 pb-4 xl:col-start-1 xl:row-start-2 xl:self-end xl:border-t-0 xl:pt-0 xl:pb-6`}>
            <DetailButton
              title={t.compare}
              sub={fill(t.compareSub, { model: regionalModelLabel, n: globalsCount })}
              thumb={<ChartsThumb accent={accent} />}
              onClick={() => openModal({ kind: 'charts' })}
            />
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
