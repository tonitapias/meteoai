// src/utils/hourlyTemperatureShift.ts
// Peces comunes de les barreges de temperatura (aifsTemperatureBlend.ts i arpegeTemperatureBlend.ts): quantes hores vista
// és cada hora de la sèrie i com se'n desplaça la temperatura.
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';
import { extractValidNum } from './weatherMath';

const HOUR_MS = 3_600_000;

export type NumericSeries = Array<number | null>;

// Les hores d'Open-Meteo són locals i sense zona ("2026-09-26T14:00"), les mateixes que current.time: llegides totes com
// a UTC, la diferència és la real (llevat d'1 h si pel mig hi ha un canvi d'hora, irrellevant per a les barreges).
const naiveMs = (value: unknown): number | null => {
    if (typeof value !== 'string') return null;
    const ms = Date.parse(`${value.slice(0, 16)}Z`);
    return Number.isNaN(ms) ? null : ms;
};

/** Hores vista de cada hora de la sèrie des de `current.time` (null si l'hora no es pot llegir); null si falta l'"ara". */
export const hoursAheadOfNow = (data: ExtendedWeatherData | null | undefined): NumericSeries | null => {
    const times = data?.hourly?.time as unknown;
    const nowMs = naiveMs(data?.current?.time);
    if (!Array.isArray(times) || nowMs === null) return null;
    return times.map(t => {
        const ms = naiveMs(t);
        return ms === null ? null : (ms - nowMs) / HOUR_MS;
    });
};

/**
 * Desplaça la temperatura horària el que digui `deltaAt` (null: l'hora queda tal com ve). El punt de rosada i la sensació
 * tèrmica es desplacen el mateix: la humitat relativa i l'efecte del vent queden els del model, com a
 * temperatureCorrections.getInversionCorrectedApparent. Els diaris crus del model (daily.temperature_2m_max/min) no es
 * toquen: la fiabilitat i el rang probable mesuren el desacord entre models amb ells. No muta les dades d'entrada, i les
 * torna tal com són si cap hora no canvia.
 */
export const shiftHourlyTemperature = (
    data: ExtendedWeatherData,
    deltaAt: (index: number, own: number) => number | null
): ExtendedWeatherData => {
    const hourly = data?.hourly as unknown as Record<string, unknown> | undefined;
    if (!hourly || !Array.isArray(hourly.temperature_2m)) return data;

    const copyOf = (key: string): NumericSeries | null =>
        Array.isArray(hourly[key]) ? [...(hourly[key] as NumericSeries)] : null;
    const temperature = [...(hourly.temperature_2m as NumericSeries)];
    const dewPoint = copyOf('dew_point_2m');
    const apparent = copyOf('apparent_temperature');
    let changed = false;

    temperature.forEach((value, i) => {
        const own = extractValidNum(value);
        const delta = own === null ? null : deltaAt(i, own);
        if (own === null || delta === null) return;
        temperature[i] = own + delta;
        for (const series of [dewPoint, apparent]) {
            const companion = series ? extractValidNum(series[i]) : null;
            if (series && companion !== null) series[i] = companion + delta;
        }
        changed = true;
    });

    if (!changed) return data;

    return {
        ...data,
        hourly: {
            ...data.hourly,
            temperature_2m: temperature,
            ...(dewPoint ? { dew_point_2m: dewPoint } : {}),
            ...(apparent ? { apparent_temperature: apparent } : {})
        } as ExtendedWeatherData['hourly']
    };
};
