// src/utils/hdDivergence.ts
// «Què hi veu l'HD»: les hores en què el model regional d'alta resolució (AROME HD, ICON-D2...) surt del marge dels
// models globals que l'app ja baixa (ECMWF, GFS, ICON i AIFS, els mateixos del gràfic «Pròximes 24 h»).
//
// Fins al 03/12/2026 la targeta comparava una sola hora, la d'ara, amb el `best_match` d'Open-Meteo, que no és un model
// fix: a Barcelona, Vic, Tortosa o Lió era l'ICON (que ja és un dels quatre globals) i a Figueres, Puigcerdà o Perpinyà era
// el mateix AROME HD, de manera que la diferència hi sortia 0,0 per construcció. Ara la finestra va d'ara fins on arriba el
// model regional i la referència és el marge (del més baix al més alt) dels globals a cada hora.
//
// Funcions pures sobre la sèrie que ja dibuixen els gràfics (buildHourlyChartSeries, temperatura corregida per inversió i
// en °C): la mateixa xifra que el gràfic de sobre, sense cap petició de xarxa.
import { REGIONAL_TEMP_FLAG_KEY } from '../constants/regionalModels';
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';
import type { SurfacePrecipType } from './rules/winterRules';
import { buildHourlyChartSeries, CHART_MODEL_KEYS, type ChartModelKey, type HourlyChartPoint, type HourlyChartSeries } from './hourlyChartSeries';

export const HD_LANES = ['temp', 'wind', 'gust', 'precip'] as const;
export type HdLane = (typeof HD_LANES)[number];

/**
 * Quant ha de sortir l'HD del marge dels globals perquè compti (°C, km/h de vent mitjà i de ratxa, mm en una hora). Per
 * sota d'això, una diferència entre models és soroll normal: 1 °C és l'error típic d'un model a 24 h; 5 km/h de vent
 * mitjà i 8 km/h de ratxa, el d'una previsió de vent.
 */
export const HD_THRESHOLDS: Readonly<Record<HdLane, number>> = { temp: 1, wind: 5, gust: 8, precip: 0.5 };

/** Un episodi és «clar» (i fa el titular) si en algun moment surt del marge una vegada i mitja el llindar. */
export const HD_STRONG_FACTOR = 1.5;

/** Mínim de models globals amb dada en una hora per parlar de marge (amb un de sol no n'hi ha). */
const MIN_GLOBALS = 2;

export interface HdRange {
    lo: number;
    hi: number;
}

/**
 * Direcció del vent. Només es compara amb vent de debò a l'HD i a dos globals o més (per sota, la direcció és gairebé
 * soroll) i si gira prou. Octubre-desembre 2026, 12 llocs: amb 10 km/h o més, l'HD en surt 45° o més en un 0-3 % de les
 * hores; amb vent fluix (brises, vents de vall), més sovint, però llavors pesa poc.
 */
export const HD_DIR_MIN_WIND = 10;
export const HD_DIR_THRESHOLD = 45;

/** Un arc de direccions, de `from` a `to` en el sentit de les agulles del rellotge (graus, 0 = nord). */
export interface HdArc {
    from: number;
    to: number;
}

export interface HdDir {
    /** D'on ve el vent a l'HD (graus). */
    hd: number | null;
    /** L'arc més petit que cobreix d'on ve el vent als globals; null amb menys de dos. */
    globals: HdArc | null;
    /** Hi ha vent de HD_DIR_MIN_WIND o més a l'HD i a dos globals o més: es compara, i l'arc és el d'aquests globals. */
    compared: boolean;
    /** Graus que l'HD queda fora de l'arc, si són HD_DIR_THRESHOLD o més; si no, 0. */
    off: number;
}

export interface HdHour {
    time: string;
    isDay: boolean;
    dir: HdDir;
    hd: Record<HdLane, number | null>;
    /** Del més baix al més alt dels globals amb dada; null si n'hi ha menys de dos. */
    globals: Record<HdLane, HdRange | null>;
    /** Quant en surt l'HD: + per sobre del més alt, − per sota del més baix, 0 dins del marge (o per sota del llindar). */
    excess: Record<HdLane, number>;
    /**
     * Quina part del que hi caigués seria neu: 1 neu, 0,5 aiguaneu, 0 pluja (o sense temperatura). És la regla del motor a
     * la línia principal (HourlyChartPoint.precipType), la que decideix la icona i els cm de la resta de l'app, amb els
     * mateixos pesos que engineSnowfall.ts. Amb inversió el motor també hi diu neu.
     */
    snow: number;
}

const SNOW_SHARE: Readonly<Record<SurfacePrecipType, number>> = { snow: 1, inversion: 1, sleet: 0.5, rain: 0 };

