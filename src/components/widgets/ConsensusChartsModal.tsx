// src/components/widgets/ConsensusChartsModal.tsx
// «Compara els models» de «Què hi veu l'HD»: un gràfic per magnitud (temperatura, vent, ratxes, pluja) de la mateixa
// finestra que les franges de la targeta, amb el llenguatge dels gràfics de Previsió: el model regional en color, els
// globals en gris fi (cadascun amb el seu traç), la franja del seu marge i, en punts de color, les hores en què l'HD en
// surt. Tocar o passar per sobre d'un gràfic tria l'hora als quatre alhora; en repòs, l'hora d'ara. Al mòbil, un sota
// l'altre; a l'ordinador, en una graella de 2×2.
//
// Fins al 03/12/2026 eren quatre gràfics de 1000 px d'amplada fixa (desplaçament lateral al mòbil) de les 24 h següents,
// amb la sèrie GLOBAL (best_match) que la majoria de vegades era un dels altres models repetit.
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import type { Language } from '../../translations';
import { formatDecimal, type WeatherUnit } from '../../utils/formatters';
import { SNOW_CM_PER_MM, snowCmFromWater } from '../../utils/precipKind';
import { toUserTemp } from '../../utils/temperatureDetail';
import {
  CHART_BAND_FILL, CHART_MODEL_DOT, CHART_MODEL_LINE, CHART_MODEL_STYLE
} from '../../constants/chartColors';
import { dayChangeIndices, nightRuns } from '../../utils/chartTimeMarks';
import { globalsWithData, HD_LANES, hdLaneValue, type HdDivergence, type HdLane } from '../../utils/hdDivergence';
import type { ChartModelKey, HourlyChartSeries } from '../../utils/hourlyChartSeries';
import { DashSample } from '../SmartChartLegend';
import {
  cellKind, fill, formatLaneValue, HD_LANE_COLOR, hdStrings, hourLabel, isSnowLane, kindColor, laneDomain, laneNames, laneNumber,
  precipUnit, weekdayShort
} from './hdDivergenceText';

interface ConsensusChartsModalProps {
  divergence: HdDivergence;
  /** La sèrie dels gràfics (°C) de les mateixes hores que `divergence`. */
  series: HourlyChartSeries;
  lang: Language | string;
  unit: WeatherUnit;
  model: string;
  onClose: () => void;
}

const LANE_COLOR = HD_LANE_COLOR;

const SURFACE = '#0c0d14';
const PAD_LEFT = 4;
const PAD_RIGHT = 34;
const PAD_TOP = 8;
const PAD_BOTTOM = 18;

/** Amplada real del contenidor: el gràfic es dibuixa a mida (les lletres no s'encongeixen com amb un viewBox fix). */
const useWidth = (ref: React.RefObject<HTMLElement | null>): number => {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect.width;
      if (w) setWidth(w);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
};

/**
 * Al mòbil, 136 px d'alçada; on hi ha lloc (la graella de 2×2 de l'ordinador o una tauleta), proporcionals a l'amplada,
 * de 150 a 210 px. Fins al 04/12/2026 feien 136 px a tot arreu, en una sola columna de 768 px: a l'ordinador el modal
 * quedava estret al mig de la pantalla i el quart gràfic, tallat a sota.
 */
const chartHeight = (width: number): number =>
  width < 440 ? 136 : Math.round(Math.min(210, Math.max(150, width * 0.36)));

/** Amplada de la graella de 2×2 (el `lg` de Tailwind). */
const GRID_MIN_WIDTH = 1024;
/** Tot el que no és gràfic dins del modal de 2×2 (capçalera, llegenda, hora triada, títols i marges), en px. */
const GRID_CHROME = 310;

