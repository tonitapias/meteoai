// src/utils/forecastHealth.ts
// Salut de la previsió carregada, per al panell de depuració (components/DebugPanel.tsx): quantes hores amb dades porta
// cada model des d'ara i de quan és el bloc d'"ara".
//
// Les fallades que fan més mal són les silencioses: Open-Meteo respon 200 amb totes les hores nul·les i ningú no ho veu.
// Ha passat amb l'antic 'ecmwf_ifs04', amb 'ecmwf_aifs025' (sense '_single') i amb GeoSphere AROME Àustria, retirat el
// 04-11-2026: l'app va mostrar la previsió global a Àustria durant un mes sense cap error.
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';
import { REGIONAL_TEMP_FLAG_KEY } from '../constants/regionalModels';
import { findCurrentHourIndex } from './temperatureDetail';

export type HealthStatus = 'ok' | 'short' | 'empty';

export interface ModelHealth {
    key: 'hd' | 'main' | 'ecmwf' | 'gfs' | 'icon' | 'aifs';
    label: string;
    /** Hores amb temperatura des de l'hora actual. */
    hours: number;
    status: HealthStatus;
}

export interface ForecastHealth {
    models: ModelHealth[];
    /** Hores de previsió des de l'hora actual (amb dada o no). */
    hoursAhead: number;
    /** Minuts entre el bloc d'"ara" (current.time) i l'hora real del lloc; null si no se sap. */
    currentAgeMin: number | null;
}

/**
 * Un model global arriba fins al final de la previsió (ICON, unes 10 h abans): si en porta més d'un dia menys, s'ha tallat.
 * El regional no es jutja per les hores: cada un arriba on arriba (de 48 a 138 h). Només compta si n'hi ha o no.
 */
const SHORT_MARGIN_HOURS = 24;

const isNum = (v: unknown): v is number => typeof v === 'number' && !Number.isNaN(v);

// Hora local del lloc i current.time ("2026-12-07T13:45", sense zona) es llegeixen totes dues com a UTC.
const naiveMs = (value: unknown): number | null => {
    if (typeof value !== 'string') return null;
    const ms = Date.parse(`${value.slice(0, 16)}Z`);
    return Number.isNaN(ms) ? null : ms;
};

export const buildForecastHealth = (
    data: ExtendedWeatherData | null | undefined,
    selectedHd: string | null,
    nowMs: number
): ForecastHealth | null => {
    const hourly = data?.hourly as unknown as Record<string, unknown> | undefined;
    const times = hourly?.time;
    if (!hourly || !Array.isArray(times)) return null;
    const start = Math.max(0, findCurrentHourIndex(times, data?.current?.time));
    const hoursAhead = times.length - start;

    const count = (value: (i: number) => unknown): number => {
        let n = 0;
        for (let i = start; i < times.length; i++) if (isNum(value(i))) n++;
        return n;
    };
    const globalStatus = (hours: number): HealthStatus =>
        hours === 0 ? 'empty' : hours < hoursAhead - SHORT_MARGIN_HOURS ? 'short' : 'ok';

    const temperature = hourly.temperature_2m as ReadonlyArray<unknown> | undefined;
    const hdFlags = hourly[REGIONAL_TEMP_FLAG_KEY] as ReadonlyArray<unknown> | undefined;
    const comparison = data?.hourlyComparison;

    const models: ModelHealth[] = [];
    if (selectedHd) {
        const hours = count((i) => (hdFlags?.[i] === 1 ? 1 : null));
        models.push({ key: 'hd', label: selectedHd, hours, status: hours === 0 ? 'empty' : 'ok' });
    }
    const main = count((i) => temperature?.[i]);
    models.push({ key: 'main', label: 'best_match', hours: main, status: globalStatus(main) });
    const comparisons: Array<[ModelHealth['key'], 'ecmwf' | 'gfs' | 'icon' | 'aifs', string]> = [
        ['ecmwf', 'ecmwf', 'ECMWF IFS'], ['gfs', 'gfs', 'GFS'], ['icon', 'icon', 'ICON'], ['aifs', 'aifs', 'AIFS']
    ];
    for (const [key, bucket, label] of comparisons) {
        const series = comparison?.[bucket];
        const hours = count((i) => series?.[i]?.temperature_2m);
        models.push({ key, label, hours, status: globalStatus(hours) });
    }

    const offset = typeof data?.utc_offset_seconds === 'number' ? data.utc_offset_seconds : null;
    const currentMs = naiveMs(data?.current?.time);
    const currentAgeMin = offset === null || currentMs === null
        ? null
        : Math.round((nowMs + offset * 1000 - currentMs) / 60000);

    return { models, hoursAhead, currentAgeMin };
};
