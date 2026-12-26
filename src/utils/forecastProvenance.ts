// src/utils/forecastProvenance.ts
// De quin model surt cada hora de la previsió que es mostra: el panell de depuració (components/DebugPanel.tsx).
//
// La sèrie horària principal és el model regional d'alta resolució a les hores que en porten (REGIONAL_TEMP_FLAG_KEY) i
// el `best_match` d'Open-Meteo a la resta. El best_match NO és un sol model: Open-Meteo hi encadena el millor model del
// lloc fins on arriba i després ECMWF IFS 9 km. Mesurat en viu el 07-12-2026 a 36 punts (humitat, pluja i vent idèntics
// hora a hora): ICON a la major part d'Europa (Barcelona, Sevilla, Madrid, París, Berlín, Roma, Lisboa, Atenes,
// Istanbul, Moscou) fins a ~178 h; Météo-France a Roses i Perpinyà (~106 h); UK Met Office a Londres i Dublín (~165 h);
// MET Norway a Oslo i Copenhaguen, KNMI a Amsterdam i DMI a Varsòvia i Reykjavik (~70 h); JMA a Tòquio i Seül (~72 h);
// NCEP (HRRR i després GFS) als EUA i el Canadà; ECMWF IFS 9 km tota la previsió a Delhi, Sydney, São Paulo, Mèxic,
// Pequín, Anchorage... Entre un model i el següent hi ha ~3 h de transició que no coincideixen amb cap dels dos.
//
// Amb les dades de l'app es reconeixen ICON, ECMWF IFS i GFS, que són a hourlyComparison. Per a la resta cal una consulta
// a part (services/bestMatchProbe.ts), que el panell només fa quan queda alguna hora sense identificar.
// Es comparen la humitat, la pluja i el vent: la temperatura dels dies 4-7 ja porta la barreja amb AIFS.
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';
import { isRegionalModelActive, REGIONAL_TEMP_FLAG_KEY } from '../constants/regionalModels';
import { AIFS_BLEND_START_HOURS } from './aifsTemperatureBlend';
import { ARPEGE_BLEND_KEY } from './arpegeTemperatureBlend';
import { findCurrentHourIndex } from './temperatureDetail';

/** Camps que identifiquen el model d'una hora: cap pas de l'app no els retoca fora de les hores del model regional. */
export const IDENTITY_FIELDS = ['relative_humidity_2m', 'precipitation', 'wind_speed_10m'] as const;
/** Camps amb dada que han de coincidir com a mínim perquè una hora compti com a idèntica. */
const MIN_IDENTITY_FIELDS = 2;

/** Models que el best_match pot ser (IDs d'Open-Meteo) i el nom que en dona el panell. */
export const BEST_MATCH_MODEL_NAMES: Readonly<Record<string, string>> = {
    ecmwf_ifs: 'ECMWF IFS 9 km',
    icon_seamless: 'ICON',
    gfs_global: 'GFS',
    gfs_seamless: 'NCEP (HRRR + GFS)',
    meteofrance_seamless: 'Météo-France',
    ukmo_seamless: 'UK Met Office',
    jma_seamless: 'JMA',
    metno_seamless: 'MET Norway',
    knmi_seamless: 'KNMI',
    dmi_seamless: 'DMI'
};

// Models "purs" que l'app ja baixa per comparar-los (hourlyComparison): mana el primer que coincideix. Els seamless
// regionals passen a ser ECMWF més enllà del seu abast i coincideixen amb ell: si no anessin darrere, Varsòvia diria DMI
// fins al final.
const PURE_MODELS = ['ecmwf_ifs', 'icon_seamless', 'gfs_global'] as const;
const SEAMLESS_PRIORITY = ['meteofrance_seamless', 'ukmo_seamless', 'jma_seamless', 'metno_seamless', 'knmi_seamless', 'dmi_seamless', 'gfs_seamless'] as const;
const COMPARISON_TO_MODEL = { ecmwf: 'ecmwf_ifs', icon: 'icon_seamless', gfs: 'gfs_global' } as const;

/** Un tram d'hores com a molt d'aquesta llargada entre dos models coneguts és una coincidència o una transició. */
const MAX_BLIP_HOURS = 2;
const MAX_TRANSITION_HOURS = 4;

type Series = ReadonlyArray<unknown>;

const isNum = (v: unknown): v is number => typeof v === 'number' && !Number.isNaN(v);

