// src/utils/normData.test.ts
import { describe, it, expect } from 'vitest';
import { normalizeModelData } from './normData';
import { API_MODELS_LIST } from '../constants/apiConfig';
import type { WeatherData } from '../types/weather';

// La resposta d'Open-Meteo amb diversos `models=` porta cada camp amb el sufix del model (temperature_2m_ecmwf_ifs...).
// normData en fa els calaixos de comparació. L'ECMWF i AIFS comparteixen el tros '_ecmwf_': si se'ls confon, el meteograma,
// l'acord entre models i la fiabilitat compararien un model amb ell mateix sense cap error.
const MODELS = API_MODELS_LIST.split(',');
const IFS_ID = MODELS.find(m => m.startsWith('ecmwf_') && !m.includes('aifs'));
const AIFS_ID = MODELS.find(m => m.includes('aifs'));
const GFS_ID = MODELS.find(m => m.startsWith('gfs_'));

const TIMES = ['2026-12-07T00:00', '2026-12-07T01:00', '2026-12-07T02:00'];
// Cada model té una temperatura pròpia per poder-lo reconèixer al calaix on acabi.
const TEMP: Record<string, number> = { best_match: 10, [IFS_ID ?? 'ifs']: 20, [AIFS_ID ?? 'aifs']: 30, [GFS_ID ?? 'gfs']: 40, icon_seamless: 50 };

const raw = (order: string[]): WeatherData => {
    const hourly: Record<string, unknown> = { time: TIMES };
    const daily: Record<string, unknown> = { time: ['2026-12-07'] };
    const current: Record<string, unknown> = { time: TIMES[0] };
    for (const m of order) {
        hourly[`temperature_2m_${m}`] = TIMES.map((_, i) => TEMP[m] + i);
        hourly[`wind_speed_500hPa_${m}`] = TIMES.map(() => TEMP[m] * 2);
        daily[`temperature_2m_max_${m}`] = [TEMP[m] + 5];
        current[`temperature_2m_${m}`] = TEMP[m];
    }
    return { current, hourly, daily } as unknown as WeatherData;
};

describe('normalizeModelData — els models de API_MODELS_LIST', () => {
    it('la llista porta un ECMWF IFS, AIFS i un GFS', () => {
        expect(IFS_ID).toBeDefined();
        expect(AIFS_ID).toBeDefined();
        expect(GFS_ID).toBeDefined();
    });

    // L'ordre de les claus el decideix Open-Meteo: es prova amb AIFS abans i després de l'IFS.
    it.each([
        ['AIFS després de l\'IFS', MODELS],
        ['AIFS abans de l\'IFS', [...MODELS].reverse()]
    ])('cada model va al seu calaix (%s)', (_, order) => {
        const out = normalizeModelData(raw(order));

        expect(out.hourly.temperature_2m).toEqual([10, 11, 12]);
        expect(out.current.temperature_2m).toBe(10);

        const temps = (model: 'ecmwf' | 'gfs' | 'icon' | 'aifs') =>
            out.hourlyComparison?.[model].map(row => row.temperature_2m);
        expect(temps('ecmwf')).toEqual([20, 21, 22]);
        expect(temps('aifs')).toEqual([30, 31, 32]);
        expect(temps('gfs')).toEqual([40, 41, 42]);
        expect(temps('icon')).toEqual([50, 51, 52]);
        expect(out.hourlyComparison?.ecmwf[0].wind_speed_500hPa).toBe(40);

        // Els diaris d'AIFS no s'usen i no poden trepitjar els de l'ECMWF.
        expect(out.dailyComparison?.ecmwf.temperature_2m_max).toEqual([25]);
        expect(out.dailyComparison?.gfs.temperature_2m_max).toEqual([45]);
        expect(out.dailyComparison?.icon.temperature_2m_max).toEqual([55]);
    });
});
