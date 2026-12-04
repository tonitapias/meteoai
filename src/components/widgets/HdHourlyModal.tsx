// src/components/widgets/HdHourlyModal.tsx
// Detall «Hora a hora» de «Què hi veu l'HD»: per a cada hora de la finestra del model regional, la barra del marge dels
// globals (del més baix al més alt) i el punt de l'HD, de color quan en surt. Les mateixes hores que les franges de la
// targeta; cada fila de la targeta l'obre a la seva magnitud. Substitueix ConsensusModal, que obria l'hora de l'API de les
// 18 h mentre la targeta mostrava el valor «current» (dues xifres diferents per a «ara»).
//
// 04/12/2026: amb la mateixa cara que la targeta. Pestanyes amb el control segmentat de «Pròximes 24 h»; sota el títol, la
// paraula de la fila («Més fortes que els models globals · 23 de 45 hores fora del marge»); la franja de la targeta com a
// resum; una llegenda amb mostres en lloc d'un paràgraf; i a cada hora que en surt, un traç del color de la diferència
// del marge fins al punt (quant en surt, a cop d'ull), una vora i un fons del mateix color. Les hores de nit, més fosques.
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Navigation2, X } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import type { Language } from '../../translations';
import { getSafeLocale, type WeatherUnit } from '../../utils/formatters';
import { HD_LANES, type HdDir, type HdDivergence, type HdLane } from '../../utils/hdDivergence';
import { windArrowRotation } from '../../utils/windDial';
import {
  axisMarks, buildHdRows, cellColor, cellKind, dirArcText, dirNote, dirText, fill, formatExcess, formatLaneRange,
  formatLaneValue, HD_DELTA_CLASS, HD_LANE_COLOR, hdStrings, hourText, isSnowLane, kindColor, kindTint, laneDomain
} from './hdDivergenceText';

interface HdHourlyModalProps {
  divergence: HdDivergence;
  initialLane: HdLane;
  /** Hora (índex de `divergence.hours`) que s'ha de veure en obrir-lo: on més se n'allunya la fila tocada. */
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

const capitalize = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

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

// El control segmentat de «Pròximes 24 h» (Forecast24h): la mateixa caixa, els mateixos botons i la marca de color a sota.
const SEGMENTS = 'grid grid-cols-4 gap-0.5 rounded-xl border border-white/[0.06] bg-black/35 p-[3px]';
const SEGMENT = 'relative rounded-[9px] py-2.5 text-[13px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400';
const NIGHT_ROW = 'rgba(0,0,0,0.22)';
// Als mòbils de 320 px, 4 px menys de marge a cada costat: la barra de cada hora hi guanya 14 px a la pestanya «Vent».
const PAD = 'px-4 min-[360px]:px-5';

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
  const rows = useMemo(() => buildHdRows(d, lang), [d, lang]);
  const marks = useMemo(() => axisMarks(d.hours, lang), [d.hours, lang]);
  const snowLane = useMemo(() => isSnowLane(d), [d]);
  const snow = lane === 'precip' && snowLane;
  const format = { lang, unit };
  const domain = useMemo(() => laneDomain(d, lane), [d, lane]);
  const pos = (v: number) => ((v - domain.min) / (domain.max - domain.min)) * 100;
  const n = d.hours.length;
  const out = d.hours.filter(h => h.excess[lane] !== 0).length;
  const row = rows[lane];