/** La part de neu d'una hora (HdHour.snow) a partir del tipus de precipitació del motor. */
export const snowShareOf = (type: SurfacePrecipType | null | undefined): number => (type ? SNOW_SHARE[type] : 0);

export interface HdEpisode {
    lane: HdLane;
    /** 1: l'HD en dona més que tots els globals; −1: menys. */
    sign: 1 | -1;
    /** Primer i últim índex (tots dos inclosos) de `hours`. */
    start: number;
    end: number;
    /** Índex de l'hora on més se n'allunya. */
    peak: number;
    peakExcess: number;
    /** Els valors de l'HD i el marge dels globals durant tot l'episodi. */
    hdRange: HdRange;
    globalRange: HdRange;
    /** Per ordenar: com més se n'allunya (en llindars) i més dura, més amunt. */
    score: number;
}

export interface HdDivergence {
    hours: HdHour[];
    /** De més a menys important (`score`). */
    episodes: HdEpisode[];
    /** Algun episodi surt del marge com a mínim HD_STRONG_FACTOR vegades el llindar. */
    strong: boolean;
    /** Els globals que són el mateix model regional (globalsCopyingHd): no compten al marge ni surten enlloc. */
    copies: ChartModelKey[];
}

const VALUE_OF: Record<HdLane, (p: HourlyChartPoint) => number | null> = {
    temp: p => p.temp,
    wind: p => p.wind,
    gust: p => p.gusts,
    precip: p => p.precip ?? null,
};

/** El valor d'una magnitud en un punt de la sèrie dels gràfics (temperatura, vent mitjà, ratxa o pluja). */
export const hdLaneValue = (p: HourlyChartPoint, lane: HdLane): number | null => VALUE_OF[lane](p);

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const round1 = (v: number): number => Math.round(v * 10) / 10;

/**
 * Es compara amb les xifres que es veuen (dècimes de grau i de mm, km/h enters): amb els valors crus, una hora que es
 * llegeix «12 km/h · globals 5–7 km/h» (11,8 contra 7,1) quedava dins del marge i la del costat, amb les mateixes xifres,
 * en sortia.
 */
const SHOWN_FACTOR: Readonly<Record<HdLane, number>> = { temp: 10, wind: 1, gust: 1, precip: 10 };
const asShown = (v: number | null, lane: HdLane): number | null =>
    isNum(v) ? Math.round(v * SHOWN_FACTOR[lane]) / SHOWN_FACTOR[lane] : null;

const rangeOf = (values: number[]): HdRange | null =>
    values.length < MIN_GLOBALS ? null : { lo: Math.min(...values), hi: Math.max(...values) };

/** Quant surt `value` del marge `range` (0 si hi és dins o si se'n queda a menys de `threshold`). */
export const excessOutside = (value: number | null, range: HdRange | null, threshold: number): number => {
    if (!isNum(value) || !range) return 0;
    if (value - range.hi >= threshold) return round1(value - range.hi);
    if (range.lo - value >= threshold) return round1(value - range.lo);
    return 0;
};

const norm360 = (deg: number): number => ((deg % 360) + 360) % 360;

/** Diferència entre dues direccions (0-180). */
export const angleDiff = (a: number, b: number): number => Math.abs((((a - b) % 360) + 540) % 360 - 180);

/** L'arc més petit que cobreix totes les direccions: el que deixa fora el forat més gran entre dues de veïnes. */
export const arcOf = (dirs: ReadonlyArray<number>): HdArc | null => {
    if (dirs.length < MIN_GLOBALS) return null;
    const sorted = dirs.map(norm360).sort((a, b) => a - b);
    let gap = -1;
    let at = 0;
    sorted.forEach((d, i) => {
        const next = i === sorted.length - 1 ? sorted[0] + 360 : sorted[i + 1];
        if (next - d > gap) { gap = next - d; at = i; }
    });
    return { from: sorted[(at + 1) % sorted.length], to: sorted[at] };
};

/** Amplada d'un arc (0-360). */
export const arcSpan = (arc: HdArc): number => norm360(arc.to - arc.from);

/** Quants graus queda `deg` fora de l'arc (0 si hi és dins). */
export const outsideArc = (deg: number, arc: HdArc): number =>
    norm360(deg - arc.from) <= arcSpan(arc) ? 0 : Math.min(angleDiff(deg, arc.from), angleDiff(deg, arc.to));

