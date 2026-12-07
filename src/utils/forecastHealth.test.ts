import { describe, expect, it } from 'vitest';
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';
import { REGIONAL_TEMP_FLAG_KEY } from '../constants/regionalModels';
import { buildForecastHealth } from './forecastHealth';

const times = (n: number): string[] =>
    Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 11, 7, i)).toISOString().slice(0, 16));

const series = (n: number, hours: number) => Array.from({ length: n }, (_, i) => (i < hours ? { temperature_2m: 10 } : { temperature_2m: null }));

const makeData = (opts: { n: number; ecmwf: number; gfs: number; icon: number; aifs: number; hd?: number; currentHour?: number; offset?: number }) => {
    const t = times(opts.n);
    const start = opts.currentHour ?? 0;
    return {
        utc_offset_seconds: opts.offset ?? 3600,
        current: { time: `${t[start].slice(0, 14)}30` },
        hourly: {
            time: t,
            temperature_2m: t.map(() => 10),
            ...(opts.hd ? { [REGIONAL_TEMP_FLAG_KEY]: t.map((_, i) => (i < opts.hd! ? 1 : null)) } : {})
        },
        daily: { time: [] },
        hourlyComparison: {
            ecmwf: series(opts.n, opts.ecmwf), gfs: series(opts.n, opts.gfs), icon: series(opts.n, opts.icon), aifs: series(opts.n, opts.aifs)
        }
    } as unknown as ExtendedWeatherData;
};

describe('buildForecastHealth', () => {
    it('compta les hores de cada model des de la hora actual i marca el buit i el tallat', () => {
        const data = makeData({ n: 192, ecmwf: 192, gfs: 0, icon: 182, aifs: 100, hd: 60, currentHour: 10 });
        // 10:30 a la zona = 09:30 UTC (UTC+1); ara són 09:40 UTC.
        const health = buildForecastHealth(data, 'AROME HD', Date.UTC(2026, 11, 7, 9, 40))!;
        expect(health.hoursAhead).toBe(182);
        expect(health.models.map((m) => [m.key, m.hours, m.status])).toEqual([
            ['hd', 50, 'ok'],
            ['main', 182, 'ok'],
            ['ecmwf', 182, 'ok'],
            ['gfs', 0, 'empty'],
            ['icon', 172, 'ok'],
            ['aifs', 90, 'short']
        ]);
        expect(health.currentAgeMin).toBe(10);
    });

    it('un model regional que toca però no ha donat cap hora surt buit; sense model regional, no hi surt', () => {
        const data = makeData({ n: 48, ecmwf: 48, gfs: 48, icon: 48, aifs: 48 });
        expect(buildForecastHealth(data, 'GeoSphere AT', 0)!.models[0]).toMatchObject({ key: 'hd', hours: 0, status: 'empty' });
        expect(buildForecastHealth(data, null, 0)!.models[0].key).toBe('main');
    });

    it('sense dades, res', () => {
        expect(buildForecastHealth(null, null, 0)).toBeNull();
    });
});
