// src/components/widgets/HdHourlyModal.tsx
// Detall «Hora a hora» de «Què hi veu l'HD»: per a cada hora de la finestra del model regional, la barra del marge dels
// globals (del més baix al més alt) i el punt de l'HD, de color quan en surt. Les mateixes hores i xifres que el carril de
// la targeta (la primera fila és l'«ara» de la targeta). Substitueix ConsensusModal, que obria l'hora de l'API de les 18 h
// mentre la targeta mostrava el valor «current» (dues xifres diferents per a «ara»).
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Navigation2, X } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import type { Language } from '../../translations';
import { getSafeLocale, type WeatherUnit } from '../../utils/formatters';
import { HD_LANES, type HdDir, type HdDivergence, type HdLane } from '../../utils/hdDivergence';
import { windArrowRotation } from '../../utils/windDial';
import {
  cellKind, dirArcText, dirNote, dirText, fill, formatExcess, formatLaneRange, formatLaneValue, HD_DELTA_CLASS, hdStrings,
  hourText, isSnowLane, kindColor, laneDomain, laneNames
} from './hdDivergenceText';

interface HdHourlyModalProps {
  divergence: HdDivergence;
  initialLane: HdLane;
  /** Hora (índex de `divergence.hours`) que s'ha de veure en obrir-lo: el principi del moment tocat. */
  focusIndex: number;
  lang: Language | string;
  unit: WeatherUnit;
  model: string;
  onClose: () => void;
}

/** "divendres 4" / "Friday 4". */
const dayHeading = (isoTime: string, lang: Language | string): string => {
  const [y, m, d] = isoTime.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Intl.DateTimeFormat(getSafeLocale(lang as Language), { weekday: 'long', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d, 12)));
};

/**
 * Al detall «Vent»: d'on ve el vent a l'HD (fletxa cap on va i punt cardinal) i, a sota, als globals. Turquesa si gira
 * prou; gris si hi ha poc vent per comparar-la.
 */
const DirCell: React.FC<{ dir: HdDir; lang: Language | string }> = ({ dir, lang }) => (
  <span className="w-[3.25rem] shrink-0 leading-tight">
    <span className={`flex items-center gap-1 text-[12px] font-semibold tabular-nums ${dir.off > 0 ? 'text-teal-300' : dir.compared ? 'text-slate-200' : 'text-slate-400'}`}>
      {dir.hd !== null ? (
        <>
          <Navigation2 className="h-3 w-3 shrink-0" style={{ transform: `rotate(${windArrowRotation(dir.hd)}deg)` }} aria-hidden="true" />
          {dirText(dir.hd, lang)}
        </>
      ) : '—'}
    </span>
    <span className="block whitespace-nowrap text-[11px] text-slate-400">{dir.globals ? dirArcText(dir.globals, lang) : '—'}</span>
  </span>
);

const CHIP = 'inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-full border text-xs font-semibold transition-colors';