const dirOf = (
    p: HourlyChartPoint,
    hdWind: number | null,
    globals: ReadonlyArray<HourlyChartPoint>
): HdDir => {
    const hd = isNum(p.windDir) ? norm360(p.windDir) : null;
    const withDir = globals.filter(g => isNum(g.windDir));
    const windy = withDir.filter(g => (asShown(g.wind, 'wind') ?? 0) >= HD_DIR_MIN_WIND);
    const compared = hd !== null && (hdWind ?? 0) >= HD_DIR_MIN_WIND && windy.length >= MIN_GLOBALS;
    const globalsArc = arcOf((compared ? windy : withDir).map(g => g.windDir as number));
    const out = compared && globalsArc ? outsideArc(hd, globalsArc) : 0;
    return { hd, globals: globalsArc, compared, off: out >= HD_DIR_THRESHOLD ? Math.round(out) : 0 };
};

type ComparisonInput = Readonly<Partial<Record<ChartModelKey, ReadonlyArray<HourlyChartPoint>>>>;

/**
 * Un global que és el MATEIX model regional no és una segona opinió: amb ell dins del marge, l'HD no en pot sortir mai. Passa
 * amb els «seamless» d'Open-Meteo, que a curt termini hi posen el model d'alta resolució del país: `icon_seamless` és ICON-D2
 * a Alemanya (en viu el 07/12/2026, d'ara fins on arriba el regional, a Berlín i Hamburg l'ICON tenia la temperatura, el
 * vent i la ratxa d'ICON-D2 en 50-53 de 56 hores). Amb `gfs_seamless` passava el mateix amb l'HRRR als EUA (44 de 47 hores
 * a Nova York i Denver, i la targeta hi deia que l'HRRR «diu el mateix que els models globals» amb 0 hores fora del marge):
 * per això l'app ara demana `gfs_global` (constants/apiConfig.ts). Les hores que no coincideixen són les últimes, on el
 * seamless ja ha passat al model global.
 *
 * Es decideix per a tota la finestra i no hora a hora: el model surt del marge, de la llegenda i dels gràfics de «Compara
 * els models» a totes les hores (si no, la línia del GFS aniria enganxada a la de l'HRRR mentre la franja no la compta). Que
 * dos models diferents coincideixin en les tres xifres (dècimes de grau i km/h enters) la meitat de les hores no passa.
 */
const COPY_LANES = ['temp', 'wind', 'gust'] as const satisfies ReadonlyArray<HdLane>;
const COPY_MIN_SHARE = 0.5;
const COPY_MIN_HOURS = 3;

/** Els globals que tenen la temperatura, el vent i la ratxa de l'HD en la meitat o més de les hores de la finestra. */
export const globalsCopyingHd = (primary: ReadonlyArray<HourlyChartPoint>, comparison: ComparisonInput): ChartModelKey[] =>
    CHART_MODEL_KEYS.filter(k => {
        let compared = 0;
        let same = 0;
        for (let i = 0; i < primary.length && primary[i].regional; i++) {
            const g = comparison[k]?.[i];
            if (!g) continue;
            const pairs = COPY_LANES.map(lane => [asShown(VALUE_OF[lane](primary[i]), lane), asShown(VALUE_OF[lane](g), lane)]);
            if (!pairs.every(([a, b]) => isNum(a) && isNum(b))) continue;
            compared++;
            if (pairs.every(([a, b]) => a === b)) same++;
        }
        return compared >= COPY_MIN_HOURS && same >= COPY_MIN_SHARE * compared;
    });

/**
 * Les hores comparables: des de la primera de la sèrie (l'hora d'ara) mentre la línia principal vingui del model regional.
 * La sèrie ha d'estar en °C (els llindars hi estan).
 */