/** La sèrie `other` és idèntica a `own` a l'hora `i`, en tots els camps d'identitat que `own` hi porta? */
const sameHour = (own: (field: string) => unknown, other: (field: string) => unknown): boolean => {
    let compared = 0;
    for (const field of IDENTITY_FIELDS) {
        const a = own(field);
        if (!isNum(a)) continue;
        const b = other(field);
        if (!isNum(b) || a !== b) return false;
        compared++;
    }
    return compared >= MIN_IDENTITY_FIELDS;
};

/**
 * Hora a hora, quins models d'una resposta d'Open-Meteo amb diversos models (camps `camp_model`) són idèntics al
 * best_match. És el que fa services/bestMatchProbe.ts amb la seva consulta.
 */
export const matchingModelsByTime = (hourly: Record<string, unknown>, models: ReadonlyArray<string>): Map<string, string[]> => {
    const result = new Map<string, string[]>();
    const times = hourly.time;
    if (!Array.isArray(times)) return result;
    const series = (field: string, model: string): Series | undefined => {
        const s = hourly[`${field}_${model}`];
        return Array.isArray(s) ? s : undefined;
    };
    times.forEach((t, i) => {
        if (typeof t !== 'string') return;
        const own = (field: string) => series(field, 'best_match')?.[i];
        result.set(t, models.filter(m => sameHour(own, field => series(field, m)?.[i])));
    });
    return result;
};

/**
 * Un model per hora (o null si no coincideix amb cap) a partir dels models idèntics de cada hora: primer els purs (i,
 * entre ells, el de l'hora anterior), després el seamless de l'hora anterior i, si no, el primer per prioritat. Un tram
 * curt envoltat del mateix model que també hi coincideix és una coincidència i s'hi ajunta (Varsòvia: una hora en què
 * DMI i GFS donen el mateix); unes poques hores sense cap coincidència enmig d'un mateix model, també.
 */
export const labelHours = (sets: ReadonlyArray<ReadonlyArray<string>>): Array<string | null> => {
    const labels: Array<string | null> = [];
    sets.forEach((set, i) => {
        const prev = i > 0 ? labels[i - 1] : null;
        const pure = PURE_MODELS.filter(m => set.includes(m));
        if (pure.length > 0) {
            labels.push(prev && (pure as string[]).includes(prev) ? prev : pure[0]);
            return;
        }
        if (prev && set.includes(prev)) { labels.push(prev); return; }
        labels.push(SEAMLESS_PRIORITY.find(m => set.includes(m)) ?? set[0] ?? null);
    });

    const runs = toRuns(labels);
    runs.forEach((run, r) => {
        const before = runs[r - 1]?.label ?? null;
        const after = runs[r + 1]?.label ?? null;
        // Unes hores sense coincidència entre dos trams del MATEIX model: Open-Meteo hi barreja dues versions del model
        // (ICON-D2 i ICON-EU a París i Berlín, ~52 h). Són d'aquell model.
        if (run.label === null) {
            if (run.length <= MAX_TRANSITION_HOURS && before !== null && before === after) {
                for (let i = run.start; i < run.start + run.length; i++) labels[i] = before;
            }
            return;
        }
        if (run.length > MAX_BLIP_HOURS) return;
        // Al final no: unes poques hores d'ECMWF després de DMI també "coincideixen" amb DMI (que ja és ECMWF), i són d'ECMWF.
        const neighbour = before !== null && before === after ? before : r === 0 ? after : null;
        if (neighbour === null) return;
        const fits = sets.slice(run.start, run.start + run.length).every(set => set.includes(neighbour));
        if (fits) for (let i = run.start; i < run.start + run.length; i++) labels[i] = neighbour;
    });
    return labels;
};

interface Run { label: string | null; start: number; length: number }

const toRuns = (labels: ReadonlyArray<string | null>): Run[] => {
    const runs: Run[] = [];
    labels.forEach((label, i) => {
        const last = runs[runs.length - 1];
        if (last && last.label === label) last.length++;
        else runs.push({ label, start: i, length: 1 });
    });
    return runs;
};

export type ProvenanceKind = 'hd' | 'global' | 'transition' | 'unknown';

export interface ProvenanceSegment {
    kind: ProvenanceKind;
    /** Nom del model (HD o global); null en una transició o en hores sense identificar. */
    name: string | null;
    /** Primera i darrera hora del tram (hora local d'Open-Meteo, "2026-12-09T10:00"). */
    from: string;
    to: string;
    hours: number;
}

