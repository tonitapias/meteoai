// src/utils/comparisonForecast.test.ts
import { describe, it, expect } from 'vitest';
import { mergeComparisonForecast, hasModelComparison } from './comparisonForecast';
import { normalizeModelData } from './normData';
import type { WeatherData } from '../types/weather';
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';

const HOURS = ['2026-12-12T00:00', '2026-12-12T01:00', '2026-12-12T02:00'];

const primary = () => ({
    latitude: 41.39,
    longitude: 2.17,
    current: { time: '2026-12-12T00:00', temperature_2m: 9 },
    hourly: { time: HOURS, temperature_2m: [9, 8, 7] },
    hourly_units: { time: 'iso8601', temperature_2m: '°C' },
    daily: { time: ['2026-12-12'], temperature_2m_max: [14], precipitation_sum: [0] }
});

const comparison = (hours: string[] = HOURS) => ({
    latitude: 41.39,
    longitude: 2.17,
    hourly: {
        time: hours,
        temperature_2m_ecmwf_ifs: [10, 9, 8],
        temperature_2m_gfs_global: [11, 10, 9],
        temperature_2m_icon_seamless: [9, 8, 7],
        temperature_2m_ecmwf_aifs025_single: [8, 7, 6]
    },
    hourly_units: { time: 'iso8601', temperature_2m_gfs_global: '°C' },
    daily: {
        time: ['2026-12-12'],
        temperature_2m_max_gfs_global: [15],
        precipitation_sum_gfs_global: [2]
    }
});

describe('mergeComparisonForecast', () => {
    it('afegeix les sèries de comparació sense tocar les de la principal', () => {
        const merged = mergeComparisonForecast(primary(), comparison()) as ReturnType<typeof primary> & ReturnType<typeof comparison>;
        expect(merged.current).toEqual(primary().current);
        expect(merged.hourly).toEqual({ ...primary().hourly, ...comparison().hourly, time: HOURS });
        expect(merged.daily).toEqual({ ...primary().daily, ...comparison().daily });
        expect(merged.hourly_units).toEqual({ time: 'iso8601', temperature_2m: '°C', temperature_2m_gfs_global: '°C' });
    });

    it('una clau que ja porta la principal no se sobreescriu mai', () => {
        const other = comparison();
        (other.hourly as Record<string, unknown>).temperature_2m = [99, 99, 99];
        const merged = mergeComparisonForecast(primary(), other) as { hourly: Record<string, unknown> };
        expect(merged.hourly.temperature_2m).toEqual([9, 8, 7]);
    });

    it('amb un eix de temps diferent, cada valor va a la seva hora (i les que falten, a null)', () => {
        const shifted = comparison(['2026-12-12T01:00', '2026-12-12T02:00', '2026-12-12T03:00']);
        const merged = mergeComparisonForecast(primary(), shifted) as { hourly: Record<string, unknown> };
        expect(merged.hourly.time).toEqual(HOURS);
        expect(merged.hourly.temperature_2m_gfs_global).toEqual([null, 11, 10]);
    });

    it('sense resposta de comparació (ha fallat), torna la principal tal qual', () => {
        const p = primary();
        expect(mergeComparisonForecast(p, null)).toBe(p);
    });

    it('normalizeModelData reparteix el resultat igual que la resposta d\'una sola petició amb tots els models', () => {
        const data = normalizeModelData(mergeComparisonForecast(primary(), comparison()) as WeatherData);
        expect(data.hourly.temperature_2m).toEqual([9, 8, 7]);
        expect(data.hourlyComparison?.ecmwf?.[1]).toMatchObject({ temperature_2m: 9 });
        expect(data.hourlyComparison?.gfs?.[0]).toMatchObject({ temperature_2m: 11 });
        expect(data.hourlyComparison?.icon?.[2]).toMatchObject({ temperature_2m: 7 });
        expect(data.hourlyComparison?.aifs?.[0]).toMatchObject({ temperature_2m: 8 });
        expect(data.dailyComparison?.gfs).toMatchObject({ temperature_2m_max: [15], precipitation_sum: [2] });
        expect(data.daily.temperature_2m_max).toEqual([14]);
    });
});

describe('hasModelComparison', () => {
    it('cert amb algun model de comparació', () => {
        expect(hasModelComparison(normalizeModelData(mergeComparisonForecast(primary(), comparison()) as WeatherData))).toBe(true);
    });

    it('fals quan només hi ha la principal', () => {
        expect(hasModelComparison(normalizeModelData(primary() as unknown as WeatherData))).toBe(false);
        expect(hasModelComparison(null)).toBe(false);
        expect(hasModelComparison({} as ExtendedWeatherData)).toBe(false);
    });
});