  // En obrir-lo, l'hora de la fila tocada al mig de la llista. Es mou la llista i no la pàgina (scrollIntoView també
  // desplaçaria la pàgina de darrere).
  useEffect(() => {
    const list = listRef.current;
    const target = list?.querySelector<HTMLElement>(`[data-hour="${focusIndex}"]`);
    if (!list || !target) return;
    list.scrollTop = Math.max(0, target.offsetTop - list.clientHeight / 2 + target.offsetHeight / 2);
  }, [focusIndex]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 text-slate-100 antialiased sm:items-center sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      {/* Alçada en % de l'overlay i no en dvh, com els altres fulls (motors antics sense dvh). A PC, 768 px: la barra de cada
          hora passa de 255 a ~530 px (quant se n'allunya l'HD, més clar); més ample, l'ull viatjaria massa fins a la xifra. */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[92%] min-h-0 w-full max-w-lg flex-col lg:max-w-3xl overflow-hidden rounded-t-3xl border-t border-slate-200/15 bg-[#0c0d14] shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)] outline-none sm:max-h-full sm:rounded-3xl sm:border"
      >
        <header className={`flex shrink-0 items-start justify-between gap-4 pt-5 pb-3 ${PAD}`}>
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-indigo-300">{fill(t.hours.eyebrow, { model })}</p>
            <h2 id={titleId} className="mt-1 text-xl font-semibold tracking-[-0.01em]">{row.name}</h2>
            {/* La paraula de la fila de la targeta, en frase, i quantes hores en surt. */}
            <p className="mt-0.5 text-sm leading-snug">
              <span className={`font-semibold ${row.strip ? HD_DELTA_CLASS[row.kind] : 'text-slate-300'}`}>{capitalize(row.phrase)}</span>
              {/* El recompte no es parteix: si no hi cap, baixa sencer a la línia de sota. */}
              {out > 0 && <span className="text-slate-400"> · <span className="whitespace-nowrap">{fill(t.hours.count, { n: out, m: n })}</span></span>}
            </p>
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

        <div role="tablist" aria-label={t.hours.tabs} className={`mx-4 mb-3 shrink-0 min-[360px]:mx-5 ${SEGMENTS}`}>
          {HD_LANES.map(l => {
            const active = l === lane;
            const r = rows[l];
            return (
              <button
                key={l}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={panelId}
                aria-label={r.name}
                onClick={() => setLane(l)}
                className={`${SEGMENT} ${active ? 'bg-white/[0.08] font-semibold text-slate-100' : 'text-slate-400 hover:bg-white/[0.03] hover:text-slate-200'}`}
              >
                {l === 'precip' && snowLane ? t.tabShort.snow : t.tabShort[l]}
                {/* Un punt del color de la diferència: aquesta magnitud surt clarament del marge en algun moment. */}
                {r.strip && (
                  <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full" style={{ background: kindColor(r.kind) }} aria-hidden="true" />
                )}
                {active && (
                  <span className="absolute bottom-1 left-1/2 -ml-[9px] h-0.5 w-[18px] rounded-full" style={{ background: HD_LANE_COLOR[l] }} aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>

        {/* La franja de la targeta per a aquesta magnitud: tota la finestra d'un cop d'ull. */}
        <div className={`shrink-0 pb-3 ${PAD}`} aria-hidden="true">
          <div className="relative h-4">
            {marks.map(m => (
              <span
                key={m.index}
                className={`absolute top-0 whitespace-nowrap font-mono text-[10px] ${m.strong ? 'text-slate-200' : 'text-slate-400'}`}
                style={{ left: `${(m.index / n) * 100}%` }}
              >
                {m.label}
              </span>
            ))}
          </div>
          <div className="flex gap-px">
            {d.hours.map((h, i) => (
              <span key={i} className="h-2 flex-1 rounded-[1.5px]" style={{ background: cellColor(lane, h.excess[lane], h.isDay) }} />
            ))}
          </div>
        </div>

        {/* Llegenda amb mostres (abans, un paràgraf: «Barra grisa: del global més baix...»). */}
        <div className={`flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 pb-3 text-[11px] text-slate-400 ${PAD}`}>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-5 rounded-full bg-slate-400/30 ring-1 ring-inset ring-slate-300/20" aria-hidden="true" />
            {t.charts.band}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-200" aria-hidden="true" />
            {model}
          </span>
          {row.strip && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-full" style={{ background: kindColor(row.kind) }} aria-hidden="true" />
              {t.hours.out}
            </span>
          )}
          {lane === 'wind' && <span className="basis-full leading-snug">{dirNote(lang, model)}</span>}
        </div>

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
            const isOut = kind !== 'inside';
            const color = kindColor(kind);
            // El traç de la diferència: de la vora del marge que queda més a prop fins al punt de l'HD.
            const edge = isOut && range && hd !== null ? pos(excess > 0 ? range.hi : range.lo) : null;
            return (
              <React.Fragment key={h.time}>
                {newDay && (
                  <div className={`sticky top-0 z-10 border-b border-white/[0.06] bg-[#0c0d14] py-1.5 ${PAD} font-mono text-[11px] uppercase tracking-[0.12em] text-slate-300`}>
                    {dayHeading(h.time, lang)}
                  </div>
                )}
                <div
                  data-hour={i}
                  className={`flex items-center gap-2 py-1.5 min-[360px]:gap-2.5 ${PAD}`}
                  style={isOut
                    ? { background: kindTint(kind, 0.07), boxShadow: `inset 3px 0 0 ${color}` }
                    : h.isDay ? undefined : { background: NIGHT_ROW }}
                >
                  <span className={`w-11 shrink-0 font-mono text-xs tabular-nums ${i === 0 ? 'text-cyan-300' : h.isDay ? 'text-slate-300' : 'text-slate-400'}`}>
                    {i === 0 ? t.nowShort : hourText(h.time, lang)}
                  </span>
                  <span className="relative h-5 flex-1" aria-hidden="true">
                    <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/[0.06]" />
                    {range && (
                      <span
                        className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full bg-slate-400/30 ring-1 ring-inset ring-slate-300/20"
                        style={{ left: `${pos(range.lo)}%`, width: `${pos(range.hi) - pos(range.lo)}%`, minWidth: 6 }}
                      />
                    )}
                    {edge !== null && hd !== null && (
                      <span
                        className="absolute top-1/2 h-0.5 -translate-y-1/2 rounded-full opacity-70"
                        style={{ left: `${Math.min(edge, pos(hd))}%`, width: `${Math.abs(pos(hd) - edge)}%`, background: color }}
                      />
                    )}
                    {hd !== null && (
                      <span
                        className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[#0c0d14] ${isOut ? 'h-3 w-3' : 'h-2.5 w-2.5'}`}
                        style={{ left: `${pos(hd)}%`, background: isOut ? color : '#e2e8f0' }}
                      />
                    )}
                  </span>
                  {lane === 'wind' && <DirCell dir={h.dir} lang={lang} />}
                  <span className={`${lane === 'wind' ? 'w-[7.25rem]' : 'w-[8.5rem]'} shrink-0 text-right leading-tight`}>
                    <span className="block text-[13px] font-semibold text-slate-100 tabular-nums">
                      {hd !== null ? formatLaneValue(lane, hd, snow, format) : '—'}
                      {isOut && (
                        <span className={`ml-1.5 font-mono text-[11px] font-normal ${HD_DELTA_CLASS[kind]}`}>{formatExcess(lane, excess, snow, format)}</span>
                      )}
                    </span>
                    <span className="block text-[11px] text-slate-400 tabular-nums">
                      {range ? fill(t.globalsRange, { range: formatLaneRange(lane, range, snow, format) }) : '—'}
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