export const HdHourlyModal: React.FC<HdHourlyModalProps> = ({
  divergence: d, initialLane, focusIndex, lang, unit, model, onClose
}) => {
  const [lane, setLane] = useState<HdLane>(initialLane);
  const dialogRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useDialogFocus(true, dialogRef);
  const titleId = useId();
  const panelId = useId();

  const t = hdStrings(lang);
  const names = useMemo(() => laneNames(d, lang), [d, lang]);
  const snow = lane === 'precip' && isSnowLane(d);
  const format = { lang, unit };
  const domain = useMemo(() => laneDomain(d, lane), [d, lane]);
  const pos = (v: number) => ((v - domain.min) / (domain.max - domain.min)) * 100;
  const outCount = (l: HdLane) => d.hours.filter(h => h.excess[l] !== 0).length;
  const laneKind = (l: HdLane) => {
    const top = d.episodes.find(e => e.lane === l);
    return top ? cellKind(l, top.peakExcess) : 'inside';
  };

  // En obrir-lo, l'hora del moment tocat al mig de la llista. Es mou la llista i no la pàgina (scrollIntoView també
  // desplaçaria la pàgina de darrere).
  useEffect(() => {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(`[data-hour="${focusIndex}"]`);
    if (!list || !row) return;
    list.scrollTop = Math.max(0, row.offsetTop - list.clientHeight / 2 + row.offsetHeight / 2);
  }, [focusIndex]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 text-slate-100 antialiased sm:items-center sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      {/* Alçada en % de l'overlay i no en dvh, com els altres fulls (motors antics sense dvh). */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[92%] min-h-0 w-full max-w-lg flex-col rounded-t-3xl border-t border-slate-200/15 bg-[#0c0d14] shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)] outline-none sm:max-h-full sm:rounded-3xl sm:border"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 px-5 pt-5 pb-3">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-indigo-300">{fill(t.hours.eyebrow, { model })}</p>
            <h2 id={titleId} className="mt-1 text-xl font-semibold tracking-[-0.01em]">{names[lane]}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-300 transition-colors hover:bg-white/5 hover:text-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div role="tablist" aria-label={t.hours.tabs} className="flex shrink-0 flex-wrap gap-2 px-5 pb-3">
          {HD_LANES.map(l => {
            const count = outCount(l);
            return (
              <button
                key={l}
                type="button"
                role="tab"
                aria-selected={l === lane}
                aria-controls={panelId}
                onClick={() => setLane(l)}
                className={`${CHIP} ${l === lane ? 'border-white/15 bg-white/[0.06] text-slate-100' : 'border-white/[0.06] text-slate-400 hover:text-slate-200'}`}
              >
                {names[l]}
                {/* Un punt del color del moment més clar: aquesta magnitud surt del marge en algun moment. */}
                {count > 0 && <span className="h-2 w-2 rounded-full" style={{ background: kindColor(laneKind(l)) }} aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        <p className="shrink-0 px-5 pb-3 text-xs leading-snug text-slate-400">
          {fill(t.hours.note, { model })}
          {lane === 'wind' && <> {dirNote(lang, model)}</>}
        </p>

        <div
          ref={listRef}
          id={panelId}
          role="tabpanel"
          aria-labelledby={titleId}
          className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-white/[0.06] pb-4"
        >
          {d.hours.map((h, i) => {
            const newDay = i === 0 || h.time.slice(0, 10) !== d.hours[i - 1].time.slice(0, 10);
            const hd = h.hd[lane];
            const range = h.globals[lane];
            const excess = h.excess[lane];
            const kind = cellKind(lane, excess);
            return (
              <React.Fragment key={h.time}>
                {newDay && (
                  <div className="sticky top-0 z-10 border-b border-white/[0.06] bg-[#0c0d14] px-5 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-slate-300">
                    {dayHeading(h.time, lang)}
                  </div>
                )}
                <div data-hour={i} className={`flex items-center gap-2.5 px-5 py-1.5 ${excess !== 0 ? 'bg-white/[0.035]' : ''}`}>
                  <span className={`w-11 shrink-0 font-mono text-xs tabular-nums ${i === 0 ? 'text-cyan-300' : h.isDay ? 'text-slate-300' : 'text-slate-400'}`}>
                    {i === 0 ? t.nowShort : hourText(h.time, lang)}
                  </span>
                  <span className="relative h-4 flex-1" aria-hidden="true">
                    <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/[0.06]" />
                    {range && (
                      <span
                        className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-slate-400/35"
                        style={{ left: `${pos(range.lo)}%`, width: `${pos(range.hi) - pos(range.lo)}%`, minWidth: 4 }}
                      />
                    )}
                    {hd !== null && (
                      <span
                        className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[#0c0d14]"
                        style={{ left: `${pos(hd)}%`, background: kind === 'inside' ? '#e2e8f0' : kindColor(kind) }}
                      />
                    )}
                  </span>
                  {lane === 'wind' && <DirCell dir={h.dir} lang={lang} />}
                  <span className={`${lane === 'wind' ? 'w-[7.25rem]' : 'w-[8.5rem]'} shrink-0 text-right leading-tight`}>
                    <span className="block text-[13px] font-semibold text-slate-100 tabular-nums">
                      {hd !== null ? formatLaneValue(lane, hd, snow, format) : '—'}
                      {excess !== 0 && (
                        <span className={`ml-1.5 font-mono text-[11px] font-normal ${HD_DELTA_CLASS[kind]}`}>{formatExcess(lane, excess, snow, format)}</span>
                      )}
                    </span>
                    <span className="block text-[11px] text-slate-400 tabular-nums">
                      {range ? fill(t.moment.globals, { range: formatLaneRange(lane, range, snow, format) }) : '—'}
                    </span>
                  </span>
                </div>
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
};