export interface ForecastProvenance {
    /** Model regional que toca al lloc (per la seva zona), en tingui dades o no. */
    selectedHd: string | null;
    /** La previsió porta dades del model regional (el bloc d'ara en ve). */
    hdActive: boolean;
    /** Trams des de l'hora actual fins al final de la previsió. */
    segments: ProvenanceSegment[];
    /** Hores sense identificar amb les dades de l'app (cal la consulta de bestMatchProbe). */
    needsProbe: boolean;
    /** La temperatura de més enllà de AIFS_BLEND_START_HOURS va barrejada amb AIFS. */
    aifsBlend: boolean;
    /** Hores (des d'ara) amb la temperatura mitjana d'ARPEGE, ICON i ECMWF (vegeu arpegeTemperatureBlend.ts). */
    arpegeBlendHours: number;
}

/**
 * Proveniència de la previsió mostrada. `probe`: models idèntics al best_match per hora, de services/bestMatchProbe.ts;
 * sense, només es reconeixen els models de hourlyComparison.
 */
export const buildForecastProvenance = (
    data: ExtendedWeatherData | null | undefined,
    selectedHd: string | null,
    probe: ReadonlyMap<string, ReadonlyArray<string>> | null = null
): ForecastProvenance => {
    const hdActive = isRegionalModelActive(data?.current?.source as string | undefined);
    const empty: ForecastProvenance = { selectedHd, hdActive, segments: [], needsProbe: false, aifsBlend: false, arpegeBlendHours: 0 };
    const hourly = data?.hourly as unknown as Record<string, unknown> | undefined;
    const times = hourly?.time;
    if (!hourly || !Array.isArray(times)) return empty;
    const start = findCurrentHourIndex(times, data?.current?.time);
    if (start < 0) return empty;

    const hdLabel = hdActive ? String(data?.current?.source) : selectedHd;
    const hdFlags = hourly[REGIONAL_TEMP_FLAG_KEY] as Series | undefined;
    const comparison = data?.hourlyComparison;
    const field = (name: string, i: number) => (hourly[name] as Series | undefined)?.[i];

    const isHd: boolean[] = [];
    const sets: string[][] = [];
    for (let i = start; i < times.length; i++) {
        isHd.push(hdFlags?.[i] === 1);
        const own = (f: string) => field(f, i);
        const set = (Object.keys(COMPARISON_TO_MODEL) as Array<keyof typeof COMPARISON_TO_MODEL>)
            .filter(key => sameHour(own, f => comparison?.[key]?.[i]?.[f]))
            .map(key => COMPARISON_TO_MODEL[key] as string);
        for (const m of probe?.get(String(times[i])) ?? []) if (!set.includes(m)) set.push(m);
        sets.push(set);
    }

    // Les hores del model regional no es comparen: s'hi posa una marca que cap altre model no porta.
    const HD_MARK = '\u0000hd';
    const labels = labelHours(sets.map((set, k) => (isHd[k] ? [HD_MARK] : set)));

    const segments: ProvenanceSegment[] = [];
    const runs = toRuns(labels);
    runs.forEach((run, r) => {
        const from = String(times[start + run.start]);
        const to = String(times[start + run.start + run.length - 1]);
        if (run.label === HD_MARK) {
            segments.push({ kind: 'hd', name: hdLabel, from, to, hours: run.length });
        } else if (run.label !== null) {
            segments.push({ kind: 'global', name: BEST_MATCH_MODEL_NAMES[run.label] ?? run.label, from, to, hours: run.length });
        } else {
            // Unes poques hores entre dos models coneguts són la transició d'Open-Meteo d'un a l'altre.
            const between = r > 0 && r < runs.length - 1;
            const kind: ProvenanceKind = between && run.length <= MAX_TRANSITION_HOURS ? 'transition' : 'unknown';
            segments.push({ kind, name: null, from, to, hours: run.length });
        }
    });

    const aifs = comparison?.aifs;
    const aifsBlend = Array.isArray(aifs) && aifs.some((h, i) => i > start + AIFS_BLEND_START_HOURS && isNum(h?.temperature_2m));

    const arpegeFlags = hourly[ARPEGE_BLEND_KEY] as Series | undefined;
    const arpegeBlendHours = arpegeFlags?.slice(start).filter(f => f === 1).length ?? 0;

    return {
        selectedHd,
        hdActive,
        segments,
        needsProbe: segments.some(s => s.kind === 'unknown'),
        aifsBlend,
        arpegeBlendHours
    };
};