/** La mida de la finestra: a l'ordinador, les dues files de gràfics hi han de cabre senceres (un portàtil de 650 px). */
const readViewport = () => ({ width: window.innerWidth, height: window.innerHeight });
const useViewport = (): { width: number; height: number } => {
  const [size, setSize] = useState(readViewport);
  useEffect(() => {
    const onResize = () => setSize(readViewport());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
};

interface LaneChartProps {
  lane: HdLane;
  d: HdDivergence;
  series: HourlyChartSeries;
  models: ChartModelKey[];
  selected: number;
  onSelect: (index: number) => void;
  lang: Language | string;
  unit: WeatherUnit;
  model: string;
  title: string;
  /** El màxim d'alçada perquè la graella hi càpiga sencera (sense límit fora de la graella). */
  maxHeight: number;
}

const LaneChart: React.FC<LaneChartProps> = ({ lane, d, series, models, selected, onSelect, lang, unit, model, title, maxHeight }) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const width = Math.max(useWidth(wrapRef), 240);
  const height = Math.min(chartHeight(width), maxHeight);
  const n = d.hours.length;
  const snow = lane === 'precip' && isSnowLane(d);
  const format = { lang, unit };

  const domain = useMemo(() => laneDomain(d, lane), [d, lane]);
  const modelValues = useMemo(
    () => models.map(key => ({
      key,
      values: d.hours.map((_, i) => {
        const p = series.comparison?.[key]?.[i];
        return p ? hdLaneValue(p, lane) : null;
      }),
    })),
    [models, d.hours, series.comparison, lane]
  );

  const plotW = width - PAD_LEFT - PAD_RIGHT;
  const plotH = height - PAD_TOP - PAD_BOTTOM;
  const x = (i: number) => PAD_LEFT + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
  const y = (v: number) => PAD_TOP + (1 - (v - domain.min) / (domain.max - domain.min)) * plotH;
  const step = n > 1 ? plotW / (n - 1) : plotW;

  const linePath = (values: ReadonlyArray<number | null>): string => {
    let path = '';
    let pen = false;
    values.forEach((v, i) => {
      if (v === null) { pen = false; return; }
      path += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return path;
  };

  // La franja del marge, tram a tram (on hi ha marge): per dalt el més alt, per baix el més baix.
  const bandPath = (() => {
    let path = '';
    let run: number[] = [];
    const flush = () => {
      if (run.length > 0) {
        const top = run.map(i => `${x(i).toFixed(1)},${y(d.hours[i].globals[lane]!.hi).toFixed(1)}`);
        const bottom = [...run].reverse().map(i => `${x(i).toFixed(1)},${y(d.hours[i].globals[lane]!.lo).toFixed(1)}`);
        path += `M${top.join('L')}L${bottom.join('L')}Z`;
      }
      run = [];
    };
    d.hours.forEach((h, i) => { if (h.globals[lane]) run.push(i); else flush(); });
    flush();
    return path;
  })();

  // Tres marques rodones i equidistants a l'eix (la del mig i una a cada costat, al mateix pas), en les unitats que es
  // veuen (°C o °F, km/h de 5 en 5 si l'escala és ampla, mm o cm amb un decimal); la posició es calcula tornant-les a les
  // unitats de la sèrie. Arrodonir cada marca pel seu compte donava «5 · 10 · 20» i línies de guia desiguals.
  const ticks = useMemo(() => {
    const toShown = (v: number) => (lane === 'temp' ? toUserTemp(v, unit) : lane === 'precip' && snow ? snowCmFromWater(v) : v);
    const fromShown = (v: number) => (lane === 'temp' ? (unit === 'F' ? ((v - 32) * 5) / 9 : v) : lane === 'precip' && snow ? v / SNOW_CM_PER_MM : v);
    const lo = toShown(domain.min);
    const hi = toShown(domain.max);
    const span = hi - lo;
    const unitStep = (lane === 'wind' || lane === 'gust') && span >= 15 ? 5 : lane === 'precip' ? 0.1 : 1;
    const round = (v: number) => Math.round(Math.round(v / unitStep) * unitStep * 10) / 10;
    const mid = round(lo + span * 0.5);
    const step = Math.max(unitStep, round(span * 0.38));
    const shown = [...new Set([mid - step, mid, mid + step].map(round))]
      .filter(v => v >= lo && v <= hi && (lane !== 'precip' || v >= 0));
    return shown.map(v => ({ value: fromShown(v), label: lane === 'precip' ? formatDecimal(v, lang, 1, true) : String(v).replace('-', '−') }));
  }, [domain, lane, unit, snow, lang]);

  const pick = (clientX: number, target: SVGSVGElement) => {
    const rect = target.getBoundingClientRect();
    if (rect.width === 0 || n === 0) return;
    const local = ((clientX - rect.left) / rect.width) * width;
    onSelect(Math.max(0, Math.min(n - 1, Math.round((local - PAD_LEFT) / step))));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const next = e.key === 'ArrowLeft' ? selected - 1 : e.key === 'ArrowRight' ? selected + 1
      : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
    if (next === null) return;
    e.preventDefault();
    onSelect(Math.max(0, Math.min(n - 1, next)));
  };

  const hdAt = d.hours[selected]?.hd[lane] ?? null;
  const unitLabel = lane === 'temp' ? `°${unit}` : lane === 'precip' ? precipUnit(snow) : 'km/h';

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold text-slate-100">{title} <span className="font-normal text-slate-400">· {unitLabel}</span></h3>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] tabular-nums">
          <span className="whitespace-nowrap">
            <span style={{ color: LANE_COLOR[lane] }}>{model}</span>{' '}
            <span className="text-slate-100">{hdAt !== null ? formatLaneValue(lane, hdAt, snow, format) : '—'}</span>
          </span>
          {modelValues.map(m => {
            const v = m.values[selected];
            return (
              <span key={m.key} className="whitespace-nowrap">
                <span className="text-slate-400">{CHART_MODEL_STYLE[m.key].label}</span>{' '}
                <span className="text-slate-200">{v !== null ? laneNumber(lane, v, snow, format) : '—'}</span>
              </span>
            );
          })}
        </div>
      </div>
      <div ref={wrapRef} className="w-full">
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          tabIndex={0}
          aria-label={`${title} · ${model}, ${models.map(k => CHART_MODEL_STYLE[k].label).join(', ')}`}
          className="block touch-pan-y cursor-crosshair rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
          onPointerDown={e => pick(e.clientX, e.currentTarget)}
          onPointerMove={e => { if (e.pointerType === 'mouse' || e.buttons > 0) pick(e.clientX, e.currentTarget); }}
          onKeyDown={onKeyDown}
        >
          {nightRuns(d.hours).map(r => (
            <rect
              key={`n${r.start}`}
              x={Math.max(PAD_LEFT, x(r.start) - step / 2)}
              y={PAD_TOP}
              width={Math.min(x(r.end) + step / 2, PAD_LEFT + plotW) - Math.max(PAD_LEFT, x(r.start) - step / 2)}
              height={plotH}
              fill="rgba(255,255,255,0.025)"
            />
          ))}
          {ticks.map(tick => (
            <g key={tick.label}>
              <line x1={PAD_LEFT} x2={PAD_LEFT + plotW} y1={y(tick.value)} y2={y(tick.value)} stroke="#ffffff" strokeOpacity="0.05" strokeDasharray="3 4" />
              <text x={width - 2} y={y(tick.value) + 3.5} textAnchor="end" fontSize="10" fontFamily="ui-monospace, monospace" fill="#64748b">{tick.label}</text>
            </g>
          ))}
          {dayChangeIndices(d.hours).map(i => (
            <g key={`d${i}`}>
              <line x1={x(i)} x2={x(i)} y1={PAD_TOP} y2={PAD_TOP + plotH} stroke="#ffffff" strokeOpacity="0.1" />
              <text x={x(i) + 3} y={height - 5} fontSize="10" fontFamily="ui-monospace, monospace" fill="#cbd5e1">{weekdayShort(d.hours[i].time, lang)}</text>
            </g>
          ))}
          <text x={PAD_LEFT} y={height - 5} fontSize="10" fontFamily="ui-monospace, monospace" fill="#67e8f9">{hdStrings(lang).nowShort}</text>

          {bandPath && <path d={bandPath} fill={CHART_BAND_FILL} stroke="none" />}
          {modelValues.map(m => (
            <path
              key={m.key}
              d={linePath(m.values)}
              fill="none"
              stroke={CHART_MODEL_LINE}
              strokeWidth="1.2"
              strokeOpacity="0.65"
              strokeLinecap="round"
              strokeDasharray={CHART_MODEL_STYLE[m.key].dash}
            />
          ))}
          <path d={linePath(d.hours.map(h => h.hd[lane]))} fill="none" stroke={LANE_COLOR[lane]} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          {d.hours.map((h, i) => {
            const v = h.hd[lane];
            if (v === null || h.excess[lane] === 0) return null;
            return <circle key={`o${i}`} cx={x(i)} cy={y(v)} r="2.8" fill={kindColor(cellKind(lane, h.excess[lane]))} stroke={SURFACE} strokeWidth="1" />;
          })}

          <line x1={x(selected)} x2={x(selected)} y1={PAD_TOP} y2={PAD_TOP + plotH} stroke="#ffffff" strokeOpacity="0.35" strokeDasharray="3 3" />
          {modelValues.map(m => {
            const v = m.values[selected];
            return v === null ? null : <circle key={`s${m.key}`} cx={x(selected)} cy={y(v)} r="2.6" fill={CHART_MODEL_DOT} stroke={SURFACE} strokeWidth="1.2" />;
          })}
          {hdAt !== null && <circle cx={x(selected)} cy={y(hdAt)} r="4" fill={LANE_COLOR[lane]} stroke={SURFACE} strokeWidth="1.5" />}
        </svg>
      </div>
    </section>
  );
};

export const ConsensusChartsModal: React.FC<ConsensusChartsModalProps> = ({ divergence: d, series, lang, unit, model, onClose }) => {
  const [selected, setSelected] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(true, dialogRef);
  const titleId = useId();

  const t = hdStrings(lang);
  const names = useMemo(() => laneNames(d, lang), [d, lang]);
  // Els globals que han arribat (un model sense cap dada no surt ni a la llegenda ni als gràfics).
  const models = useMemo(() => globalsWithData(d, series), [d, series]);
  const viewport = useViewport();
  const maxHeight = viewport.width >= GRID_MIN_WIDTH
    ? Math.max(136, Math.floor((viewport.height - GRID_CHROME) / 2))
    : Number.POSITIVE_INFINITY;
  const last = d.hours[d.hours.length - 1].time;
  const when = selected === 0
    ? `${t.nowShort} · ${hourLabel(d.hours[0].time, lang)}`
    : hourLabel(d.hours[selected].time, lang);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 text-slate-100 antialiased sm:items-center sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[92%] min-h-0 w-full max-w-3xl flex-col rounded-t-3xl lg:max-w-6xl border-t border-slate-200/15 bg-[#0c0d14] shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)] outline-none sm:max-h-full sm:rounded-3xl sm:border"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 px-5 pt-5 pb-3 sm:px-7 sm:pt-6">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-indigo-300">{fill(t.charts.eyebrow, { when: hourLabel(last, lang) })}</p>
            <h2 id={titleId} className="mt-1 text-xl font-semibold tracking-[-0.01em] sm:text-2xl">{t.compare}</h2>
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

        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-white/[0.06] px-5 pb-3 text-xs text-slate-300 sm:px-7">
          {models.map(k => (
            <span key={k} className="inline-flex items-center gap-1.5"><DashSample dash={CHART_MODEL_STYLE[k].dash} />{CHART_MODEL_STYLE[k].label}</span>
          ))}
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3.5 rounded-sm bg-slate-400/30" aria-hidden="true" />{t.charts.band}</span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-7">
          <div className="flex flex-col gap-1 lg:flex-row lg:items-baseline lg:gap-4">
            <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-slate-400 tabular-nums" aria-live="polite">
              <span className={selected === 0 ? 'text-cyan-300' : 'text-slate-200'}>{when}</span>
            </p>
            <p className="text-xs text-slate-500">{t.charts.hint}</p>
          </div>
          {/* Al mòbil, un gràfic sota l'altre; a l'ordinador, una graella de 2×2 que hi cap sencera. */}
          <div className="mt-4 flex flex-col gap-6 pb-2 lg:grid lg:grid-cols-2 lg:gap-x-10 lg:gap-y-7">
            {HD_LANES.map(lane => (
              <LaneChart
                key={lane}
                lane={lane}
                d={d}
                series={series}
                models={models}
                selected={selected}
                onSelect={setSelected}
                lang={lang}
                unit={unit}
                model={model}
                title={names[lane]}
                maxHeight={maxHeight}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