export const buildHdDivergence = (
    primary: ReadonlyArray<HourlyChartPoint>,
    comparison: ComparisonInput | null
): HdDivergence | null => {
    if (!comparison || primary.length === 0 || !primary[0].regional) return null;

    const copies = globalsCopyingHd(primary, comparison);
    const keys = CHART_MODEL_KEYS.filter(k => !copies.includes(k));
    const hours: HdHour[] = [];
    for (let i = 0; i < primary.length && primary[i].regional; i++) {
        const p = primary[i];
        const hd = {} as HdHour['hd'];
        const globals = {} as HdHour['globals'];
        const excess = {} as HdHour['excess'];
        for (const lane of HD_LANES) {
            const value = asShown(VALUE_OF[lane](p), lane);
            const others = keys
                .map(k => comparison[k]?.[i])
                .map(point => (point ? asShown(VALUE_OF[lane](point), lane) : null))
                .filter(isNum);
            hd[lane] = value;
            globals[lane] = rangeOf(others);
            excess[lane] = excessOutside(hd[lane], globals[lane], HD_THRESHOLDS[lane]);
        }
        const globalPoints = keys.map(k => comparison[k]?.[i]).filter((g): g is HourlyChartPoint => !!g);
        hours.push({
            time: p.time, isDay: p.isDay, dir: dirOf(p, hd.wind, globalPoints), hd, globals, excess, snow: snowShareOf(p.precipType),
        });
    }

    // Sense cap hora amb marge de temperatura no hi ha res a comparar (els globals no han arribat).
    if (!hours.some(h => h.globals.temp)) return null;

    const episodes: HdEpisode[] = [];
    for (const lane of HD_LANES) {
        let start = -1;
        const close = (end: number) => {
            const run = hours.slice(start, end + 1);
            let peak = start;
            run.forEach((h, k) => { if (Math.abs(h.excess[lane]) > Math.abs(hours[peak].excess[lane])) peak = start + k; });
            const hdValues = run.map(h => h.hd[lane]).filter(isNum);
            const ranges = run.map(h => h.globals[lane]).filter((r): r is HdRange => r !== null);
            const peakExcess = hours[peak].excess[lane];
            episodes.push({
                lane,
                sign: peakExcess > 0 ? 1 : -1,
                start,
                end,
                peak,
                peakExcess,
                hdRange: { lo: Math.min(...hdValues), hi: Math.max(...hdValues) },
                globalRange: { lo: Math.min(...ranges.map(r => r.lo)), hi: Math.max(...ranges.map(r => r.hi)) },
                score: (Math.abs(peakExcess) / HD_THRESHOLDS[lane]) * (1 + 0.1 * Math.min(run.length, 10)),
            });
            start = -1;
        };
        hours.forEach((h, i) => {
            const sign = Math.sign(h.excess[lane]);
            const prevSign = i > 0 ? Math.sign(hours[i - 1].excess[lane]) : 0;
            if (start !== -1 && sign !== prevSign) close(i - 1);
            if (sign !== 0 && start === -1) start = i;
        });
        if (start !== -1) close(hours.length - 1);
    }
    episodes.sort((a, b) => b.score - a.score || a.start - b.start);

    return { hours, episodes, strong: episodes.some(isStrongEpisode), copies };
};

/** L'episodi és una diferència clara: en algun moment surt del marge HD_STRONG_FACTOR vegades el llindar o més. */
export const isStrongEpisode = (e: HdEpisode): boolean =>
    Math.abs(e.peakExcess) >= HD_STRONG_FACTOR * HD_THRESHOLDS[e.lane];

/**
 * Els models globals que han arribat a la finestra (un model sense cap dada no surt enlloc), sense els que són el mateix
 * model regional (HdDivergence.copies).
 */
export const globalsWithData = (d: HdDivergence, series: HourlyChartSeries): ChartModelKey[] =>
    CHART_MODEL_KEYS.filter(k => !d.copies.includes(k) && d.hours.some((_, i) => {
        const p = series.comparison?.[k]?.[i];
        return !!p && hdLaneValue(p, 'temp') !== null;
    }));

/** Cap model regional no passa de 60 h; el límit només evita llegir la setmana sencera si una marca falla. */
export const HD_MAX_HOURS = 72;

/**
 * Índexs de `hourly` d'ara (l'hora de `current.time`) fins a l'última hora seguida que ve del model regional; buit si
 * l'hora d'ara no hi és o no ve del regional.
 */
export const hdWindowIndices = (hourly: Record<string, unknown> | null | undefined, currentTime: unknown): number[] => {
    const times = hourly?.time;
    const flags = hourly?.[REGIONAL_TEMP_FLAG_KEY];
    if (!Array.isArray(times) || !Array.isArray(flags) || typeof currentTime !== 'string' || currentTime.length < 13) return [];
    const prefix = currentTime.slice(0, 13);
    const start = times.findIndex(t => typeof t === 'string' && t.startsWith(prefix));
    if (start === -1) return [];
    const out: number[] = [];
    for (let i = start; i < times.length && out.length < HD_MAX_HOURS && flags[i] === 1; i++) out.push(i);
    return out;
};

/** La sèrie dels gràfics (en °C) de la finestra del model regional, o null si no n'hi ha. */
export const buildHdSeries = (weatherData: ExtendedWeatherData | null | undefined): HourlyChartSeries | null => {
    const indices = hdWindowIndices(weatherData?.hourly as Record<string, unknown> | undefined, weatherData?.current?.time);
    if (!weatherData || indices.length === 0) return null;
    const series = buildHourlyChartSeries(weatherData, indices, 'C');
    return series.primary.length > 0 ? series : null;
};

/** Hores en què l'HD és dins del marge dels globals en totes les magnituds (les que no tenen marge no compten). */
export const hoursInsideCount = (d: HdDivergence): number =>
    d.hours.filter(h => HD_LANES.every(lane => h.excess[lane] === 0)).length;
