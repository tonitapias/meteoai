// src/utils/arpegeTemperatureBlend.test.ts
import { describe, it, expect } from 'vitest';
import { ARPEGE_BLEND_KEY, injectArpegeTemperatureBlend, isArpegeBlendZone } from './arpegeTemperatureBlend';
import { injectAifsTemperatureBlend } from './aifsTemperatureBlend';
import { REGIONAL_TEMP_FLAG_KEY } from '../constants/regionalModels';
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';

const PUIGCERDA = [42.43, 1.93] as const;
const N = 8 * 24;
// "Ara" és la primera hora: l'índex és també les hores vista.
const HOURS = Array.from({ length: N }, (_, i) => new Date(Date.UTC(2026, 11, 26, 0) + i * 3_600_000).toISOString().slice(0, 16));

type Row = { temperature_2m: number | null; relative_humidity_2m: number; precipitation: number; wind_speed_10m: number };
const row = (temperature_2m: number | null, rh: number, wind: number): Row =>
    ({ temperature_2m, relative_humidity_2m: rh, precipitation: 0, wind_speed_10m: wind });

const ICON = row(3, 70, 4);
const ECMWF = row(6, 75, 6);
const ARPEGE = row(9, 60, 8);
const AROME = row(2, 80, 2);

// Com a Puigcerdà el 26-12-2026: AROME fins a 45 h, ARPEGE de 46 a 90 i ECMWF fins al final.
const LAST_HD = 45;
const LAST_ARPEGE = 90;
const pyrenees = (i: number): Row => (i <= LAST_HD ? AROME : i <= LAST_ARPEGE ? ARPEGE : ECMWF);

const build = (opts: {
    primary?: (i: number) => Row;
    icon?: (i: number) => Row | undefined;
    ecmwf?: (i: number) => Row | undefined;
    hd?: boolean;
    now?: string | null;
} = {}) => {
    const primary = HOURS.map((_, i) => (opts.primary ?? pyrenees)(i));
    return {
        current: { temperature_2m: 2, time: opts.now === undefined ? HOURS[0] : opts.now },
        hourly: {
            time: [...HOURS],
            temperature_2m: primary.map(r => r.temperature_2m),
            relative_humidity_2m: primary.map(r => r.relative_humidity_2m),
            precipitation: primary.map(r => r.precipitation),
            wind_speed_10m: primary.map(r => r.wind_speed_10m),
            dew_point_2m: primary.map(r => (r.temperature_2m === null ? null : r.temperature_2m - 5)),
            apparent_temperature: primary.map(r => (r.temperature_2m === null ? null : r.temperature_2m - 2)),
            ...(opts.hd === false ? {} : { [REGIONAL_TEMP_FLAG_KEY]: HOURS.map((_, i) => (i <= LAST_HD ? 1 : null)) })
        },
        hourlyComparison: {
            gfs: [],
            icon: HOURS.map((_, i) => (opts.icon ? opts.icon(i) : ICON)),
            ecmwf: HOURS.map((_, i) => (opts.ecmwf ? opts.ecmwf(i) : ECMWF)),
            aifs: HOURS.map(() => ({ temperature_2m: 0 }))
        },
        daily: { time: ['2026-12-26'], temperature_2m_max: [12], temperature_2m_min: [-4] }
    } as unknown as ExtendedWeatherData;
};

const series = (d: ExtendedWeatherData, key: string) => (d.hourly as unknown as Record<string, Array<number | null>>)[key];
const inject = (d: ExtendedWeatherData) => injectArpegeTemperatureBlend(d, ...PUIGCERDA);

describe('isArpegeBlendZone', () => {
    it.each([
        ['Roses', 42.26, 3.18], ['Olot', 42.18, 2.49], ['Puigcerdà', 42.43, 1.93], ['Vielha', 42.7, 0.79],
        ['Andorra', 42.51, 1.52], ['Bilbao', 43.26, -2.93], ['Marsella', 43.3, 5.37], ['Brest', 48.39, -4.49]
    ])('%s hi és', (_, lat, lon) => expect(isArpegeBlendZone(lat, lon)).toBe(true));

    it.each([
        ['Girona (la sèrie és ICON)', 41.98, 2.82], ['Barcelona', 41.39, 2.17], ['Solsona', 41.99, 1.52],
        ['Londres (UK Met Office)', 51.3, -0.12], ['Brussel·les (KNMI)', 50.85, 4.35], ['Niça (ICON-2I, sense mesurar)', 43.7, 7.27],
        ['Nova York', 42.5, -74]
    ])('%s no', (_, lat, lon) => expect(isArpegeBlendZone(lat, lon)).toBe(false));

    it('sense coordenades, no', () => {
        expect(isArpegeBlendZone(null, 2)).toBe(false);
        expect(isArpegeBlendZone(42.4, NaN)).toBe(false);
    });
});

