// src/utils/comparisonForecast.ts
// La previsió arriba en dues respostes d'Open-Meteo (vegeu API_PRIMARY_MODEL a constants/apiConfig.ts): la del model
// principal i la dels quatre de comparació. Aquí es tornen a ajuntar en la forma d'abans, la d'una sola petició amb tots
// els models, perquè normalizeModelData (normData.ts) les reparteixi igual: les claus amb sufix de model
// (`temperature_2m_gfs_global`...) van a hourlyComparison/dailyComparison i les altres, a la previsió principal.
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';

type RawRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is RawRecord =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const sameAxis = (a: unknown[], b: unknown[]): boolean =>
    a.length === b.length && a.every((t, i) => t === b[i]);

/** Les sèries de `extra` sobre l'eix de temps de `base`; una hora que `extra` no porta hi queda a null. */
const mergeSection = (base: RawRecord, extra: RawRecord): RawRecord => {
    const baseTime = base.time;
    const extraTime = extra.time;
    if (!Array.isArray(baseTime) || !Array.isArray(extraTime)) return base;

    // Totes dues peticions demanen els mateixos dies i la mateixa zona horària: l'eix sol ser idèntic. Si mai no ho és
    // (una passada nova entre les dues respostes), cada valor va a la seva hora i no a la posició.
    const aligned = sameAxis(baseTime, extraTime);
    const position = aligned ? null : new Map(extraTime.map((t, i) => [t, i]));

    const merged: RawRecord = { ...base };
    for (const [key, values] of Object.entries(extra)) {
        if (key === 'time' || !Array.isArray(values) || key in merged) continue;
        merged[key] = aligned
            ? values
            : baseTime.map(t => {
                const i = position?.get(t);
                return i === undefined ? null : values[i] ?? null;
            });
    }
    return merged;
};

/**
 * Afegeix a la resposta del model principal les sèries horàries i diàries de la dels models de comparació. Sense
 * resposta de comparació (ha fallat), torna la principal tal qual: l'app la mostra sense comparar models.
 */
export const mergeComparisonForecast = (primary: unknown, comparison: unknown): unknown => {
    if (!isRecord(primary) || !isRecord(comparison)) return primary;

    const merged: RawRecord = { ...primary };
    for (const section of ['hourly', 'daily'] as const) {
        const base = primary[section];
        const extra = comparison[section];
        if (isRecord(base) && isRecord(extra)) merged[section] = mergeSection(base, extra);

        const unitsKey = `${section}_units`;
        const baseUnits = primary[unitsKey];
        const extraUnits = comparison[unitsKey];
        if (isRecord(baseUnits) && isRecord(extraUnits)) merged[unitsKey] = { ...extraUnits, ...baseUnits };
    }
    return merged;
};

const COMPARISON_MODELS = ['ecmwf', 'gfs', 'icon', 'aifs'] as const;

/**
 * Si la previsió porta algun model de comparació. Sense cap (la petició de comparació ha fallat), el paquet es desa
 * amb el TTL curt de la cache perquè la càrrega següent la torni a demanar (vegeu WeatherRepository).
 */
export const hasModelComparison = (data: ExtendedWeatherData | null | undefined): boolean =>
    COMPARISON_MODELS.some(model => {
        const firstHour = data?.hourlyComparison?.[model]?.[0];
        return isRecord(firstHour) && Object.keys(firstHour).length > 0;
    });