describe('injectArpegeTemperatureBlend', () => {
    it('les hores de l\'ARPEGE porten la mitjana dels tres models; les de l\'AROME i les de l\'ECMWF queden igual', () => {
        const out = inject(build());
        const t = series(out, 'temperature_2m');
        expect(t.slice(0, LAST_HD + 1).every(v => v === 2)).toBe(true);
        t.slice(LAST_HD + 1, LAST_ARPEGE + 1).forEach(v => expect(v).toBeCloseTo(6, 10)); // (9 + 3 + 6) / 3
        expect(t.slice(LAST_ARPEGE + 1).every(v => v === 6)).toBe(true);
        const flags = series(out, ARPEGE_BLEND_KEY);
        expect(flags.flatMap((f, i) => (f === 1 ? [i] : []))).toEqual(
            Array.from({ length: LAST_ARPEGE - LAST_HD }, (_, k) => LAST_HD + 1 + k));
    });

    it('la rosada i la sensació es desplacen el mateix; la humitat, la pluja, el vent i els diaris no es toquen', () => {
        const input = build();
        const out = inject(input);
        expect(series(out, 'dew_point_2m')[60]).toBeCloseTo(1, 10);
        expect(series(out, 'apparent_temperature')[60]).toBeCloseTo(4, 10);
        ['relative_humidity_2m', 'precipitation', 'wind_speed_10m'].forEach(k => expect(series(out, k)).toEqual(series(input, k)));
        expect(out.daily).toEqual(input.daily);
    });

    it('una hora solta que coincideix per atzar amb ICON no fa un salt a la corba', () => {
        const out = inject(build({ icon: i => (i === 60 ? ARPEGE : ICON) }));
        expect(series(out, ARPEGE_BLEND_KEY)[60]).toBe(1);
        expect(series(out, 'temperature_2m')[60]).toBeCloseTo(8, 10); // (9 + 9 + 6) / 3
    });

    it('on la sèrie és ICON no es toca res', () => {
        const data = build({ primary: i => (i <= LAST_HD ? AROME : ICON) });
        expect(inject(data)).toBe(data);
    });

    it('unes hores de transició entre dues versions d\'ICON, o el final del KNMI (Lille), no són l\'ARPEGE', () => {
        const paris = build({ primary: i => (i <= LAST_HD ? AROME : i <= LAST_HD + 8 ? ARPEGE : ICON) });
        expect(inject(paris)).toBe(paris);
        const lille = build({ primary: i => (i <= LAST_HD ? AROME : i <= 60 ? ARPEGE : ECMWF) });
        expect(inject(lille)).toBe(lille);
    });

    it('sense el model regional (petició fallida), les hores de l\'AROME del best_match no es barregen', () => {
        const t = series(inject(build({ hd: false })), 'temperature_2m');
        expect(t.slice(0, 41).every(v => v === 2)).toBe(true);
        expect(t[60]).toBeCloseTo(6, 10);
    });

    it('compta les hores des d\'ara, no des de la primera hora de la sèrie', () => {
        // A les 22 h, l'AROME arriba a l'hora 66 de la sèrie i l'ARPEGE a la 111 (en viu, 26-12-2026).
        const t = series(inject(build({ now: HOURS[22], hd: false, primary: i => (i <= 66 ? AROME : i <= 111 ? ARPEGE : ECMWF) })), 'temperature_2m');
        expect(t[62]).toBe(2);
        expect(t[67]).toBeCloseTo(6, 10);
        expect(t[111]).toBeCloseTo(6, 10);
        expect(t[112]).toBe(6);
    });

    it('una hora sense ICON o sense ECMWF queda amb l\'ARPEGE i sense marca (mai una mitjana de dos)', () => {
        const out = inject(build({ icon: i => (i === 70 ? { ...ICON, temperature_2m: null } : ICON), ecmwf: i => (i === 71 ? undefined : ECMWF) }));
        [70, 71].forEach(i => {
            expect(series(out, 'temperature_2m')[i]).toBe(9);
            expect(series(out, ARPEGE_BLEND_KEY)[i]).toBeNull();
        });
        expect(series(out, ARPEGE_BLEND_KEY)[72]).toBe(1);
    });

    it('fora de la zona, sense comparació o sense "ara", torna les mateixes dades', () => {
        const data = build();
        expect(injectArpegeTemperatureBlend(data, 41.98, 2.82)).toBe(data);
        const noComparison = { ...build(), hourlyComparison: undefined } as unknown as ExtendedWeatherData;
        expect(inject(noComparison)).toBe(noComparison);
        const noNow = build({ now: null });
        expect(inject(noNow)).toBe(noNow);
    });

    it('no muta les dades d\'entrada', () => {
        const data = build();
        const before = JSON.stringify(data);
        inject(data);
        expect(JSON.stringify(data)).toBe(before);
    });
});

describe('amb la barreja d\'AIFS al darrere', () => {
    it('AIFS no toca les hores de la mitjana i continua a les de després', () => {
        const t = series(injectAifsTemperatureBlend(inject(build())), 'temperature_2m');
        expect(t[84]).toBeCloseTo(6, 10);        // més enllà de 72 h, però ja és la mitjana de tres models
        expect(t[96]).toBeCloseTo(4.5, 10);      // ECMWF 6 °C amb un 25 % d'AIFS (0 °C)
        expect(t[120]).toBeCloseTo(3, 10);
    });
});
